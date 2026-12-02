// Movimento: tre dita = corri; mentre corri, scatto di lato o scivolata. Tasto C = scatto con mouse e tastiera.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { emptyFrame, type InputEvent, type InputFrame } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema, kbmBindingsSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import kbm from '../content/bindings/kbm.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import locomotion from '../content/gestures/locomotion';
import { POSES, synthHand } from './helpers/synthHand';

class FakeSource implements HandSource {
  readonly kind = 'replay' as const;
  readonly video = null;
  readonly stats = { hz: 30, inferenceMs: 0, delegate: 'replay' as const };
  next: HandFrame | null = null;
  async start(): Promise<void> {}
  stop(): void {}
  poll(): HandFrame | null {
    const f = this.next;
    this.next = null;
    return f;
  }
}

const hand = (pose: keyof typeof POSES, cx = 0.4, cy = 0.55): HandObservation => {
  const { image, world } = synthHand(POSES[pose]!, { cx, cy });
  return { handedness: 'Right', score: 0.97, image, world };
};

async function rig() {
  // ordine come nel gioco (alfabetico per file): locomotion, motions, poses, sequences
  const seqs = [...locomotion, ...motions, ...sequences];
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => seqs);
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  return {
    play(ms: number, make: (e: number) => HandObservation[]) {
      const events: InputEvent[] = [];
      const frames: InputFrame[] = [];
      for (let e = 0; e < ms; e += 33) {
        vi.advanceTimersByTime(33);
        t += 33;
        src.next = { t, hands: make(e) };
        const f = emptyFrame();
        hands.poll(f, 0.033);
        events.push(...f.events);
        frames.push(f);
      }
      return { events, frames };
    },
  };
}

const dashes = (ev: InputEvent[]) => ev.filter((e) => e.type === 'dash').map((e) => (e.type === 'dash' ? `${e.dir.x},${e.dir.z}` : ''));
const casts = (ev: InputEvent[]) => ev.filter((e) => e.type === 'cast' || e.type === 'gesture');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('corsa con le mani', () => {
  it('tre dita alzate = corri in avanti; abbassale = ti fermi', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const run = r.play(600, () => [hand('three')]);
    expect(run.frames.at(-1)!.move.z).toBe(1);
    expect(run.frames.at(-1)!.sprint).toBe(true);
    expect(casts(run.events)).toEqual([]);
    const stop = r.play(500, () => [hand('open')]);
    expect(stop.frames.at(-1)!.move.z).toBe(0);
  });

  it('il segno V (ruota) non fa correre', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const v = r.play(600, () => [hand('victory')]);
    expect(v.frames.some((f) => f.move.z > 0)).toBe(false);
  });

  it('mentre corri: scatto secco a destra = scatto laterale, in giù = scivolata', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(500, () => [hand('three')]);
    // immagine non specchiata: verso destra per il giocatore = x dell'immagine che cala
    const right = r.play(700, (e) => [hand('three', 0.7 - 0.3 * Math.min(1, e / 200))]);
    expect(dashes(right.events)).toEqual(['1,0']);
    r.play(400, () => [hand('three', 0.4)]);
    const down = r.play(700, (e) => [hand('three', 0.4, 0.45 + 0.25 * Math.min(1, e / 200))]);
    expect(dashes(down.events)).toEqual(['0,1']);
  });

  it('muovere veloce la mano aperta (mira) non fa scattare', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const ev = r.play(700, (e) => [hand('open', 0.4 + 0.3 * Math.min(1, e / 200))]);
    expect(dashes(ev.events)).toEqual([]);
  });
});

describe('scatto con la tastiera', () => {
  it('il tasto C è nelle associazioni (e non Ctrl: Ctrl+W chiude la scheda)', () => {
    const b = kbmBindingsSchema.parse(kbm);
    expect(b.dash).toContain('KeyC');
    expect(b.dash.some((k) => k.startsWith('Control'))).toBe(false);
  });
});
