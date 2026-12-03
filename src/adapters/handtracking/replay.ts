// Sorgente mani da sessione registrata: si gioca e si fa debug senza webcam, e si testano i gesti.
import type { HandFrame, HandSource, HandSourceStats, Handedness } from './source';

export interface RecordedSession {
  version: 1;
  createdAt: string;
  /** etichette opzionali per i test: [inizioMs, fineMs, nomeGesto] */
  labels?: Array<[number, number, string]>;
  frames: Array<{ t: number; hands: Array<{ h: Handedness; s: number; img: number[]; w: number[] }> }>;
  /** condizioni della registrazione (webcam, luce, calibrazione): servono a capire perché la mano si perde */
  meta?: {
    camera: string;
    width: number;
    height: number;
    cameraHz: number;
    trackingHz: number;
    inferenceMs: number;
    delegate: string;
    light: number;
    gain: number;
    exposure?: string;
    dominant: Handedness;
    labelsFlipped: boolean;
    calibration: { handSize: number; boxMin: [number, number]; boxMax: [number, number]; pinchClose: number };
    /** perdite delle mani durante la registrazione (vedi systems/gestures/lossStats) */
    losses?: { losses: number; short: number; longestMs: number; byCause: Record<string, number>; perMinute: number };
  };
  /**
   * Testa e braccia, se erano attive (prova): h = [yaw, pitch, roll] in radianti,
   * a = braccia (spalle, gomiti, polsi: x, y, visibilità; vedi adapters/bodytracking/source)
   */
  body?: Array<{ t: number; h?: [number, number, number] | null; a?: number[] | null }>;
}

export function sessionToFrames(s: RecordedSession): HandFrame[] {
  return s.frames.map((f) => ({
    t: f.t,
    hands: f.hands.map((h) => ({
      handedness: h.h,
      score: h.s,
      image: Float32Array.from(h.img),
      world: Float32Array.from(h.w),
    })),
  }));
}

export class ReplayHandSource implements HandSource {
  readonly kind = 'replay' as const;
  readonly video = null;
  readonly stats: HandSourceStats = { hz: 0, inferenceMs: 0, delegate: 'replay' };
  private frames: HandFrame[];
  private startAt = 0;
  private idx = -1;
  private running = false;

  constructor(session: RecordedSession, private loop = true) {
    this.frames = sessionToFrames(session);
    const dur = (this.frames.at(-1)?.t ?? 0) - (this.frames[0]?.t ?? 0);
    this.stats.hz = dur > 0 ? (this.frames.length * 1000) / dur : 0;
  }

  async start(): Promise<void> {
    this.running = true;
    this.startAt = performance.now();
    this.idx = -1;
  }

  stop(): void {
    this.running = false;
  }

  poll(): HandFrame | null {
    if (!this.running || this.frames.length === 0) return null;
    const t0 = this.frames[0]!.t;
    const last = this.frames.at(-1)!.t;
    let elapsed = performance.now() - this.startAt;
    if (elapsed > last - t0) {
      if (!this.loop) return null;
      this.startAt = performance.now();
      this.idx = -1;
      elapsed = 0;
    }
    let i = this.idx;
    while (i + 1 < this.frames.length && this.frames[i + 1]!.t - t0 <= elapsed) i++;
    if (i === this.idx || i < 0) return null;
    this.idx = i;
    const f = this.frames[i]!;
    return { t: performance.now(), hands: f.hands };
  }
}
