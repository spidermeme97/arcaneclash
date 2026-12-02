// Dispositivo touch (telefoni e tablet) → intenti. Stesso InputFrame di tastiera e mani: il gameplay non cambia.
//
// Disposizione (pensata per i pollici, uguale in verticale e in orizzontale):
//  · metà sinistra: joystick che compare dove appoggi il pollice; spinto fino al bordo = corsa;
//  · metà destra: trascina per guardare intorno;
//  · in basso a destra: Lancia (tieni per caricare, rilascia per lanciare; mentre lo tieni puoi anche mirare),
//    Scudo (tieni), Salto, Scatto/scivolata, Runa (tocca e poi disegna la forma col dito a destra);
//  · in alto a destra: pausa e cambio visuale; si tocca uno slot della barra in alto per scegliere l'incantesimo.
//  · secondo arco (solo dove i moduli sono attivi): Santuario, Cerchio Minimo, Pugno (tieni = caricato),
//    Intonazione (tieni = livello più alto), Arma successiva. Emettono gli stessi intenti `action` dei tasti.
//
// Gesti a due mani fatti con un pollice solo:
//  · Arco: doppio tocco su Lancia tenendo giù il secondo tocco (carica), poi rilascia per scoccare;
//  · Battito: doppio tocco veloce su Scudo;
//  · Scudo largo: tieni Scudo e trascina il pollice fuori dal pulsante (resta largo finché non lo alzi).
import { isGameSurface, lockPageZoom } from './noZoom';
import type { InputFrame } from './intents';
import { buildRuneTemplates, recognizeRune, type RuneTemplate, type Stroke } from '../gestures/strokes';
import { t, type I18nKey } from '../ui/i18n';

/** Raggio del joystick in pixel CSS. */
export const STICK_RADIUS = 56;
/** Oltre questa spinta (0..1) il mago corre. */
export const SPRINT_AT = 0.9;
/** Zona morta del joystick (0..1). */
export const DEAD_ZONE = 0.12;
/** Radianti per pixel trascinato (a sensibilità 1). */
export const LOOK_RAD_PER_PX = 0.0058;

/** Tempo massimo (ms) fra il primo tocco e il secondo di un doppio tocco. */
export const DOUBLE_TAP_MS = 300;
/** Il primo tocco di un doppio tocco deve essere breve (ms). */
export const TAP_MAX_MS = 250;
/** Trascinando il pollice sullo Scudo oltre questi pixel lo scudo diventa largo. */
export const WIDE_SHIELD_PX = 36;

/**
 * Riconosce il doppio tocco su un pulsante: `press(t)` dice se questa pressione è il secondo tocco
 * (il primo era breve e finito da meno di DOUBLE_TAP_MS). `release(t)` va chiamata quando il dito si alza.
 */
export class DoubleTap {
  private downAt = -Infinity;
  private lastTapEnd = -Infinity;

  press(t: number): boolean {
    const second = t - this.lastTapEnd <= DOUBLE_TAP_MS;
    this.downAt = t;
    // dopo un doppio tocco si ricomincia: tre tocchi non fanno due doppi
    this.lastTapEnd = -Infinity;
    return second;
  }

  release(t: number, wasSecond: boolean): void {
    this.lastTapEnd = !wasSecond && t - this.downAt <= TAP_MAX_MS ? t : -Infinity;
  }
}

export interface StickOut {
  x: number;
  z: number;
  mag: number;
}

/**
 * Spostamento del pollice (pixel, y verso il basso) → movimento (x destra, z avanti), lunghezza ≤ 1.
 * Zona morta riscalata: appena fuori dalla zona morta il movimento parte da 0, non a scatto.
 */
export function stickToMove(dx: number, dy: number, radius: number, out: StickOut): StickOut {
  const len = Math.hypot(dx, dy);
  const raw = Math.min(1, len / radius);
  if (raw <= DEAD_ZONE || len < 1e-6) {
    out.x = 0;
    out.z = 0;
    out.mag = 0;
    return out;
  }
  const mag = (raw - DEAD_ZONE) / (1 - DEAD_ZONE);
  out.x = (dx / len) * mag;
  out.z = (-dy / len) * mag;
  out.mag = mag;
  return out;
}

type Role = 'move' | 'look' | 'cast' | 'shield' | 'rune';

interface Finger {
  role: Role;
  x0: number;
  y0: number;
  x: number;
  y: number;
  /** secondo tocco di un doppio tocco (Arco su Lancia, Battito su Scudo) */
  second?: boolean;
  /** scudo trascinato fuori: largo */
  wide?: boolean;
}

const SVG = (body: string) =>
  `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  cast: SVG('<path d="M4 20 15 9"/><path d="m15 9 2-2"/><path d="M18 2v3M21 5h-3M20 9l-1.5-1.5M13 3.5 14.5 5"/><circle cx="17.5" cy="6.5" r="1.2" fill="currentColor"/>'),
  shield: SVG('<path d="M12 3 5 6v6c0 4.2 3 7.4 7 9 4-1.6 7-4.8 7-9V6l-7-3Z"/>'),
  jump: SVG('<path d="M12 19V6"/><path d="m6 11 6-6 6 6"/>'),
  dash: SVG('<path d="M4 12h11"/><path d="m11 6 6 6-6 6"/><path d="M20 6v12"/>'),
  pause: SVG('<path d="M9 5v14M15 5v14"/>'),
  rune: SVG('<path d="M3.5 18.5c2.5-6 5-7 6.5-3.5s3.5 2.5 5-2 3-5.5 5-6"/><path d="M18 2.5v3M16.5 4h3"/><circle cx="3.5" cy="18.5" r="1" fill="currentColor"/>'),
  view: SVG('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  domain: SVG('<path d="M3 19h18"/><path d="M5 19a7 7 0 0 1 14 0"/><path d="M8.5 19a3.5 3.5 0 0 1 7 0"/><path d="M12 4v3M5.6 6.6l2 2M18.4 6.6l-2 2"/>'),
  circle: SVG('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>'),
  melee: SVG('<path d="M7 11V7.5a1.5 1.5 0 0 1 3 0V11"/><path d="M10 10V6.5a1.5 1.5 0 0 1 3 0V10"/><path d="M13 10V7.5a1.5 1.5 0 0 1 3 0V12"/><path d="M7 10.5a1.5 1.5 0 0 0-3 0V13c0 4.4 3 7.5 7 7.5h1c3.3 0 5-2.6 5-6V11"/>'),
  chant: SVG('<path d="M12 3 5 7v10l7 4 7-4V7l-7-4Z"/><path d="M12 8v8M9 10.5l3-2.5 3 2.5"/>'),
  weapon: SVG('<path d="M14.5 4.5 19.5 4.5 19.5 9.5 9 20 4 15 14.5 4.5Z"/><path d="M7 13l4 4M3 21l2.5-2.5"/>'),
  arts: SVG('<path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><path d="m12 7.5 1.6 2.9 2.9 1.6-2.9 1.6L12 16.5l-1.6-2.9L7.5 12l2.9-1.6Z"/>'),
  breath: SVG('<path d="M12 21c-4-2.5-7-5.6-7-9.2A3.8 3.8 0 0 1 12 9.5a3.8 3.8 0 0 1 7 2.3c0 3.6-3 6.7-7 9.2Z"/><path d="M12 13v4M10 15h4"/>'),
};

/** Azioni dei moduli con un pulsante touch: id dell'intento, icona, etichetta accessibile. */
export const TOUCH_ACTIONS = [
  { id: 'domain', icon: 'domain', label: 'touch.act.domain' },
  { id: 'minimal-circle', icon: 'circle', label: 'touch.act.minimal-circle' },
  { id: 'melee', icon: 'melee', label: 'touch.act.melee' },
  { id: 'chant', icon: 'chant', label: 'touch.act.chant' },
  { id: 'breath', icon: 'breath', label: 'touch.act.breath' },
  { id: 'weapon-next', icon: 'weapon', label: 'touch.act.weapon-next' },
] as const;
export type TouchActionId = (typeof TOUCH_ACTIONS)[number]['id'];

/**
 * Coda degli intenti `action` dei pulsanti touch: un tocco = begin, il dito che si alza = end.
 * Array preallocati riusati ogni frame (nessuna allocazione a regime).
 */
export class ActionQueue {
  readonly begins: string[] = [];
  readonly ends: string[] = [];
  private held = new Set<string>();
  press(id: string): void {
    if (this.held.has(id)) return;
    this.held.add(id);
    this.begins.push(id);
  }
  release(id: string): void {
    if (!this.held.delete(id)) return;
    this.ends.push(id);
  }
  releaseAll(): void {
    for (const id of this.held) this.ends.push(id);
    this.held.clear();
  }
  isHeld(id: string): boolean {
    return this.held.has(id);
  }
  /** Scrive gli intenti nel frame e svuota la coda. */
  flush(frame: InputFrame): void {
    for (const id of this.begins) frame.events.push({ type: 'action', id, phase: 'begin' });
    for (const id of this.ends) frame.events.push({ type: 'action', id, phase: 'end' });
    this.begins.length = 0;
    this.ends.length = 0;
  }
}

export class TouchDevice {
  readonly id = 'touch';
  /** comandi touch visibili e attivi (telefono, o l'ultimo input è stato un dito) */
  enabled = false;
  sensitivity = 1;
  /** chiamata quando `enabled` cambia (per esempio per non chiedere il blocco del mouse) */
  onToggle: ((enabled: boolean) => void) | null = null;
  /** l'azione del modulo è usabile ora (modalità giusta, giocatore in gioco): altrimenti il pulsante sparisce */
  actionAvailable: (id: TouchActionId) => boolean = () => false;
  /** riempimento 0..1 dell'anello del pulsante (es. Risonanza del Santuario); negativo = nessun anello */
  actionFill: (id: TouchActionId) => number = () => -1;

  private root: HTMLDivElement;
  private stickBase: HTMLDivElement;
  private stickKnob: HTMLDivElement;
  private castBtn: HTMLButtonElement;
  private shieldBtn: HTMLButtonElement;
  private fingers = new Map<number, Finger>();
  private stick = { x: 0, z: 0, mag: 0 };
  private lookDx = 0;
  private lookDy = 0;
  private castBegin = false;
  private castRelease = false;
  private jumpPressed = false;
  private dashPressed = false;
  private pausePressed = false;
  private viewPressed = false;
  private selectIndex = -1;
  private shown = false;
  // rune disegnate col dito
  private runeBtn: HTMLButtonElement;
  private runeArmed = false;
  private runePoints: Stroke = [];
  private runeTrail: SVGPolylineElement;
  private runeSvg: SVGSVGElement;
  private runeTemplates: RuneTemplate[] = buildRuneTemplates();
  private runeResult: string | null = null;
  // gesti a due mani
  private castTaps = new DoubleTap();
  private shieldTaps = new DoubleTap();
  private bowPressed = false;
  private clapPressed = false;
  // pulsanti delle azioni dei moduli
  private actions = new ActionQueue();
  private actionBtns: Array<{ id: TouchActionId; el: HTMLButtonElement; shown: boolean; fill: number }> = [];
  // "Arti": le azioni meno frequenti in una colonna che si apre al tocco
  private artsBtn: HTMLButtonElement;
  private artsOpen = false;
  private artsReady = false;
  private artsTouched = 0;
  // ruota degli incantesimi: chiusa, si apre toccando il nome della magia sopra Lancia
  private wheelOpen = false;
  private chipPointer = -1;
  private chipX = 0;

  constructor(
    private host: HTMLElement,
    /** il gioco è attivo (non nei menu): i comandi si vedono solo in partita */
    private isActive: () => boolean,
    touchOnly: boolean,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'touch-ui hidden';
    const zone = (cls: string, role: Role) => {
      const z = document.createElement('div');
      z.className = `tz ${cls}`;
      z.addEventListener('pointerdown', (e) => this.down(e, role));
      return z;
    };
    const moveZone = zone('tz-move', 'move');
    const lookZone = zone('tz-look', 'look');
    this.stickBase = document.createElement('div');
    this.stickBase.className = 'stick idle';
    this.stickKnob = document.createElement('div');
    this.stickKnob.className = 'stick-knob';
    this.stickBase.appendChild(this.stickKnob);
    moveZone.appendChild(this.stickBase);

    const btn = (cls: string, icon: string, label: string) => {
      const b = document.createElement('button');
      b.className = `tbtn ${cls}`;
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.innerHTML = icon;
      return b;
    };
    this.castBtn = btn('tb-cast', ICONS.cast, 'cast');
    this.castBtn.addEventListener('pointerdown', (e) => this.down(e, 'cast'));
    this.shieldBtn = btn('tb-shield', ICONS.shield, 'shield');
    this.shieldBtn.addEventListener('pointerdown', (e) => this.down(e, 'shield'));
    const tap = (b: HTMLButtonElement, fn: () => void) => {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.classList.add('on');
        fn();
        this.buzz(8);
      });
      const off = () => b.classList.remove('on');
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
      b.addEventListener('pointerleave', off);
      return b;
    };
    const jump = tap(btn('tb-jump', ICONS.jump, 'jump'), () => (this.jumpPressed = true));
    const dash = tap(btn('tb-dash', ICONS.dash, 'dash'), () => (this.dashPressed = true));
    const pause = tap(btn('tb-pause small', ICONS.pause, 'pause'), () => (this.pausePressed = true));
    const view = tap(btn('tb-view small', ICONS.view, 'view'), () => (this.viewPressed = true));
    this.runeBtn = tap(btn('tb-rune', ICONS.rune, 'rune'), () => this.armRune(!this.runeArmed));
    const ns = 'http://www.w3.org/2000/svg';
    this.runeSvg = document.createElementNS(ns, 'svg');
    this.runeSvg.setAttribute('class', 'rune-trail hidden');
    this.runeTrail = document.createElementNS(ns, 'polyline');
    this.runeSvg.appendChild(this.runeTrail);
    this.runeBtn.classList.add('tb-act');
    const cluster = document.createElement('div');
    cluster.className = 'touch-cluster';
    cluster.append(this.castBtn, this.shieldBtn, jump, dash);
    // pulsanti delle meccaniche: fila in basso al centro (orizzontale), colonna sopra il joystick (verticale)
    const acts = document.createElement('div');
    acts.className = 'touch-acts';
    for (const a of TOUCH_ACTIONS) {
      const el = btn(`tb-act tb-act-${a.id} hidden`, ICONS[a.icon], t(a.label as I18nKey));
      el.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* puntatore già rilasciato */
        }
        el.classList.add('on');
        this.actions.press(a.id);
        this.artsTouched = e.timeStamp;
        this.buzz(10);
      });
      const off = () => {
        el.classList.remove('on');
        this.actions.release(a.id);
      };
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      this.actionBtns.push({ id: a.id, el, shown: false, fill: -2 });
      // il corpo a corpo si usa spesso: sta accanto a Lancia; il resto è raccolto in "Arti"
      if (a.id === 'melee') cluster.appendChild(el);
      else acts.appendChild(el);
    }
    acts.appendChild(this.runeBtn);
    this.artsBtn = btn('tb-arts', ICONS.arts, t('touch.arts'));
    this.artsBtn.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      this.setWheel(false);
      this.setArts(!this.artsOpen);
      this.buzz(8);
    });
    const arts = document.createElement('div');
    arts.className = 'touch-arts';
    arts.append(acts, this.artsBtn);
    const top = document.createElement('div');
    top.className = 'touch-top';
    top.append(view, pause);
    this.root.append(moveZone, lookZone, this.runeSvg, cluster, arts, top);
    host.appendChild(this.root);

    // dita che si muovono o si alzano ovunque (anche fuori dal pulsante da cui sono partite)
    window.addEventListener('pointermove', this.move, { passive: false });
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointerup', this.onChipUp);
    window.addEventListener('pointercancel', this.up);
    window.addEventListener('blur', this.releaseAll);
    document.addEventListener('visibilitychange', this.releaseAll);
    // scelta dell'incantesimo: tocco su uno slot della barra in alto
    host.addEventListener('pointerdown', this.onSlot, true);
    // dispositivi ibridi: compare al primo tocco, sparisce quando torna il mouse
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.setEnabled(true);
    }, true);
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' && !touchOnly && (e.movementX !== 0 || e.movementY !== 0)) this.setEnabled(false);
    });
    this.setEnabled(touchOnly);
    // telefoni: il doppio tocco su Lancia o un pizzico non devono ingrandire la pagina (Safari su iPhone)
    lockPageZoom(document, isGameSurface);
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    document.documentElement.classList.toggle('touch-on', on);
    if (!on) this.releaseAll();
    this.onToggle?.(on);
  }

  private buzz(ms: number): void {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* non supportato */
    }
  }

  private setArts(on: boolean): void {
    if (on === this.artsOpen) return;
    this.artsOpen = on;
    this.artsTouched = performance.now();
    this.root.classList.toggle('arts-open', on);
    this.artsBtn.classList.toggle('on', on);
  }

  private setWheel(on: boolean): void {
    if (on === this.wheelOpen) return;
    this.wheelOpen = on;
    document.documentElement.classList.toggle('wheel-open', on);
  }

  /** Scorrimento sul nome della magia: la successiva o la precedente (in giro). */
  private cycleSpell(step: number): void {
    const slots = this.host.querySelectorAll('.spellbar .slot');
    const n = slots.length;
    if (!n) return;
    let cur = 0;
    for (let i = 0; i < n; i++) if (slots[i]!.classList.contains('selected')) cur = i;
    this.selectIndex = (cur + step + n) % n;
    this.buzz(6);
  }

  private readonly onChipUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.chipPointer) return;
    this.chipPointer = -1;
    const dx = e.clientX - this.chipX;
    if (Math.abs(dx) > 28) this.cycleSpell(dx < 0 ? 1 : -1);
    else this.setWheel(!this.wheelOpen);
  };

  /** Modalità runa: il prossimo tratto sul lato destro è un disegno, non uno sguardo. */
  private armRune(on: boolean): void {
    if (on) this.setArts(false);
    this.runeArmed = on;
    this.runeBtn.classList.toggle('armed', on);
    this.root.classList.toggle('drawing', on);
  }

  private down(e: PointerEvent, role: Role): void {
    if (!this.enabled) return;
    e.preventDefault();
    e.stopPropagation();
    this.setWheel(false);
    if (role === 'move' || role === 'look') this.setArts(false);
    if (role === 'look' && this.runeArmed) {
      role = 'rune';
      this.runePoints = [{ x: e.clientX, y: e.clientY }];
      this.runeSvg.classList.remove('hidden');
      this.drawTrail();
    }
    // un solo dito per ruolo (il secondo dito sul joystick guarda intorno, come nei giochi mobile)
    for (const f of this.fingers.values()) if (f.role === role) role = role === 'move' ? 'look' : role;
    for (const f of this.fingers.values()) if (f.role === role && (role === 'cast' || role === 'shield')) return;
    const finger: Finger = { role, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
    this.fingers.set(e.pointerId, finger);
    if (role === 'move') {
      const r = this.root.getBoundingClientRect();
      this.stickBase.classList.remove('idle');
      this.stickBase.style.left = `${e.clientX - r.left}px`;
      this.stickBase.style.top = `${e.clientY - r.top}px`;
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
    } else if (role === 'cast') {
      this.castBegin = true;
      this.castBtn.classList.add('on');
      if (this.castTaps.press(e.timeStamp)) {
        // doppio tocco tenuto: Arco (carica finché tieni, scocca al rilascio)
        finger.second = true;
        this.bowPressed = true;
        this.castBtn.classList.add('bow');
        this.buzz(18);
      }
    } else if (role === 'shield') {
      this.shieldBtn.classList.add('on');
      this.buzz(6);
      if (this.shieldTaps.press(e.timeStamp)) {
        finger.second = true;
        this.clapPressed = true;
        this.buzz(30);
      }
    }
  }

  private readonly move = (e: PointerEvent): void => {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    e.preventDefault();
    const dx = e.clientX - f.x;
    const dy = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    if (f.role === 'move') {
      stickToMove(f.x - f.x0, f.y - f.y0, STICK_RADIUS, this.stick);
      const ox = f.x - f.x0;
      const oy = f.y - f.y0;
      const l = Math.hypot(ox, oy);
      const k = l > STICK_RADIUS ? STICK_RADIUS / l : 1;
      this.stickKnob.style.transform = `translate(calc(-50% + ${(ox * k).toFixed(1)}px), calc(-50% + ${(oy * k).toFixed(1)}px))`;
      this.stickBase.classList.toggle('run', this.stick.mag >= SPRINT_AT);
    } else if (f.role === 'rune') {
      const last = this.runePoints[this.runePoints.length - 1];
      if (!last || Math.hypot(last.x - f.x, last.y - f.y) > 3) {
        this.runePoints.push({ x: f.x, y: f.y });
        this.drawTrail();
      }
    } else if (f.role === 'shield') {
      if (!f.wide && Math.hypot(f.x - f.x0, f.y - f.y0) > WIDE_SHIELD_PX) {
        f.wide = true;
        this.shieldBtn.classList.add('wide');
        this.buzz(12);
      }
    } else if (f.role === 'look' || f.role === 'cast') {
      // anche il dito sul pulsante Lancia mira: carichi e intanto aggiusti il colpo
      this.lookDx += dx;
      this.lookDy += dy;
    }
  };

  private readonly up = (e: PointerEvent): void => {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.role === 'cast') this.castTaps.release(e.timeStamp, !!f.second);
    else if (f.role === 'shield') this.shieldTaps.release(e.timeStamp, !!f.second);
    this.endFinger(f);
  };

  private endFinger(f: Finger): void {
    if (f.role === 'move') {
      this.stick.x = 0;
      this.stick.z = 0;
      this.stick.mag = 0;
      this.stickBase.classList.add('idle');
      this.stickBase.classList.remove('run');
      this.stickBase.style.left = '';
      this.stickBase.style.top = '';
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
    } else if (f.role === 'cast') {
      this.castRelease = true;
      this.castBtn.classList.remove('on', 'bow');
      this.buzz(14);
    } else if (f.role === 'shield') {
      this.shieldBtn.classList.remove('on', 'wide');
    } else if (f.role === 'rune') {
      const m = this.runePoints.length >= 8 ? recognizeRune(this.runePoints, this.runeTemplates) : null;
      this.runeResult = m?.id ? `rune-${m.id}` : 'rune-unknown';
      this.buzz(m?.id ? 20 : 6);
      this.armRune(false);
      this.runeSvg.classList.add('fade');
      setTimeout(() => {
        this.runeSvg.classList.add('hidden');
        this.runeSvg.classList.remove('fade');
      }, 350);
    }
  }

  private drawTrail(): void {
    const r = this.root.getBoundingClientRect();
    let pts = '';
    for (const p of this.runePoints) pts += `${(p.x - r.left).toFixed(1)},${(p.y - r.top).toFixed(1)} `;
    this.runeTrail.setAttribute('points', pts);
  }

  private readonly releaseAll = (): void => {
    for (const f of this.fingers.values()) this.endFinger(f);
    this.fingers.clear();
    this.actions.releaseAll();
    for (const b of this.actionBtns) b.el.classList.remove('on');
  };

  /** Mostra solo i pulsanti delle azioni disponibili e aggiorna il loro anello (scritture DOM solo se cambia). */
  private refreshActions(): void {
    let ready = false;
    for (const b of this.actionBtns) {
      if (b.shown && b.id !== 'melee' && b.fill >= 1) ready = true;
      const show = this.actionAvailable(b.id);
      if (show !== b.shown) {
        b.shown = show;
        b.el.classList.toggle('hidden', !show);
        if (!show && this.actions.isHeld(b.id)) {
          this.actions.release(b.id);
          b.el.classList.remove('on');
        }
      }
      if (show) {
        const f = this.actionFill(b.id);
        const q = f < 0 ? -1 : Math.round(f * 40) / 40;
        if (q !== b.fill) {
          b.fill = q;
          b.el.classList.toggle('ring', q >= 0);
          b.el.classList.toggle('ready', q >= 1);
          if (q >= 0) b.el.style.setProperty('--fill', `${Math.round(q * 360)}deg`);
        }
      }
    }
    if (ready !== this.artsReady) {
      this.artsReady = ready;
      this.artsBtn.classList.toggle('ready', ready);
    }
  }

  private readonly onSlot = (e: PointerEvent): void => {
    if (!this.enabled || !this.isActive()) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('.spell-name')) {
      e.preventDefault();
      e.stopPropagation();
      this.chipPointer = e.pointerId;
      this.chipX = e.clientX;
      this.setArts(false);
      return;
    }
    const slot = target?.closest?.('.spellbar .slot');
    if (!slot?.parentElement) return;
    this.setWheel(false);
    e.preventDefault();
    e.stopPropagation();
    this.selectIndex = Array.prototype.indexOf.call(slot.parentElement.children, slot) as number;
    this.buzz(6);
  };

  private anyActionHeld(): boolean {
    for (const b of this.actionBtns) if (this.actions.isHeld(b.id)) return true;
    return false;
  }

  private holding(role: Role): Finger | undefined {
    for (const f of this.fingers.values()) if (f.role === role) return f;
    return undefined;
  }

  /** Scrive lo stato di questo frame nell'InputFrame condiviso. */
  poll(frame: InputFrame): void {
    const active = this.enabled && this.isActive();
    if (active !== this.shown) {
      this.shown = active;
      this.root.classList.toggle('hidden', !active);
      if (!active) {
        this.releaseAll();
        this.setWheel(false);
        this.setArts(false);
      }
    }
    if (active) {
      if (this.pausePressed) frame.events.push({ type: 'pause' });
      if (this.viewPressed) frame.events.push({ type: 'view' });
      if (this.selectIndex >= 0) frame.events.push({ type: 'select', index: this.selectIndex });
      if (this.runeResult) frame.events.push({ type: 'gesture', id: this.runeResult, hand: 'main', strength: 1 });
      this.refreshActions();
      if (this.artsOpen && performance.now() - this.artsTouched > 6000 && !this.anyActionHeld()) this.setArts(false);
      this.actions.flush(frame);
      frame.move.x += this.stick.x;
      frame.move.z += this.stick.z;
      frame.sprint ||= this.stick.mag >= SPRINT_AT;
      frame.jump ||= this.jumpPressed;
      if (this.dashPressed) {
        // come col tasto C: nella direzione in cui ti muovi, in avanti (scivolata) se sei fermo
        const l = Math.hypot(this.stick.x, this.stick.z);
        frame.events.push({ type: 'dash', dir: l > 0.25 ? { x: this.stick.x / l, z: this.stick.z / l } : { x: 0, z: 1 } });
      }
      const k = LOOK_RAD_PER_PX * this.sensitivity;
      frame.look.yaw -= this.lookDx * k;
      frame.look.pitch -= this.lookDy * k;
      if (this.castBegin) frame.events.push({ type: 'cast', phase: 'begin', source: 'kbm', hand: 'main' });
      // dopo il 'begin': l'Arco annulla la carica normale e carica sé stesso, il rilascio di Lancia lo scocca
      if (this.bowPressed) frame.events.push({ type: 'gesture', id: 'bow', hand: 'main', strength: 1, phase: 'begin' });
      if (this.castRelease) frame.events.push({ type: 'cast', phase: 'release', source: 'kbm', hand: 'main' });
      if (this.clapPressed) frame.events.push({ type: 'gesture', id: 'clap', hand: 'main', strength: 1 });
      if (this.holding('cast')) frame.castHeld = true;
      const shield = this.holding('shield');
      if (shield) {
        frame.shield = true;
        // scudo largo = come le due mani a scudo insieme
        if (shield.wide) {
          frame.shieldMain = true;
          frame.shieldOff = true;
        }
      }
    }
    this.lookDx = 0;
    this.lookDy = 0;
    this.castBegin = false;
    this.castRelease = false;
    this.jumpPressed = false;
    this.dashPressed = false;
    this.pausePressed = false;
    this.viewPressed = false;
    this.selectIndex = -1;
    this.runeResult = null;
    this.actions.begins.length = 0;
    this.actions.ends.length = 0;
    this.bowPressed = false;
    this.clapPressed = false;
  }
}
