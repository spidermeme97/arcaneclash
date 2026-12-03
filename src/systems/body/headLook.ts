// Visuale con la testa, come una levetta: la testa dritta (posizione "neutra") non muove nulla; girandola
// oltre la zona morta la visuale ruota, tanto più veloce quanto più la giri. Così gli occhi restano sullo
// schermo: basta un piccolo cenno, non serve girare la testa quanto la visuale.
//
// Comodità:
// - neutro misurato all'avvio (~0,6 s guardando lo schermo) e su richiesta ("Centra la testa");
// - zona morta e curva morbida: i piccoli movimenti naturali non fanno girare nulla;
// - il neutro segue piano la postura (ci si appoggia, ci si sposta) quando la testa è nella zona morta;
// - viso perso: la visuale si ferma subito.
import type { HeadPose } from '../../adapters/bodytracking/source';

export interface HeadLookParams {
  /** gradi attorno al neutro che non muovono la visuale */
  deadZoneDeg: number;
  /** gradi oltre il neutro a cui si arriva alla velocità massima */
  fullDeg: number;
  /** velocità massima di rotazione orizzontale (rad/s) */
  maxYawSpeed: number;
  /** velocità massima di rotazione verticale (rad/s) */
  maxPitchSpeed: number;
  /** la su/giù è più scomoda: zona morta moltiplicata per questo */
  pitchDeadScale: number;
  /** costante di tempo (s) con cui il neutro segue la postura dentro la zona morta (0 = mai) */
  driftTau: number;
  /** smorzamento degli angoli (s) */
  smoothTau: number;
  /** quanto dura la misura del neutro (ms) */
  centerMs: number;
}

export const DEFAULT_HEAD_LOOK: HeadLookParams = {
  deadZoneDeg: 7,
  fullDeg: 24,
  maxYawSpeed: 2.4,
  maxPitchSpeed: 1.2,
  pitchDeadScale: 1.3,
  driftTau: 12,
  smoothTau: 0.08,
  centerMs: 600,
};

/** dopo quanto (ms) senza viso la visuale si ferma */
const LOST_MS = 250;
const DEG = Math.PI / 180;

export class HeadLook {
  readonly params: HeadLookParams;
  /** moltiplicatore della velocità scelto dal giocatore */
  speed = 1;
  /** quanto contano gli occhi (0 = solo la testa, 1 = testa + sguardo) */
  eyes = 1;
  /** gli occhi in su/giù sono meno affidabili (palpebre): contano meno */
  eyesPitch = 0.5;
  /** ultimo sguardo degli occhi (per l'HUD) */
  readonly gaze = { yaw: 0, pitch: 0 };
  /** neutro: angoli della testa "dritta" */
  readonly neutral = { yaw: 0, pitch: 0 };
  /** ultima direzione vista (testa + occhi, smussata), per l'HUD e i test */
  readonly head = { yaw: 0, pitch: 0, roll: 0 };
  /** velocità di rotazione in uscita (rad/s): yaw > 0 = gira a sinistra, pitch > 0 = guarda in su */
  readonly rate = { yaw: 0, pitch: 0 };
  private centered = false;
  private centerFrom = -1;
  private sumYaw = 0;
  private sumPitch = 0;
  private sumN = 0;
  private lastSeen = -Infinity;
  private lastT = -1;
  private readonly mixed = { yaw: 0, pitch: 0, roll: 0 };

  constructor(params: Partial<HeadLookParams> = {}) {
    this.params = { ...DEFAULT_HEAD_LOOK, ...params };
  }

  /** true quando il neutro è stato misurato e la testa guida la visuale */
  get ready(): boolean {
    return this.centered;
  }

  /** Rimisura il neutro dalle prossime immagini (il giocatore guarda dritto lo schermo). */
  recenter(): void {
    this.centered = false;
    this.centerFrom = -1;
    this.sumN = 0;
    this.sumYaw = 0;
    this.sumPitch = 0;
  }

  reset(): void {
    this.recenter();
    this.lastSeen = -Infinity;
    this.lastT = -1;
    this.rate.yaw = 0;
    this.rate.pitch = 0;
  }

  /** Nuova misura della testa (t in ms), o null se il viso non c'è. */
  ingest(head: HeadPose | null, t: number): void {
    if (!head) {
      if (!this.centered) this.recenter();
      return;
    }
    this.gaze.yaw = head.gazeYaw ?? 0;
    this.gaze.pitch = head.gazePitch ?? 0;
    const pose = this.mixed;
    pose.yaw = head.yaw + this.eyes * this.gaze.yaw;
    pose.pitch = head.pitch + this.eyes * this.eyesPitch * this.gaze.pitch;
    pose.roll = head.roll;
    const dt = this.lastT < 0 || t - this.lastSeen > LOST_MS ? 0 : Math.min(0.2, (t - this.lastT) / 1000);
    this.lastT = t;
    const h = this.head;
    if (dt === 0) {
      h.yaw = pose.yaw;
      h.pitch = pose.pitch;
      h.roll = pose.roll;
    } else {
      const k = 1 - Math.exp(-dt / this.params.smoothTau);
      h.yaw += (pose.yaw - h.yaw) * k;
      h.pitch += (pose.pitch - h.pitch) * k;
      h.roll += (pose.roll - h.roll) * k;
    }
    this.lastSeen = t;
    if (!this.centered) {
      if (this.centerFrom < 0) this.centerFrom = t;
      this.sumYaw += pose.yaw;
      this.sumPitch += pose.pitch;
      this.sumN++;
      if (t - this.centerFrom >= this.params.centerMs && this.sumN >= 3) {
        this.neutral.yaw = this.sumYaw / this.sumN;
        this.neutral.pitch = this.sumPitch / this.sumN;
        this.centered = true;
      }
      return;
    }
    const p = this.params;
    const dz = p.deadZoneDeg * DEG;
    const dy = h.yaw - this.neutral.yaw;
    const dp = h.pitch - this.neutral.pitch;
    // dentro la zona morta il neutro segue piano la postura
    if (p.driftTau > 0 && dt > 0) {
      const k = dt / p.driftTau;
      if (Math.abs(dy) < dz) this.neutral.yaw += dy * k;
      if (Math.abs(dp) < dz * p.pitchDeadScale) this.neutral.pitch += dp * k;
    }
  }

  /** Velocità di rotazione per questo istante (now in ms, stesso orologio di ingest). */
  update(now: number): typeof this.rate {
    const r = this.rate;
    if (!this.centered || now - this.lastSeen > LOST_MS) {
      r.yaw = 0;
      r.pitch = 0;
      return r;
    }
    const p = this.params;
    r.yaw = this.speed * p.maxYawSpeed * curve(this.head.yaw - this.neutral.yaw, p.deadZoneDeg * DEG, p.fullDeg * DEG);
    r.pitch = this.speed * p.maxPitchSpeed * curve(this.head.pitch - this.neutral.pitch, p.deadZoneDeg * p.pitchDeadScale * DEG, p.fullDeg * DEG);
    return r;
  }
}

/** −1..1: zero nella zona morta, poi sale morbida (quadratica) fino a 1 a `full`. */
export function curve(d: number, dead: number, full: number): number {
  const a = Math.abs(d);
  if (a <= dead) return 0;
  const e = Math.min(1, (a - dead) / Math.max(1e-6, full - dead));
  return Math.sign(d) * e * e;
}
