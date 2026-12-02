// Una mano fisica: filtri, feature, pose, sequenze e piccola memoria della mira.
// HandInput ne possiede due (destra e sinistra) e decide cosa significano i loro eventi.
import type { HandObservation } from '../../adapters/handtracking/source';
import { ArrayFilter, type OneEuroParams } from './oneEuro';
import { computeFeatures, type Calibration, type HandFeatures } from './features';
import { GripMemory } from './gripMemory';
import { PoseTracker, SequenceRunner, type PoseDefinition, type SequenceContext, type SequenceDefinition } from './recognizers';

const IMG_FILTER: OneEuroParams = { minCutoff: 1.2, beta: 8, dCutoff: 1 };
const WORLD_FILTER: OneEuroParams = { minCutoff: 1.5, beta: 20, dCutoff: 1 };
const AIM_HISTORY = 24;
const clampN = (v: number): number => (v < -1 ? -1 : v > 1 ? 1 : v);
/** costante di tempo (s) con cui la profondità di riposo segue la mano quando si avvicina (lenta: la spinta si vede) */
const DEPTH_BASE_TAU_UP = 1.0;
/** ...e quando si allontana (veloce: tirare indietro la mano "ricarica" subito la spinta) */
const DEPTH_BASE_TAU_DOWN = 0.25;
/** smorzamento della velocità in profondità (s) */
const DEPTH_RATE_TAU = 0.08;
/** smorzamento della velocità del palmo (s) */
const VEL_TAU = 0.06;

export type HandSide = 'Right' | 'Left';

export interface ChannelFeatureOptions {
  aspect: number;
  calibration: Calibration;
  cursorPoint: 'palm' | 'index-tip';
}

export class HandChannel {
  readonly poses: PoseTracker;
  features: HandFeatures | null = null;
  filteredWorld: Float32Array | null = null;
  obs: HandObservation | null = null;
  present = false;
  lastSeen = 0;
  /** centro del palmo specchiato dell'ultimo frame visto (per associare le mani tra frame) */
  readonly lastPalm = { x: 0.5, y: 0.5 };
  /** dimensione apparente della mano nell'ultimo frame visto (polso → MCP medio, per scartare i "fantasmi") */
  lastSize = 0;
  engaged = false;
  /** ultima mira NDC valida */
  readonly aim = { x: 0, y: 0 };
  readonly radialOrigin = { x: 0.5, y: 0.5 };
  /** secondi passati di fila nella zona di rotazione ai bordi */
  edgeTime = 0;
  fingerCount = { n: 0, since: 0, fired: false };
  /** in questo frame la mira è già stata decisa da un evento (rilascio, gesto): non va ricalcolata */
  freezeAim = false;
  /** mira di precisione durante un lancio (vedi steerAim) */
  private precise = false;
  private anchor = { x: 0, y: 0 };
  private ref = { x: 0, y: 0, set: false };
  private smooth = { x: 0, y: 0 };
  /** eventi delle sequenze di questo frame (buffer riusato) */
  readonly events: string[] = [];

  private imgFilter = new ArrayFilter(63, IMG_FILTER);
  private worldFilter = new ArrayFilter(63, WORLD_FILTER);
  private runners = new Map<string, SequenceRunner>();
  /** quanto la mano si è riaperta rispetto alla presa recente (resta valida anche se la mano sparisce un attimo) */
  private grip = new GripMemory();
  private lastFrameT = 0;
  // storico della mira (anello) per prendere la mira di ~100 ms prima del rilascio
  private histX = new Float32Array(AIM_HISTORY);
  private histY = new Float32Array(AIM_HISTORY);
  private histT = new Float64Array(AIM_HISTORY);
  private histHead = 0;
  private histCount = 0;
  private readonly ctx: SequenceContext;
  private now = 0;
  /** profondità "di riposo" della mano (0 = da stimare) e ultima profondità vista */
  private depthBase = 0;
  private lastDepth = 0;
  private depthRate = 0;
  /** palmo del frame precedente (per la velocità) e velocità smussata in mani/s */
  private prevPalm = { x: 0, y: 0, ok: false };
  private velX = 0;
  private velY = 0;

  constructor(
    readonly side: HandSide,
    private poseDefs: () => PoseDefinition[],
    private sequenceDefs: () => SequenceDefinition[],
  ) {
    this.poses = new PoseTracker(poseDefs);
    // contesto delle sequenze creato una volta sola: le funzioni leggono lo stato corrente
    this.ctx = {
      now: 0,
      inStateMs: 0,
      present: false,
      lostMs: 0,
      features: null,
      pose: (id) => this.poses.active[id] ?? false,
      heldMs: (id) => this.poses.heldMs(id, this.now),
      stateOf: (id) => this.stateOf(id),
      params: this.poses.params,
    };
  }

  /** Inizio di un lancio: la mira si ancora a dove puntava la mano `lagMs` fa, prima di chiudersi. */
  beginPrecision(lagMs: number, now: number): void {
    this.aimAgo(lagMs, now, this.anchor);
    this.smooth.x = this.anchor.x;
    this.smooth.y = this.anchor.y;
    this.ref.set = false;
    this.precise = true;
  }

  endPrecision(): void {
    this.precise = false;
  }

  get isPrecise(): boolean {
    return this.precise;
  }

  /**
   * Mira di questo frame dal cursore grezzo (NDC). Normalmente lo segue; durante un lancio parte dall'ancora
   * e si sposta solo di `sensitivity` volte quanto si muove la mano, smorzata.
   */
  steerAim(rawX: number, rawY: number, now: number, dt: number, cfg: { sensitivity: number; smoothMs: number }): void {
    if (!this.precise) {
      this.pushAim(rawX, rawY, now);
      return;
    }
    if (!this.ref.set) {
      this.ref.x = rawX;
      this.ref.y = rawY;
      this.ref.set = true;
    }
    const tx = clampN(this.anchor.x + (rawX - this.ref.x) * cfg.sensitivity);
    const ty = clampN(this.anchor.y + (rawY - this.ref.y) * cfg.sensitivity);
    const k = cfg.smoothMs > 0 ? 1 - Math.exp((-dt * 1000) / cfg.smoothMs) : 1;
    this.smooth.x += (tx - this.smooth.x) * k;
    this.smooth.y += (ty - this.smooth.y) * k;
    this.pushAim(this.smooth.x, this.smooth.y, now);
  }

  reset(now: number): void {
    this.imgFilter.reset();
    this.worldFilter.reset();
    this.poses.reset(now);
    this.runners.clear();
    this.grip.reset();
    this.features = null;
    this.filteredWorld = null;
    this.obs = null;
    this.present = false;
    this.engaged = false;
    this.edgeTime = 0;
    this.precise = false;
    this.freezeAim = false;
    this.histCount = 0;
    this.lastFrameT = 0;
    this.depthBase = 0;
    this.lastDepth = 0;
    this.depthRate = 0;
    this.prevPalm.ok = false;
    this.velX = 0;
    this.velY = 0;
  }

  /** Nuova osservazione dal tracker (o null se questa mano non c'è in questo frame). */
  ingest(obs: HandObservation | null, t: number, opts: ChannelFeatureOptions, extendedThreshold: number): void {
    const dt = this.lastFrameT ? Math.max(0.001, (t - this.lastFrameT) / 1000) : 1 / 30;
    this.lastFrameT = t;
    if (!obs) {
      if (this.present) {
        this.imgFilter.reset();
        this.worldFilter.reset();
      }
      this.present = false;
      this.features = null;
      this.obs = null;
      this.depthBase = 0;
      this.depthRate = 0;
      this.prevPalm.ok = false;
      this.velX = 0;
      this.velY = 0;
      return;
    }
    const img = this.imgFilter.apply(obs.image, dt);
    const world = this.worldFilter.apply(obs.world, dt);
    this.features = computeFeatures(img, world, this.side, obs.score, {
      aspect: opts.aspect,
      calibration: opts.calibration,
      cursorPoint: opts.cursorPoint,
      extendedThreshold,
    });
    this.grip.apply(this.features, dt);
    this.trackDepth(this.features, dt);
    this.trackVelocity(this.features, dt, opts.calibration.handSize);
    this.lastPalm.x = this.features.palm.x;
    this.lastPalm.y = this.features.palm.y;
    this.lastSize = this.features.depth * opts.calibration.handSize;
    this.filteredWorld = world;
    this.obs = obs;
    this.present = true;
    this.lastSeen = performance.now();
  }

  /**
   * Profondità relativa e velocità in profondità. La base segue la mano lentamente quando si avvicina
   * e in fretta quando si allontana; resta ferma mentre è attiva una posa di spinta (es. lo scudo).
   */
  private trackDepth(f: HandFeatures, dt: number): void {
    const d = Math.max(1e-3, f.depth);
    if (this.depthBase <= 0) {
      this.depthBase = d;
      this.lastDepth = d;
      this.depthRate = 0;
    } else {
      let hold = false;
      for (const def of this.poseDefs()) {
        if (def.holdsDepthBase && this.poses.active[def.id]) {
          hold = true;
          break;
        }
      }
      if (!hold) {
        const tau = d > this.depthBase ? DEPTH_BASE_TAU_UP : DEPTH_BASE_TAU_DOWN;
        this.depthBase += (d - this.depthBase) * (1 - Math.exp(-dt / tau));
      }
      const r = Math.log(d / this.lastDepth) / dt;
      this.depthRate += (r - this.depthRate) * (1 - Math.exp(-dt / DEPTH_RATE_TAU));
      this.lastDepth = d;
    }
    f.depthRel = d / this.depthBase;
    f.depthRate = this.depthRate;
  }

  /** Velocità del palmo in "mani al secondo": vale uguale da vicino e da lontano. */
  private trackVelocity(f: HandFeatures, dt: number, calibHandSize: number): void {
    const size = Math.max(0.02, f.depth * calibHandSize);
    if (this.prevPalm.ok) {
      const vx = (f.palm.x - this.prevPalm.x) / size / dt;
      const vy = -(f.palm.y - this.prevPalm.y) / size / dt;
      const k = 1 - Math.exp(-dt / VEL_TAU);
      this.velX += (vx - this.velX) * k;
      this.velY += (vy - this.velY) * k;
    }
    this.prevPalm.x = f.palm.x;
    this.prevPalm.y = f.palm.y;
    this.prevPalm.ok = true;
    f.vel.x = this.velX;
    f.vel.y = this.velY;
  }

  /** Aggiorna pose e sequenze; gli eventi finiscono in `this.events`. */
  step(now: number): void {
    this.now = now;
    this.poses.update(this.present ? this.features : null, now);
    const c = this.ctx;
    c.now = now;
    c.present = this.present;
    c.lostMs = this.present ? 0 : now - this.lastSeen;
    c.features = this.features;
    // HandInput può sostituire l'oggetto delle soglie (condiviso tra le due mani)
    c.params = this.poses.params;
    this.events.length = 0;
    for (const def of this.sequenceDefs()) this.runner(def, now).update(this.ctx, this.events);
  }

  stateOf(id: string): string {
    return this.runners.get(id)?.state ?? 'idle';
  }

  /** Registra la mira corrente nello storico. */
  pushAim(x: number, y: number, now: number): void {
    this.aim.x = x;
    this.aim.y = y;
    this.histX[this.histHead] = x;
    this.histY[this.histHead] = y;
    this.histT[this.histHead] = now;
    this.histHead = (this.histHead + 1) % AIM_HISTORY;
    this.histCount = Math.min(AIM_HISTORY, this.histCount + 1);
  }

  /** Mira di `lagMs` fa (la più vecchia disponibile se lo storico è corto). Scrive in `out`. */
  aimAgo(lagMs: number, now: number, out: { x: number; y: number }): void {
    out.x = this.aim.x;
    out.y = this.aim.y;
    const target = now - lagMs;
    for (let k = 1; k <= this.histCount; k++) {
      const i = (this.histHead - k + AIM_HISTORY) % AIM_HISTORY;
      out.x = this.histX[i]!;
      out.y = this.histY[i]!;
      if (this.histT[i]! <= target) return;
    }
  }

  private runner(def: SequenceDefinition, now: number): SequenceRunner {
    let r = this.runners.get(def.id);
    if (!r || r.def !== def) {
      r = new SequenceRunner(def, now);
      this.runners.set(def.id, r);
    }
    return r;
  }

  get sequenceStates(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, r] of this.runners) out[k] = r.state;
    return out;
  }
}
