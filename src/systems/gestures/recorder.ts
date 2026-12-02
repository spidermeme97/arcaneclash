// Registratore di sessioni (solo coordinate, mai immagini): per i test dei gesti e il replay.
import type { HandInput } from './handInput';
import type { RecordedSession } from '../../adapters/handtracking/replay';

export class HandRecorder {
  private frames: RecordedSession['frames'] = [];
  private off: (() => void) | null = null;
  private t0 = 0;

  get recording(): boolean {
    return this.off !== null;
  }

  start(hands: HandInput): void {
    this.stop();
    this.frames = [];
    this.t0 = performance.now();
    // registra entrambe le mani, così il replay riproduce anche il gioco a due mani
    this.off = hands.onRawFrame((frame) => {
      const t = Math.round(performance.now() - this.t0);
      this.frames.push({
        t,
        hands: frame.hands.map((obs) => ({ h: obs.handedness, s: +obs.score.toFixed(3), img: Array.from(obs.image, round4), w: Array.from(obs.world, round5) })),
      });
    });
  }

  stop(): RecordedSession | null {
    if (!this.off) return null;
    this.off();
    this.off = null;
    return { version: 1, createdAt: new Date().toISOString(), frames: this.frames };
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
