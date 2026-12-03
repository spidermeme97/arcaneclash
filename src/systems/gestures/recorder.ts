// Registratore di sessioni (solo coordinate, mai immagini): per i test dei gesti e il replay.
import type { HandInput } from './handInput';
import type { RecordedSession } from '../../adapters/handtracking/replay';
import type { BodyInput } from '../body/bodyInput';

export class HandRecorder {
  private frames: RecordedSession['frames'] = [];
  private body: NonNullable<RecordedSession['body']> = [];
  private off: (() => void) | null = null;
  private offBody: (() => void) | null = null;
  private t0 = 0;

  get recording(): boolean {
    return this.off !== null;
  }

  start(hands: HandInput, body?: BodyInput | null): void {
    this.stop();
    this.frames = [];
    this.body = [];
    this.t0 = performance.now();
    // registra entrambe le mani, così il replay riproduce anche il gioco a due mani
    this.off = hands.onRawFrame((frame) => {
      const t = Math.round(performance.now() - this.t0);
      this.frames.push({
        t,
        hands: frame.hands.map((obs) => ({ h: obs.handedness, s: +obs.score.toFixed(3), img: Array.from(obs.image, round4), w: Array.from(obs.world, round5) })),
      });
    });
    // testa e braccia (se attive): così i test della corsa e della visuale usano movimenti veri
    if (body?.source) {
      this.offBody = body.onRawFrame((f) => {
        const t = Math.round(performance.now() - this.t0);
        if (f.kind === 'face') this.body.push({ t, h: f.head ? [round4(f.head.yaw), round4(f.head.pitch), round4(f.head.roll)] : null });
        else this.body.push({ t, a: f.arms ? Array.from(f.arms, round4) : null });
      });
    }
  }

  stop(): RecordedSession | null {
    if (!this.off) return null;
    this.off();
    this.off = null;
    this.offBody?.();
    this.offBody = null;
    const s: RecordedSession = { version: 1, createdAt: new Date().toISOString(), frames: this.frames };
    if (this.body.length) s.body = this.body;
    return s;
  }

  static download(session: RecordedSession): void {
    const blob = new Blob([JSON.stringify(session)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mani-${session.createdAt.replace(/[:.]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
const round5 = (v: number) => Math.round(v * 1e5) / 1e5;
