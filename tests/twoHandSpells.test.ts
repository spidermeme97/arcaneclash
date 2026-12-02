// Magie a due mani: Arco (due pizzichi insieme) e Battito (mani aperte che si avvicinano veloci).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { emptyFrame, type InputEvent, type InputFrame } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema, spellSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import locomotion from '../content/gestures/locomotion';
import arc from '../content/spells/arc';
import shockwave from '../content/spells/shockwave';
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

type P = keyof typeof POSES;
/** mano destra del giocatore: a sinistra nell'immagine non specchiata */
function right(pose: P, cx = 0.32, scale = 1.7): HandObservation {
  const { image, world } = synthHand(POSES[pose]!, { cx, scale });
  return { handedness: 'Right', score: 0.97, image, world };
}
function left(pose: P, cx = 0.68, scale = 1.7): HandObservation {
  const { image, world } = synthHand(POSES[pose]!, { cx, scale });
  for (let i = 0; i < 21; i++) {
    world[i * 3] = -world[i * 3]!;
    image[i * 3] = 2 * cx - image[i * 3]!;
  }
  return { handedness: 'Left', score: 0.97, image, world };
}

async function rig() {
  const seqs = [...locomotion, ...motions, ...sequences];
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => seqs);
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  return {
    hands,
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

const gestures = (ev: InputEvent[]) =>
  ev.filter((e) => e.type === 'gesture').map((e) => (e.type === 'gesture' ? `${e.id}${e.phase ? ':' + e.phase : ''}` : ''));
const casts = (ev: InputEvent[]) => ev.filter((e) => e.type === 'cast').map((e) => (e.type === 'cast' ? `${e.hand}:${e.phase}` : ''));
const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Arco (due pizzichi insieme)', () => {
  it('pizzicare con tutte e due le mani insieme apre l\'Arco; si scocca aprendo la mano principale', async () => {
    const r = await rig();
    r.play(600, () => [right('open'), left('open')]);
    const draw = r.play(600, () => [right('pinch'), left('pinch')]);
    expect(gestures(draw.events)).toEqual(['bow:begin']);
    const loose = r.play(300, () => [right('open'), left('open')]);
    expect(casts(loose.events)).toContain('main:release');
  });

  it('due pizzichi lontani nel tempo non sono un Arco (sono due lanci separati)', async () => {
    const r = await rig();
    r.play(600, () => [right('open'), left('open')]);
    r.play(900, () => [right('pinch'), left('open')]);
    const ev = r.play(500, () => [right('pinch'), left('pinch')]);
    expect(gestures(ev.events)).toEqual([]);
    expect(casts(ev.events)).toEqual(['off:begin']);
  });
});

describe('Battito (mani aperte che si avvicinano veloci)', () => {
  it('avvicinare di scatto le mani aperte = Battito', async () => {
    const r = await rig();
    r.play(600, () => [right('open', 0.2), left('open', 0.8)]);
    const ev = r.play(400, (e) => [right('open', lerp(0.2, 0.42, e / 180)), left('open', lerp(0.8, 0.58, e / 180))]);
    expect(gestures(ev.events)).toEqual(['clap']);
  });

  it('avvicinarle piano, o tenerle ferme vicine (scudo largo), non è un Battito', async () => {
    const r = await rig();
    r.play(600, () => [right('open', 0.2), left('open', 0.8)]);
    const slow = r.play(2500, (e) => [right('open', lerp(0.2, 0.42, e / 2500)), left('open', lerp(0.8, 0.58, e / 2500))]);
    expect(gestures(slow.events)).toEqual([]);
    const still = r.play(1500, () => [right('open', 0.42, 2.15), left('open', 0.58, 2.15)]);
    expect(gestures(still.events)).toEqual([]);
  });
});

describe('contenuti delle magie a due mani', () => {
  it('Arco e Battito si lanciano solo col loro gesto', () => {
    const a = spellSchema.parse(arc);
    const b = spellSchema.parse(shockwave);
    expect(a.gesture?.id).toBe('bow');
    expect(b.gesture?.id).toBe('clap');
    expect(a.gestureOnly && b.gestureOnly).toBe(true);
    expect(a.cast.mode).toBe('charge');
  });
});
