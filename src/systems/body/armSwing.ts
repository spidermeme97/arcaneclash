// Corsa muovendo le braccia come quando si corre: polsi (o gomiti) che salgono e scendono a turno.
// Si conta il ritmo: ogni inversione di un braccio con abbastanza ampiezza è una "bracciata". Si corre se
// nell'ultimo istante ci sono bracciate di entrambe le braccia e le braccia vanno in senso opposto
// (un lancio, una Spazzata o un'Alzata muovono una mano sola, o tutte e due insieme: non fanno correre).
// Con un braccio solo visibile (l'altro fuori inquadratura) servono più bracciate di fila.
import { ARM, type BodyFrame } from '../../adapters/bodytracking/source';

export interface ArmSwingParams {
  /** visibilità minima di un punto del Pose Landmarker */
  minVisibility: number;
  /** ampiezza minima di una bracciata, in larghezze di spalle */
  minAmplitude: number;
  /** finestra (ms) in cui contare le bracciate */
  windowMs: number;
  /** bracciate per braccio nella finestra (con entrambe le braccia visibili) */
  strokesPerArm: number;
  /** bracciate nella finestra con un braccio solo visibile */
  strokesOneArm: number;
  /** correlazione massima tra le braccia (devono andare in senso opposto) */
  maxCorrelation: number;
  /** quanto (ms) si continua a correre dopo l'ultima bracciata */
  holdMs: number;
}

export const DEFAULT_ARM_SWING: ArmSwingParams = {
  minVisibility: 0.3,
  minAmplitude: 0.22,
  windowMs: 1000,
  strokesPerArm: 2,
  strokesOneArm: 3,
  maxCorrelation: -0.15,
  holdMs: 450,
};

const STROKES = 8;

class Arm {
  /** altezza del polso rispetto alla spalla, in larghezze di spalle (giù = positivo) */
  y = 0;
  ok = false;
  vel = 0;
  private dir = 0;
  private extreme = 0;
  readonly strokes = new Float64Array(STROKES);
  private head = 0;
  private lastT = -1;

  reset(): void {
    this.ok = false;
    this.vel = 0;
    this.dir = 0;
    this.lastT = -1;
    this.strokes.fill(-Infinity);
  }

  /** nuova altezza al tempo t; ritorna true se è appena finita una bracciata */
  push(y: number, t: number, minAmp: number): boolean {
    if (this.lastT < 0 || !this.ok || t - this.lastT > 300) {
      this.y = y;
      this.extreme = y;
      this.dir = 0;
      this.vel = 0;
      this.lastT = t;
      this.ok = true;
      return false;
    }
    const dt = Math.max(0.001, (t - this.lastT) / 1000);
    this.lastT = t;
    const v = (y - this.y) / dt;
    this.vel += (v - this.vel) * Math.min(1, dt / 0.06);
    this.y = y;
    const d = y > this.extreme ? 1 : y < this.extreme ? -1 : 0;
    if (this.dir === 0) {
      if (Math.abs(y - this.extreme) >= minAmp * 0.5) {
        this.dir = d;
        this.extreme = y;
      }
      return false;
    }
    if (d === this.dir) {
      this.extreme = y; // continua nella stessa direzione: l'estremo si sposta
      return false;
    }
    // inversione: conta se il braccio è tornato indietro abbastanza dall'estremo
    if (Math.abs(y - this.extreme) >= minAmp) {
      this.strokes[this.head] = t;
      this.head = (this.head + 1) % STROKES;
      this.dir = -this.dir;
      this.extreme = y;
      return true;
    }
    return false;
  }

  count(since: number): number {
    let n = 0;
    for (let i = 0; i < STROKES; i++) if (this.strokes[i]! >= since) n++;
    return n;
  }

  last(): number {
    let m = -Infinity;
    for (let i = 0; i < STROKES; i++) if (this.strokes[i]! > m) m = this.strokes[i]!;
    return m;
  }
}

export class ArmSwing {
  readonly params: ArmSwingParams;
  running = false;
  /** bracciate al secondo (ritmo), per l'HUD */
  cadence = 0;
  private readonly l = new Arm();
  private readonly r = new Arm();
  /** correlazione tra le velocità delle braccia (−1 = opposte, +1 = insieme) */
  correlation = 0;
  private sLL = 0;
  private sRR = 0;
  private sLR = 0;
  private lastSeen = -Infinity;
  private lastT = -1;

  constructor(params: Partial<ArmSwingParams> = {}) {
    this.params = { ...DEFAULT_ARM_SWING, ...params };
    this.reset();
  }

  reset(): void {
    this.l.reset();
    this.r.reset();
    this.running = false;
    this.cadence = 0;
    this.correlation = 0;
    this.sLL = this.sRR = this.sLR = 0;
    this.lastT = -1;
  }

  /** Nuovo frame del corpo (solo quelli 'pose' contano). */
  ingest(f: BodyFrame): void {
    if (f.kind !== 'pose') return;
    const t = f.t;
    const a = f.arms;
    const p = this.params;
    let lOk = false;
    let rOk = false;
    if (a) {
      const vis = (i: number) => a[i * 3 + 2]! >= p.minVisibility;
      if (vis(ARM.lShoulder) && vis(ARM.rShoulder)) {
        const sw = Math.hypot(a[ARM.lShoulder * 3]! - a[ARM.rShoulder * 3]!, a[ARM.lShoulder * 3 + 1]! - a[ARM.rShoulder * 3 + 1]!);
        if (sw > 0.03) {
          lOk = this.side(this.l, a, ARM.lShoulder, ARM.lWrist, ARM.lElbow, sw, t, vis);
          rOk = this.side(this.r, a, ARM.rShoulder, ARM.rWrist, ARM.rElbow, sw, t, vis);
        }
      }
    }
    if (!lOk) this.l.ok = false;
    if (!rOk) this.r.ok = false;
    if (lOk || rOk) this.lastSeen = t;
    // correlazione delle velocità (media esponenziale ~0,4 s)
    if (lOk && rOk) {
      const dt = this.lastT < 0 ? 0 : Math.min(0.2, (t - this.lastT) / 1000);
      const k = Math.min(1, dt / 0.4);
      this.sLL += (this.l.vel * this.l.vel - this.sLL) * k;
      this.sRR += (this.r.vel * this.r.vel - this.sRR) * k;
      this.sLR += (this.l.vel * this.r.vel - this.sLR) * k;
      const den = Math.sqrt(this.sLL * this.sRR);
      this.correlation = den > 1e-6 ? this.sLR / den : 0;
    }
    this.lastT = t;
    this.decide(t, lOk, rOk);
  }

  private side(arm: Arm, a: Float32Array, sh: number, wr: number, el: number, sw: number, t: number, vis: (i: number) => boolean): boolean {
    // il polso se si vede, altrimenti il gomito (che fa metà del movimento: ampiezza raddoppiata)
    const useWrist = vis(wr);
    const pt = useWrist ? wr : vis(el) ? el : -1;
    if (pt < 0) return false;
    const y = ((a[pt * 3 + 1]! - a[sh * 3 + 1]!) / sw) * (useWrist ? 1 : 2);
    arm.push(y, t, this.params.minAmplitude);
    return true;
  }

  private decide(t: number, lOk: boolean, rOk: boolean): void {
    const p = this.params;
    const since = t - p.windowMs;
    const nl = this.l.count(since);
    const nr = this.r.count(since);
    this.cadence = ((nl + nr) * 1000) / p.windowMs;
    let swinging: boolean;
    if (lOk && rOk) swinging = nl >= p.strokesPerArm && nr >= p.strokesPerArm && this.correlation <= p.maxCorrelation;
    else swinging = nl + nr >= p.strokesOneArm;
    if (swinging) this.running = true;
    else if (this.running) {
      const last = Math.max(this.l.last(), this.r.last());
      if (t - last > p.holdMs) this.running = false;
    }
  }

  /** Ferma la corsa se il corpo non arriva più (now in ms, stesso orologio dei frame). */
  update(now: number): boolean {
    if (this.running && now - this.lastSeen > this.params.holdMs) this.running = false;
    return this.running;
  }
}
