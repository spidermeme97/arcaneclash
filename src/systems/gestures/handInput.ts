// Dispositivo "mani", a due mani: sorgente → associazione mani → (per mano) filtro One Euro → feature
// → pose → sequenze → intenti.
//
// Ruoli:
//  · mano principale (la dominante, di default la destra): mira, lancia, apre la ruota, ruota la visuale ai bordi;
//  · mano libera: lancia il suo incantesimo.
// Modalità "mani libere" (predefinita): OGNI mano lancia (pizzico/pugno) e para (spinta del palmo);
// due palmi insieme = scudo largo. Modalità "classica": la mano libera fa solo lo scudo a pugno.
// "spells" (vecchio nome) vale come mani libere.
// Si può giocare con una mano sola: la mano libera è sempre facoltativa.
import type { EventBus } from '../../kernel/events';
import type { GameEvents } from '../../game/context';
import type { HandBindings } from '../../sdk';
import type { HandFrame, HandObservation, HandSource, Handedness } from '../../adapters/handtracking/source';
import type { InputDevice } from '../input/input';
import type { HandSlot, InputFrame } from '../input/intents';
import { DEFAULT_CALIBRATION, safeBox, sanitizeCalibration, type Calibration, type HandFeatures } from './features';
import { DEFAULT_POSE_PARAMS, type PoseDefinition, type PoseParams, type PoseTracker, type SequenceDefinition } from './recognizers';
import { LossTracker, type LastSeenHand } from './lossStats';
import { HandChannel, type ChannelFeatureOptions } from './handChannel';
import { TwoHandRecognizer, clapStrength } from './twoHands';
import { buildRuneTemplates, recognizeRune, type RuneTemplate, type Stroke } from './strokes';

/** punti massimi di un tracciato (5 s a 60 Hz) */
const MAX_STROKE = 300;
/** lunghezza minima di un disegno (frazione della larghezza dell'immagine) per tentare il riconoscimento */
const MIN_RUNE_LENGTH = 0.15;

export type OffHandMode = 'free' | 'spells' | 'shield';

export interface HandChannelStatus {
  side: Handedness;
  present: boolean;
  engaged: boolean;
  confidence: number;
  poses: string[];
  sequences: Record<string, string>;
  cursor: { x: number; y: number } | null;
}

export interface HandStatus {
  running: boolean;
  /** almeno una mano visibile */
  present: boolean;
  /** almeno una mano agganciata */
  engaged: boolean;
  confidence: number;
  poses: string[];
  sequences: Record<string, string>;
  hz: number;
  inferenceMs: number;
  delegate: string;
  cursor: { x: number; y: number } | null;
  main: HandChannelStatus;
  off: HandChannelStatus;
  offMode: OffHandMode;
  /** le etichette destra/sinistra del tracker sono state riconosciute come invertite */
  labelsFlipped: boolean;
}

export interface HandFrameListener {
  (obs: HandObservation | null, features: HandFeatures | null, filteredWorld: Float32Array | null): void;
}

export interface HandView {
  obs: HandObservation | null;
  features: HandFeatures | null;
  world: Float32Array | null;
  engaged: boolean;
}

/** limiti delle soglie del pizzico personalizzate dalla calibrazione */
const PINCH_CLOSE_MAX = 0.4;
const PINCH_OPEN_MAX = 0.5;
/** Quante volte di fila etichette e posizione devono essere in disaccordo prima di invertire le etichette. */
const FLIP_EVIDENCE = 24;
/** per quanto (ms) una mano sola che ricompare resta nel canale in cui era */
const SINGLE_HAND_MEMORY_MS = 1500;
/** quanto (frazione dell'immagine) può essersi spostata nel frattempo per essere "la stessa" */
const SINGLE_HAND_NEAR = 0.25;
/** una "mano" più piccola di così rispetto all'altra (o all'ultima vista) è un fantasma: felpa, sfondo... */
const GHOST_SIZE = 0.65;
/** ...oppure se è poco sicura mentre l'altra è molto sicura */
const GHOST_SCORE = 0.75;
const SURE_SCORE = 0.85;
/** una seconda mano nuova viene presa dopo tanti frame di fila con almeno questo punteggio */
const NEW_HAND_SCORE = 0.8;
const NEW_HAND_FRAMES = 3;

/** Dimensione apparente della mano nell'immagine (polso → MCP del medio, x corretta per le proporzioni). */
function handSizeImg(image: Float32Array, aspect: number): number {
  return Math.hypot((image[0]! - image[27]!) * aspect, image[1]! - image[28]!);
}

/** `b` è un falso positivo rispetto ad `a` (la più affidabile delle due)? */
function isGhost(b: HandObservation, a: HandObservation, aspect: number): boolean {
  if (handSizeImg(b.image, aspect) < GHOST_SIZE * handSizeImg(a.image, aspect)) return true;
  return b.score < GHOST_SCORE && a.score >= SURE_SCORE;
}

const opposite = (h: Handedness): Handedness => (h === 'Right' ? 'Left' : 'Right');

/** x del palmo nell'immagine specchiata (come la vede il giocatore), senza allocare. */
function mirroredPalmX(image: Float32Array): number {
  // polso + MCP di indice, medio, anulare, mignolo
  return 1 - (image[0]! + image[15]! + image[27]! + image[39]! + image[51]!) / 5;
}
function palmY(image: Float32Array): number {
  return (image[1]! + image[16]! + image[28]! + image[40]! + image[52]!) / 5;
}

export class HandInput implements InputDevice {
  readonly id = 'hands';
  source: HandSource | null = null;
  /** mano che mira e lancia */
  dominant: Handedness = 'Right';
  /** cosa fa l'altra mano */
  offHandMode: OffHandMode = 'free';
  /** soglie condivise dalle due mani (regolabili dal pannello debug) */
  readonly poseParams: PoseParams = { ...DEFAULT_POSE_PARAMS };
  readonly right: HandChannel;
  readonly left: HandChannel;
  /** in calibrazione i gesti non producono intenti */
  suspended = false;

  private _calibration: Calibration = { ...DEFAULT_CALIBRATION };
  private mirroredCalibration: Calibration = { ...DEFAULT_CALIBRATION };
  private labelFlip = false;
  private flipEvidence = 0;
  private listeners = new Set<HandFrameListener>();
  private rawListeners = new Set<(frame: HandFrame) => void>();
  private optsMain: ChannelFeatureOptions;
  private optsOff: ChannelFeatureOptions;
  private assigned: [HandObservation | null, HandObservation | null] = [null, null];
  private aimTmp = { x: 0, y: 0 };
  private offAimBuf = { x: 0, y: 0 };
  private readonly twoHands = new TwoHandRecognizer();
  private runeTemplates: RuneTemplate[] | null = null;
  /** tracciato in corso per mano (coordinate specchiate, x già corretta per le proporzioni del video) */
  private readonly strokes: Record<HandSlot, Stroke> = { main: [], off: [] };
  /** mano che sta disegnando una runa (per la scia luminosa), null se nessuna */
  drawingSlot: HandSlot | null = null;
  /** ultimo risultato del riconoscimento (per il pannello debug) */
  lastRune: { id: string; score: number } | null = null;
  private readonly twoEvents: string[] = [];
  /** frame di fila in cui una possibile seconda mano nuova è stata vista bene */
  private secondStreak = 0;
  /** quante mani hanno già scritto la mira dello scudo in questo frame (per farne la media) */
  private shieldAimCount = 0;

  constructor(
    private events: EventBus<GameEvents>,
    public bindings: HandBindings,
    poseDefs: () => PoseDefinition[],
    sequenceDefs: () => SequenceDefinition[],
  ) {
    this.right = new HandChannel('Right', poseDefs, sequenceDefs);
    this.left = new HandChannel('Left', poseDefs, sequenceDefs);
    // le due mani condividono le stesse soglie
    this.right.poses.params = this.poseParams;
    this.left.poses.params = this.poseParams;
    this.optsMain = { aspect: 4 / 3, calibration: this._calibration, cursorPoint: bindings.cursor };
    this.optsOff = { aspect: 4 / 3, calibration: this.mirroredCalibration, cursorPoint: bindings.cursor };
    this.calibration = this._calibration;
  }

  // ───────────── configurazione ─────────────
  get calibration(): Calibration {
    return this._calibration;
  }

  /**
   * Calibrazione fatta con la mano principale. La mano libera usa la stessa scatola specchiata
   * orizzontalmente (la zona comoda della sinistra è a sinistra). Applica anche il pizzico personale.
   */
  set calibration(raw: Calibration) {
    // anche i profili salvati prima delle regole attuali: una calibrazione storta non deve bloccare i gesti
    const c = sanitizeCalibration(raw);
    this._calibration = c;
    // per mirare si usa la scatola "sicura": agli angoli la mano resta tutta nell'inquadratura
    const s = safeBox(c);
    this.mirroredCalibration = { ...s, boxMin: [1 - s.boxMax[0], s.boxMin[1]], boxMax: [1 - s.boxMin[0], s.boxMax[1]] };
    this.optsMain.calibration = s;
    this.optsOff.calibration = this.mirroredCalibration;
    this.applyPinchCalibration(c.pinchClose);
  }

  /**
   * Soglia del pizzico dalla calibrazione: mai più severa del default e mai troppo larga. Una soglia "aperta"
   * troppo alta bloccherebbe tutto: la mano aperta non aggancia e il pizzico non si rilascia più.
   */
  private applyPinchCalibration(measured: number): void {
    const close = Math.min(PINCH_CLOSE_MAX, Math.max(DEFAULT_POSE_PARAMS.pinchClose, measured + 0.1));
    this.poseParams.pinchClose = close;
    this.poseParams.pinchOpen = Math.min(PINCH_OPEN_MAX, close + 0.13);
  }

  /** Etichette destra/sinistra del tracker invertite (imparato con due mani, ricordato nel profilo della webcam). */
  get labelsFlipped(): boolean {
    return this.labelFlip;
  }

  set labelsFlipped(v: boolean) {
    this.labelFlip = v;
    this.flipEvidence = 0;
  }

  /** Per il pannello debug e la compatibilità: il tracker di pose della mano principale. */
  get poses(): PoseTracker {
    return this.main.poses;
  }

  get main(): HandChannel {
    return this.dominant === 'Right' ? this.right : this.left;
  }

  get off(): HandChannel {
    return this.dominant === 'Right' ? this.left : this.right;
  }

  channel(slot: HandSlot): HandChannel {
    return slot === 'main' ? this.main : this.off;
  }

  // ───────────── ciclo di vita ─────────────
  async start(source: HandSource): Promise<void> {
    this.stop();
    await source.start();
    this.source = source;
    this.losses.reset();
    this.resetState();
  }

  stop(): void {
    this.source?.stop();
    this.source = null;
    this.resetState();
  }

  private resetState(): void {
    const now = performance.now();
    const wasEngaged = this.right.engaged || this.left.engaged;
    this.right.reset(now);
    this.left.reset(now);
    this.twoHands.reset();
    this.drawingSlot = null;
    this.strokes.main.length = 0;
    this.strokes.off.length = 0;
    if (wasEngaged) this.events.emit('hand.disengaged', { reason: 'manual' });
  }

  onFrame(fn: HandFrameListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Frame grezzi con tutte le mani (per il registratore). */
  onRawFrame(fn: (frame: HandFrame) => void): () => void {
    this.rawListeners.add(fn);
    return () => this.rawListeners.delete(fn);
  }

  // ───────────── associazione mani → canali ─────────────
  /** Lato reale di un'osservazione secondo l'etichetta del tracker (corretta se le etichette risultano invertite). */
  private labelSide(o: HandObservation): Handedness {
    return this.labelFlip ? opposite(o.handedness) : o.handedness;
  }

  /**
   * Due mani: l'etichetta decide, la posizione fa da arbitro e "insegna" se le etichette sono invertite
   * (dipende da come la webcam specchia l'immagine). Una mano: etichetta + continuità col frame precedente.
   */
  private assign(frame: HandFrame): void {
    const out = this.assigned;
    out[0] = null; // destra
    out[1] = null; // sinistra
    const hs = frame.hands;
    if (hs.length >= 2) {
      // la più affidabile per prima; l'altra, se è un "fantasma" (felpa, sfondo), si scarta
      let a = hs[0]!;
      let b = hs[1]!;
      if (b.score > a.score) {
        const t = a;
        a = b;
        b = t;
      }
      const aspect = this.optsMain.aspect;
      if (isGhost(b, a, aspect)) {
        this.secondStreak = 0;
        this.assignOne(a, out);
        return;
      }
      // Una seconda mano NUOVA (l'altro canale è vuoto) deve dimostrare di esserlo: qualche frame di fila
      // ben riconosciuta. Felpa e sfondo compaiono a sprazzi e con punteggi bassi, una mano vera no.
      const now = performance.now();
      const mainOn = this.main.present;
      const offOn = this.off.present;
      if (mainOn !== offOn) {
        const known = mainOn ? this.main : this.off;
        const aKnown = this.recentDist2(known, a, now) <= this.recentDist2(known, b, now);
        const newcomer = aKnown ? b : a;
        this.secondStreak = newcomer.score >= NEW_HAND_SCORE ? this.secondStreak + 1 : 0;
        if (this.secondStreak < NEW_HAND_FRAMES) {
          this.assignOne(aKnown ? a : b, out);
          return;
        }
      }
      // nello specchio la mano destra del giocatore sta a destra
      const aIsRightByPos = mirroredPalmX(a.image) > mirroredPalmX(b.image);
      const la = this.labelSide(a);
      const lb = this.labelSide(b);
      if (la !== lb) {
        const agree = (la === 'Right') === aIsRightByPos;
        this.flipEvidence = agree ? Math.max(0, this.flipEvidence - 2) : this.flipEvidence + 1;
        if (this.flipEvidence >= FLIP_EVIDENCE) {
          this.labelFlip = !this.labelFlip;
          this.flipEvidence = 0;
        }
      }
      let aRight: boolean;
      if (la !== lb) {
        aRight = this.flipEvidence < FLIP_EVIDENCE / 2 ? la === 'Right' : aIsRightByPos;
      } else {
        // stessa etichetta per tutte e due: l'etichetta non aiuta. Se la principale sta già seguendo una
        // mano, resta su quella più vicina (la posizione da sola può scambiarle); altrimenti decide la posizione.
        const main = this.main;
        const da = this.recentDist2(main, a, now);
        const db = this.recentDist2(main, b, now);
        const aIsMain = da === Infinity && db === Infinity ? null : da <= db;
        const mainIsRight = main.side === 'Right';
        aRight = aIsMain === null ? aIsRightByPos : aIsMain === mainIsRight;
      }
      out[aRight ? 0 : 1] = a;
      out[aRight ? 1 : 0] = b;
      return;
    }
    if (hs.length === 1) this.assignOne(hs[0]!, out);
  }

  /**
   * Una mano sola: l'etichetta del tracker con una mano è inaffidabile (salta tra i frame e la
   * convenzione dipende dalla webcam), quindi non la usiamo. La mano resta nel canale in cui era
   * (continuità), altrimenti è la mano principale: con una mano sola si mira e si gira la visuale.
   * Se la principale è appena sparita e questa è molto più piccola di lei, è un fantasma: si ignora.
   */
  private assignOne(o: HandObservation, out: [HandObservation | null, HandObservation | null]): void {
    const now = performance.now();
    const main = this.main;
    if (main.lastSize > 0 && now - main.lastSeen < SINGLE_HAND_MEMORY_MS && handSizeImg(o.image, this.optsMain.aspect) < GHOST_SIZE * main.lastSize) return;
    const off = this.off;
    const dMain = this.recentDist2(main, o, now);
    // nella mano libera resta solo se è agganciata lì (gioco a due mani con la principale abbassata):
    // una mano sola non agganciata passa alla principale, così mira appena la alzi aperta
    const dOff = off.engaged ? this.recentDist2(off, o, now) : Infinity;
    const ch = dOff < dMain ? off : main;
    out[ch.side === 'Right' ? 0 : 1] = o;
  }

  /**
   * Distanza² tra questa osservazione e l'ultima posizione vista di un canale, se il canale l'ha vista
   * da poco e la mano è vicina; altrimenti Infinity.
   */
  private recentDist2(ch: HandChannel, o: HandObservation, now: number): number {
    if (!ch.lastSeen || now - ch.lastSeen > SINGLE_HAND_MEMORY_MS) return Infinity;
    const dx = mirroredPalmX(o.image) - ch.lastPalm.x;
    const dy = palmY(o.image) - ch.lastPalm.y;
    const d2 = dx * dx + dy * dy;
    return d2 < SINGLE_HAND_NEAR * SINGLE_HAND_NEAR ? d2 : Infinity;
  }

  private ingest(frame: HandFrame): void {
    for (const l of this.rawListeners) l(frame);
    this.assign(frame);
    const v = this.source?.video;
    const aspect = v && v.videoHeight ? v.videoWidth / v.videoHeight : 4 / 3;
    this.optsMain.aspect = aspect;
    this.optsOff.aspect = aspect;
    const mainIsRight = this.dominant === 'Right';
    this.noteBefore(this.right, 0);
    this.noteBefore(this.left, 1);
    this.right.ingest(this.assigned[0], frame.t, mainIsRight ? this.optsMain : this.optsOff, this.poseParams.extended);
    this.left.ingest(this.assigned[1], frame.t, mainIsRight ? this.optsOff : this.optsMain, this.poseParams.extended);
    this.noteAfter(this.right, 0, frame.t);
    this.noteAfter(this.left, 1, frame.t);
    // gli ascoltatori (calibrazione) seguono la mano principale, o l'altra se è l'unica visibile
    const ch = this.main.present ? this.main : this.off;
    for (const l of this.listeners) l(ch.present ? ch.obs : null, ch.features, ch.present ? ch.filteredWorld : null);
  }

  // ───────────── diagnosi delle perdite ─────────────
  /** perdite delle mani agganciate (per le statistiche e le registrazioni) */
  readonly losses = new LossTracker();
  private readonly lossWas = [false, false];
  private readonly lossHand: [LastSeenHand, LastSeenHand] = [
    { x: 0, y: 0, speed: 0, depth: 1 },
    { x: 0, y: 0, speed: 0, depth: 1 },
  ];
  private readonly lossPending = [false, false];

  private noteBefore(ch: HandChannel, i: 0 | 1): void {
    this.lossWas[i] = ch.present && ch.engaged;
    const f = ch.features;
    if (ch.present && f) {
      const h = this.lossHand[i];
      h.x = ch.lastPalm.x;
      h.y = ch.lastPalm.y;
      h.speed = Math.hypot(f.vel.x, f.vel.y);
      h.depth = f.depth;
    }
  }

  private noteAfter(ch: HandChannel, i: 0 | 1, t: number): void {
    if (this.lossWas[i] && !ch.present) {
      this.losses.lost(this.lossHand[i], t);
      this.lossPending[i] = true;
    } else if (this.lossPending[i] && ch.present) {
      this.losses.found(t);
      this.lossPending[i] = false;
    }
  }

  // ───────────── frame ─────────────
  poll(frame: InputFrame, realDt: number): void {
    if (!this.source) return;
    const hf = this.source.poll();
    if (hf) this.ingest(hf);
    const now = performance.now();
    const main = this.main;
    const off = this.off;
    main.step(now);
    off.step(now);
    if (this.suspended) return;

    this.handleChannel(main, 'main', frame, now, realDt);
    this.handleChannel(off, 'off', frame, now, realDt);
    this.handleTwoHands(main, off, frame, now);
  }

  /** La mano libera fa solo lo scudo a pugno (modalità classica). */
  private classicShield(slot: HandSlot): boolean {
    return slot === 'off' && this.offHandMode === 'shield';
  }

  private handleChannel(ch: HandChannel, slot: HandSlot, frame: InputFrame, now: number, realDt: number): void {
    const f = ch.features;
    const classic = this.classicShield(slot);
    if (slot === 'main') this.shieldAimCount = 0;
    for (const e of ch.events) this.handleEvent(e, ch, slot, classic, frame, now);
    if (slot === 'main' && this.bindings.selector.type === 'finger-count') this.fingerCountSelector(ch, frame, now);
    if (ch.engaged && ch.present && f) {
      // durante un lancio la mira è "di precisione"; se un evento l'ha già decisa (rilascio), resta quella
      if (!ch.freezeAim) ch.steerAim(clamp1(f.cursor.x * 2 - 1), clamp1(-(f.cursor.y * 2 - 1)), now, realDt, this.bindings.castAim);
      // niente rotazione ai bordi mentre carichi: la mira ferma non deve far girare la visuale
      if (slot === 'main' && !ch.isPrecise) this.edgePan(ch, f, frame, realDt);
      else ch.edgeTime = 0;
    } else {
      ch.edgeTime = 0;
    }
    ch.freezeAim = false;
    if (!ch.engaged) return;
    const triggerHeld = ch.stateOf(this.bindings.trigger) === 'held';
    const shieldUp = classic ? ch.stateOf(this.bindings.shield) === 'up' : ch.stateOf(this.bindings.guard) === 'up';
    if (shieldUp) {
      frame.shield = true;
      if (slot === 'main') frame.shieldMain = true;
      else frame.shieldOff = true;
      // con due mani lo scudo punta a metà tra le due
      const n = this.shieldAimCount++;
      frame.shieldAim.x = (frame.shieldAim.x * n + ch.aim.x) / (n + 1);
      frame.shieldAim.y = (frame.shieldAim.y * n + ch.aim.y) / (n + 1);
    }
    // tre dita alzate = corri in avanti (si gira portando la mano ai bordi, come per mirare)
    if (!classic && ch.stateOf(this.bindings.run) === 'running') {
      frame.move.z = Math.max(frame.move.z, 1);
      frame.sprint = true;
    }
    if (slot === 'main') {
      frame.aim.x = ch.aim.x;
      frame.aim.y = ch.aim.y;
      frame.aimSource = 'hands';
      frame.castHeld ||= triggerHeld;
    } else if (!classic && ch.present) {
      this.offAimBuf.x = ch.aim.x;
      this.offAimBuf.y = ch.aim.y;
      frame.offAim = this.offAimBuf;
      frame.offCastHeld ||= triggerHeld;
    }
  }

  /**
   * La mira di questo frame è quella di `lagMs` fa (prima che il gesto spostasse la mano). Resta tale fino
   * alla fine del frame: handleChannel la copia in frame.aim / frame.offAim invece di ricalcolarla.
   */
  private freezeAimAgo(ch: HandChannel, lagMs: number, now: number): void {
    ch.aimAgo(lagMs, now, this.aimTmp);
    ch.pushAim(this.aimTmp.x, this.aimTmp.y, now);
    ch.freezeAim = true;
  }

  /** Gesti a due mani (non nella modalità classica: lì la mano libera fa solo lo scudo). */
  private handleTwoHands(main: HandChannel, off: HandChannel, frame: InputFrame, now: number): void {
    const out = this.twoEvents;
    out.length = 0;
    if (this.classicShield('off')) return;
    this.twoHands.update(main, off, now, this._calibration.handSize, out);
    for (const e of out) {
      if (e === 'two.bow') frame.events.push({ type: 'gesture', id: 'bow', hand: 'main', strength: 1, phase: 'begin' });
      else if (e === 'two.clap') frame.events.push({ type: 'gesture', id: 'clap', hand: 'main', strength: clapStrength(this.twoHands.approach) });
    }
  }

  /** Visuale che ruota quando il cursore è vicino ai bordi, con accelerazione progressiva. */
  private edgePan(ch: HandChannel, f: HandFeatures, frame: InputFrame, realDt: number): void {
    const ep = this.bindings.edgePan;
    if (!ep.enabled || ch.stateOf('radial') === 'open' || ch.stateOf('rune') === 'drawing') {
      ch.edgeTime = 0;
      return;
    }
    const z = ep.zone;
    const cx = f.cursor.x;
    const cy = f.cursor.y;
    const inZone = cx > 1 - z || cx < z || cy < z || cy > 1 - z;
    ch.edgeTime = inZone ? ch.edgeTime + realDt : 0;
    if (!inZone) return;
    const ramp = ep.rampS > 0 ? Math.min(1, ch.edgeTime / ep.rampS) : 1;
    const speed = ep.speed + (ep.maxSpeed - ep.speed) * ramp * ramp;
    if (cx > 1 - z) frame.look.yaw -= speed * realDt * Math.min(1, (cx - (1 - z)) / z);
    if (cx < z) frame.look.yaw += speed * realDt * Math.min(1, (z - cx) / z);
    if (cy < z) frame.look.pitch += speed * 0.5 * realDt * Math.min(1, (z - cy) / z);
    if (cy > 1 - z) frame.look.pitch -= speed * 0.5 * realDt * Math.min(1, (cy - (1 - z)) / z);
  }

  /**
   * Forza del gesto 0,5..1: quanto lo scatto supera la soglia (al doppio e mezzo della soglia = 1).
   * Un gesto appena riconosciuto vale già metà: anche un gesto "timido" lancia qualcosa di utile.
   */
  private gestureStrength(id: string, f: HandFeatures): number {
    const p = this.poseParams;
    const ratio =
      id === 'thrust' ? f.depthRate / p.thrustRate
      : id === 'pull' ? -f.depthRate / p.pullRate
      : id === 'rise' ? f.vel.y / p.riseSpeed
      : Math.abs(f.vel.x) / p.sweepSpeed;
    return 0.5 + 0.5 * Math.min(1, Math.max(0, (ratio - 1) / 1.5));
  }

  private handleEvent(e: string, ch: HandChannel, slot: HandSlot, classicShield: boolean, frame: InputFrame, now: number): void {
    const f = ch.features;
    switch (e) {
      case 'engaged':
        ch.engaged = true;
        this.events.emit('hand.engaged', { hand: ch.side });
        return;
      case 'disengaged':
        ch.engaged = false;
        this.events.emit('hand.disengaged', { reason: 'lost' });
        return;
    }
    if (classicShield) return; // la mano dello scudo classico produce solo frame.shield (vedi handleChannel)
    switch (e) {
      case 'trigger.begin':
        // la mano che si chiude sposta il palmo: la mira torna a dove puntava prima e diventa più ferma
        ch.beginPrecision(this.bindings.castAim.anchorLagMs, now);
        frame.events.push({ type: 'cast', phase: 'begin', source: 'hands', hand: slot });
        break;
      case 'trigger.release': {
        // la mira al rilascio è quella di poco prima: aprire la mano sposta il palmo
        this.freezeAimAgo(ch, this.bindings.releaseAimLagMs, now);
        ch.endPrecision();
        frame.events.push({ type: 'cast', phase: 'release', source: 'hands', hand: slot });
        break;
      }
      case 'trigger.cancel':
        ch.endPrecision();
        frame.events.push({ type: 'cast', phase: 'cancel', source: 'hands', hand: slot });
        break;
      case 'rune.begin':
        this.strokes[slot].length = 0;
        this.drawingSlot = slot;
        break;
      case 'rune.point':
        if (f && this.strokes[slot].length < MAX_STROKE) {
          this.strokes[slot].push({ x: f.indexTip.x * this.optsMain.aspect, y: f.indexTip.y });
        }
        break;
      case 'rune.end': {
        if (this.drawingSlot === slot) this.drawingSlot = null;
        const pts = this.strokes[slot];
        // gli ultimi punti sono la mano che si riapre: non fanno parte del disegno
        pts.length = Math.max(0, pts.length - 4);
        // indice puntato senza disegnare (tratto cortissimo): nessuna runa, nessun messaggio
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
        if (len < MIN_RUNE_LENGTH) {
          pts.length = 0;
          break;
        }
        this.runeTemplates ??= buildRuneTemplates();
        const m = recognizeRune(pts, this.runeTemplates);
        this.lastRune = m ? { id: m.id || '?', score: m.score } : null;
        // mira: dove punta la mano ora (a disegno finito)
        frame.events.push({ type: 'gesture', id: m && m.id ? `rune-${m.id}` : 'rune-unknown', hand: slot, strength: 1 });
        pts.length = 0;
        break;
      }
      case 'rune.cancel':
        if (this.drawingSlot === slot) this.drawingSlot = null;
        this.strokes[slot].length = 0;
        break;
      default:
        // gesti aggiunti dai contenuti: una sequenza che emette "gesture.<id>" produce il gesto <id>
        // (lo ascoltano i moduli di gioco: dominio, corpo a corpo, segni...). La mira è quella corrente.
        if (e.startsWith('gesture.')) frame.events.push({ type: 'gesture', id: e.slice(8), hand: slot, strength: 1 });
        break;
      case 'motion.dash-left':
        frame.events.push({ type: 'dash', dir: { x: -1, z: 0 } });
        break;
      case 'motion.dash-right':
        frame.events.push({ type: 'dash', dir: { x: 1, z: 0 } });
        break;
      case 'motion.slide':
        frame.events.push({ type: 'dash', dir: { x: 0, z: 1 } });
        break;
      case 'motion.thrust':
      case 'motion.pull':
      case 'motion.rise':
      case 'motion.sweep': {
        // la mira è quella di inizio gesto: lo scatto sposta la mano
        this.freezeAimAgo(ch, GESTURE_AIM_LAG_MS, now);
        const id = e.slice('motion.'.length);
        frame.events.push({ type: 'gesture', id, hand: slot, strength: f ? this.gestureStrength(id, f) : 0.6 });
        break;
      }
      case 'radial.open':
        if (this.bindings.selector.type !== 'radial') break;
        if (f) {
          ch.radialOrigin.x = f.palm.x;
          ch.radialOrigin.y = f.palm.y;
        }
        frame.events.push({ type: 'wheel', phase: 'open', dir: { x: 0, y: 0 }, hand: slot });
        break;
      case 'radial.update':
      case 'radial.confirm':
      case 'radial.cancel': {
        if (this.bindings.selector.type !== 'radial') break;
        const dir = f ? { x: (f.palm.x - ch.radialOrigin.x) * 9, y: -(f.palm.y - ch.radialOrigin.y) * 9 } : { x: 0, y: 0 };
        const l = Math.hypot(dir.x, dir.y);
        if (l > 1) {
          dir.x /= l;
          dir.y /= l;
        }
        const phase = e === 'radial.update' ? 'update' : e === 'radial.confirm' ? 'confirm' : 'cancel';
        frame.events.push({ type: 'wheel', phase, dir, hand: slot });
        break;
      }
    }
  }

  /** Selettore alternativo: mostra N dita per scegliere l'incantesimo N. */
  private fingerCountSelector(ch: HandChannel, frame: InputFrame, now: number): void {
    const sel = this.bindings.selector;
    if (sel.type !== 'finger-count' || !ch.engaged || !ch.features) return;
    if (ch.stateOf(this.bindings.trigger) !== 'idle' || ch.poses.active['fist']) return;
    const n = ch.features.fingersUp + (ch.features.extension[0] > 1.25 ? 1 : 0);
    if (n !== ch.fingerCount.n) {
      ch.fingerCount.n = n;
      ch.fingerCount.since = now;
      ch.fingerCount.fired = false;
      return;
    }
    if (!ch.fingerCount.fired && n >= 1 && n <= 4 && now - ch.fingerCount.since > sel.holdMs) {
      ch.fingerCount.fired = true;
      frame.events.push({ type: 'select', index: n - 1, hand: 'main' });
    }
  }

  // ───────────── stato per HUD e debug ─────────────
  private channelStatus(ch: HandChannel): HandChannelStatus {
    return {
      side: ch.side,
      present: ch.present,
      engaged: ch.engaged,
      confidence: ch.obs?.score ?? 0,
      poses: Object.entries(ch.poses.active)
        .filter(([, v]) => v)
        .map(([k]) => k),
      sequences: ch.sequenceStates,
      cursor: ch.features ? { ...ch.features.cursor } : null,
    };
  }

  get status(): HandStatus {
    const main = this.channelStatus(this.main);
    const off = this.channelStatus(this.off);
    return {
      running: !!this.source,
      present: main.present || off.present,
      engaged: main.engaged || off.engaged,
      confidence: Math.max(main.confidence, off.confidence),
      poses: main.present ? main.poses : off.poses,
      sequences: main.sequences,
      hz: this.source?.stats.hz ?? 0,
      inferenceMs: this.source?.stats.inferenceMs ?? 0,
      delegate: this.source?.stats.delegate ?? '-',
      cursor: main.cursor,
      main,
      off,
      offMode: this.offHandMode,
      labelsFlipped: this.labelFlip,
    };
  }

  /** Vista di una mano per la mano 3D e il HUD. */
  view(slot: HandSlot): HandView {
    const ch = this.channel(slot);
    return { obs: ch.present ? ch.obs : null, features: ch.features, world: ch.present ? ch.filteredWorld : null, engaged: ch.engaged };
  }

  /** Mano principale (compatibilità). */
  get latest(): { obs: HandObservation | null; features: HandFeatures | null; world: Float32Array | null } {
    return this.view('main');
  }

  /** Il grilletto della mano principale è premuto (per l'effetto sulla mano 3D). */
  get triggerHeld(): boolean {
    return this.main.stateOf(this.bindings.trigger) === 'held';
  }
}

/** ms di mira "all'indietro" per i gesti di movimento (la mano si sposta durante lo scatto) */
const GESTURE_AIM_LAG_MS = 160;

function clamp1(v: number): number {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}
