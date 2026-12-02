// Motore dei gesti, in due famiglie:
//  · Pose statiche: condizioni sulle feature, con durata minima di entrata/uscita (isteresi temporale).
//  · Sequenze: piccole macchine a stati che combinano pose e tempo ed emettono eventi con nome.
// Le definizioni concrete stanno in content/gestures: qui c'è solo il motore.
import type { HandFeatures } from './features';

/** Parametri regolabili dal pannello debug, condivisi da tutte le pose. */
export interface PoseParams {
  extended: number;
  folded: number;
  pinchClose: number;
  pinchOpen: number;
  /** spinta del palmo: profondità relativa per entrare (scudo alzato) */
  pushIn: number;
  /** spinta del palmo: sotto questa profondità relativa lo scudo si abbassa */
  pushOut: number;
  /** gesto Spinta: velocità minima verso la camera all'apertura del pugno (ln profondità / s) */
  thrustRate: number;
  /** gesto Strappo: velocità minima all'indietro col pugno chiuso (ln profondità / s, valore positivo) */
  pullRate: number;
  /** gesto Alzata: velocità minima verso l'alto col palmo in su (mani / s) */
  riseSpeed: number;
  /** gesto Spazzata: velocità minima di lato con la mano di taglio (mani / s) */
  sweepSpeed: number;
  /** il pizzico si considera lasciato anche se pollice e indice si allontanano di tanto dal minimo recente */
  pinchRelease: number;
  /** il pugno si considera aperto anche se le dita si riaprono di tanto rispetto al minimo recente */
  fistRelease: number;
}

export const DEFAULT_POSE_PARAMS: PoseParams = {
  extended: 1.2,
  folded: 1.05,
  pinchClose: 0.32,
  pinchOpen: 0.45,
  pushIn: 1.16,
  pushOut: 1.06,
  thrustRate: 0.8,
  pullRate: 0.9,
  riseSpeed: 1.6,
  sweepSpeed: 2.6,
  pinchRelease: 0.28,
  fistRelease: 0.3,
};

export interface PoseDefinition {
  id: string;
  /** `wasActive` permette soglie diverse in entrata e in uscita */
  test(f: HandFeatures, p: PoseParams, wasActive: boolean): boolean;
  enterMs: number;
  exitMs: number;
  /** più alto vince quando due pose esclusive sono candidate insieme */
  priority?: number;
  exclusiveGroup?: string;
  /**
   * Mentre questa posa è attiva la "profondità di riposo" della mano resta ferma.
   * Serve alle pose di spinta: senza, tenendo la mano avanti la base la raggiungerebbe e la posa cadrebbe.
   */
  holdsDepthBase?: boolean;
}

export function definePose(def: PoseDefinition): PoseDefinition {
  return def;
}

interface PoseState {
  active: boolean;
  /** da quando la condizione candidata è diversa dallo stato attivo */
  pendingSince: number | null;
  /** da quando è nello stato attuale */
  since: number;
}

/**
 * Per quanto (ms) le pose restano come erano quando il tracker perde la mano. Con mosso, sfondo disordinato
 * o poca luce MediaPipe salta spesso qualche frame proprio mentre la mano si apre di scatto: senza questa
 * memoria il pugno "cadrebbe" da solo e, alla ricomparsa, un pugno ancora chiuso verrebbe letto come rilascio.
 * Le sequenze decidono da sole cosa fare quando la mano manca (con `lostMs`).
 */
export const POSE_LOST_GRACE_MS = 900;

export class PoseTracker {
  private states = new Map<string, PoseState>();
  readonly active: Record<string, boolean> = {};
  /** vedi POSE_LOST_GRACE_MS (0 = le pose cadono appena la mano sparisce) */
  lostGraceMs = POSE_LOST_GRACE_MS;
  private lastSeen = Number.NEGATIVE_INFINITY;
  /** mano persa da poco: pose congelate dentro, spente fuori */
  private hidden = false;

  constructor(private defs: () => PoseDefinition[], public params: PoseParams = { ...DEFAULT_POSE_PARAMS }) {}

  // mappe riusate tra i frame: niente allocazioni nel ciclo per-frame
  private candidate = new Map<string, boolean>();
  private best = new Map<string, PoseDefinition>();

  update(f: HandFeatures | null, now: number): void {
    const defs = this.defs();
    if (f) {
      this.lastSeen = now;
    } else if (now - this.lastSeen <= this.lostGraceMs) {
      // Mano persa da poco: lo stato interno resta congelato (nessun cambio a metà, niente attese in corso),
      // ma verso l'esterno nessuna posa è attiva: chi legge non deve reagire a una mano che non c'è.
      // Alla ricomparsa l'isteresi riparte dallo stato congelato: un pugno ancora chiuso resta pugno.
      this.hidden = true;
      for (const d of defs) {
        const st = this.state(d.id, now);
        st.pendingSince = null;
        this.active[d.id] = false;
      }
      return;
    } else {
      // persa da troppo: tutto spento subito (l'attesa di uscita è già passata mentre era congelata)
      this.hidden = false;
      for (const d of defs) {
        const st = this.state(d.id, now);
        if (st.active) st.since = now;
        st.active = false;
        st.pendingSince = null;
        this.active[d.id] = false;
      }
      return;
    }
    this.hidden = false;
    // 1) candidati grezzi
    const candidate = this.candidate;
    const best = this.best;
    candidate.clear();
    best.clear();
    for (const d of defs) {
      const st = this.state(d.id, now);
      candidate.set(d.id, f ? d.test(f, this.params, st.active) : false);
    }
    // 2) esclusività: nello stesso gruppo resta solo il candidato con priorità più alta
    for (const d of defs) {
      if (!d.exclusiveGroup || !candidate.get(d.id)) continue;
      const cur = best.get(d.exclusiveGroup);
      if (!cur || (d.priority ?? 0) > (cur.priority ?? 0)) best.set(d.exclusiveGroup, d);
    }
    for (const d of defs) {
      if (d.exclusiveGroup && candidate.get(d.id) && best.get(d.exclusiveGroup) !== d) candidate.set(d.id, false);
    }
    // 3) isteresi temporale
    for (const d of defs) {
      const st = this.state(d.id, now);
      const want = candidate.get(d.id) ?? false;
      if (want === st.active) {
        st.pendingSince = null;
      } else {
        st.pendingSince ??= now;
        const need = want ? d.enterMs : d.exitMs;
        if (now - st.pendingSince >= need) {
          st.active = want;
          st.since = now;
          st.pendingSince = null;
        }
      }
      this.active[d.id] = st.active;
    }
  }

  heldMs(id: string, now: number): number {
    if (this.hidden) return 0;
    const st = this.states.get(id);
    return st?.active ? now - st.since : 0;
  }

  reset(now: number): void {
    this.lastSeen = Number.NEGATIVE_INFINITY;
    this.hidden = false;
    for (const st of this.states.values()) {
      st.active = false;
      st.pendingSince = null;
      st.since = now;
    }
    for (const k of Object.keys(this.active)) this.active[k] = false;
  }

  private state(id: string, now: number): PoseState {
    let st = this.states.get(id);
    if (!st) {
      st = { active: false, pendingSince: null, since: now };
      this.states.set(id, st);
    }
    return st;
  }
}

// ───────────────────────────── sequenze ─────────────────────────────

export interface SequenceContext {
  now: number;
  /** mano visibile in questo frame */
  present: boolean;
  /** ms da cui la mano non è visibile (0 se visibile) */
  lostMs: number;
  pose(id: string): boolean;
  heldMs(id: string): number;
  features: HandFeatures | null;
  /** stato corrente di un'altra sequenza (per coordinarle) */
  stateOf(sequenceId: string): string;
  /** ms trascorsi nello stato corrente di QUESTA sequenza */
  inStateMs: number;
  /** soglie condivise (regolabili dal pannello debug) */
  params: PoseParams;
}

export interface SequenceState {
  /** evento emesso entrando nello stato */
  enter?: string;
  /** evento emesso a ogni frame in questo stato */
  frame?: string;
  on: Array<{ to: string; when: (c: SequenceContext) => boolean }>;
}

export interface SequenceDefinition {
  id: string;
  initial: string;
  states: Record<string, SequenceState>;
}

export function defineSequence(def: SequenceDefinition): SequenceDefinition {
  for (const [name, st] of Object.entries(def.states)) {
    for (const t of st.on) {
      if (!def.states[t.to]) throw new Error(`Sequenza "${def.id}": lo stato "${name}" va verso "${t.to}" che non esiste`);
    }
  }
  if (!def.states[def.initial]) throw new Error(`Sequenza "${def.id}": stato iniziale "${def.initial}" mancante`);
  return def;
}

export class SequenceRunner {
  state: string;
  private enteredAt: number;

  constructor(readonly def: SequenceDefinition, now: number) {
    this.state = def.initial;
    this.enteredAt = now;
  }

  /**
   * Avanza al massimo di una transizione per frame; gli eventi emessi finiscono in `out`.
   * Il contesto viene riusato (si scrive solo `inStateMs`): nessuna allocazione per frame.
   */
  update(base: Omit<SequenceContext, 'inStateMs'> & { inStateMs?: number }, out: string[]): void {
    const st = this.def.states[this.state]!;
    const ctx = base as SequenceContext;
    ctx.inStateMs = base.now - this.enteredAt;
    for (const t of st.on) {
      if (t.when(ctx)) {
        this.state = t.to;
        this.enteredAt = base.now;
        const next = this.def.states[t.to]!;
        if (next.enter) out.push(next.enter);
        return;
      }
    }
    if (st.frame) out.push(st.frame);
  }

  reset(now: number): void {
    this.state = this.def.initial;
    this.enteredAt = now;
  }
}
