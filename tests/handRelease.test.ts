// Rilascio affidabile del lancio con la mano: i casi "frustranti" in cui prima la magia non partiva.
//  · mano vista male: si riapre ma resta sotto la soglia assoluta del dito disteso;
//  · aprire di scatto la mano la sfoca e il tracker la perde per qualche frame;
//  · calibrazione storta del pizzico (soglie troppo alte);
// e i casi che NON devono lanciare (tremolio del pugno, mano persa a lungo).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { DEFAULT_CALIBRATION } from '../src/systems/gestures/features';
import { emptyFrame, type InputEvent } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import { POSES, synthHand, type SynthPose } from './helpers/synthHand';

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

type Shape = keyof typeof POSES | SynthPose | 'none';

function obs(shape: SynthPose): HandObservation {
  const { image, world } = synthHand(shape, { cx: 0.32, scale: 1.7 });
  return { handedness: 'Right', score: 0.97, image, world };
}

/** pugno con un po' di tremolio delle dita (tracker rumoroso) */
const shakyFist = (k: number): SynthPose => {
  const n = 0.06 * Math.sin(k * 2.3);
  return { curl: [1, 1 - Math.abs(n), 1 + n * 0, 1 - Math.abs(n) * 0.5, 1] };
};

async function rig(calibration = DEFAULT_CALIBRATION) {
  const events = new EventBus<GameEvents>();
  const engaged: string[] = [];
  events.on('hand.engaged', () => engaged.push('engaged'));
  events.on('hand.disengaged', () => engaged.push('disengaged'));
  const hands = new HandInput(events, handBindingsSchema.parse(bindings), () => poses, () => [...motions, ...sequences]);
  hands.calibration = calibration;
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  let k = 0;
  const out: InputEvent[] = [];
  return {
    hands,
    engaged,
    /** suona una scaletta di forme (ms ciascuna) e ritorna le fasi di lancio */
    play(script: Array<[Shape | ((k: number) => SynthPose), number]>): string[] {
      for (const [shape, ms] of script) {
        for (let e = 0; e < ms; e += 33) {
          vi.advanceTimersByTime(33);
          t += 33;
          k++;
          const s = typeof shape === 'function' ? shape(k) : shape;
          const hs = s === 'none' ? [] : [obs(typeof s === 'string' ? POSES[s]! : s)];
          src.next = { t, hands: hs };
          const f = emptyFrame();
          hands.poll(f, 0.033);
          out.push(...f.events);
        }
      }
      return out.filter((e) => e.type === 'cast').map((e) => (e.type === 'cast' ? e.phase : ''));
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** mano "riaperta a metà": per il tracker le dita restano sotto la soglia assoluta di dito disteso */
const HALF_OPEN: SynthPose = { curl: [0.5, 0.5, 0.5, 0.5, 0.5] };

describe('rilascio affidabile', () => {
  it('pugno → mano riaperta = lancio (caso base)', async () => {
    const r = await rig();
    expect(r.play([['open', 500], ['fist', 700], ['open', 300]])).toEqual(['begin', 'release']);
  });

  it('mano vista male che si riapre solo a metà: il lancio parte lo stesso', async () => {
    const r = await rig();
    expect(r.play([['open', 500], ['fist', 700], [HALF_OPEN, 400]])).toEqual(['begin', 'release']);
  });

  it('il tracker perde la mano mentre si apre: alla ricomparsa aperta è un rilascio, non un annullamento', async () => {
    const r = await rig();
    expect(r.play([['open', 500], ['fist', 700], ['none', 500], ['open', 300]])).toEqual(['begin', 'release']);
  });

  it('mano persa per un attimo col pugno ancora chiuso: la carica continua, niente rilascio fantasma', async () => {
    const r = await rig();
    expect(r.play([['open', 500], ['fist', 500], ['none', 200], ['fist', 400]])).toEqual(['begin']);
    expect(r.play([['open', 300]])).toEqual(['begin', 'release']);
  });

  it('mano persa a lungo: la carica si annulla e non riparte da sola', async () => {
    const r = await rig();
    expect(r.play([['open', 500], ['fist', 500], ['none', 1300]])).toEqual(['begin', 'cancel']);
  });

  it('il tremolio delle dita a pugno non fa partire lanci', async () => {
    const r = await rig();
    expect(r.play([['open', 500], [shakyFist, 1500]])).toEqual(['begin']);
  });

  it('niente doppio lancio: una mano che si riapre lentamente lancia una volta sola', async () => {
    const r = await rig();
    const steps: Array<[SynthPose, number]> = [];
    for (let c = 1; c >= 0; c -= 0.1) steps.push([{ curl: [c, c, c, c, c] }, 66]);
    expect(r.play([['open', 500], ['fist', 600], ...steps, ['open', 300]])).toEqual(['begin', 'release']);
  });

  it('pizzico lasciato anche con soglie del pizzico troppo alte (calibrazione storta)', async () => {
    const r = await rig();
    r.play([['open', 500]]);
    // soglia di uscita impossibile da superare: conta solo la risalita relativa
    r.hands.poseParams.pinchOpen = 5;
    expect(r.play([['pinch', 400], ['open', 300]])).toEqual(['begin', 'release']);
  });

  it('una calibrazione con il pizzico misurato male non impedisce aggancio e lancio', async () => {
    const r = await rig({ ...DEFAULT_CALIBRATION, pinchClose: 0.6 });
    expect(r.hands.poseParams.pinchOpen).toBeLessThanOrEqual(0.5);
    expect(r.play([['open', 500], ['pinch', 400], ['open', 300]])).toEqual(['begin', 'release']);
    expect(r.engaged).toEqual(['engaged']);
  });
});

describe('aggancio', () => {
  it('dopo una perdita basta rialzare la mano un attimo per riagganciare', async () => {
    const r = await rig();
    r.play([['open', 500], ['none', 1700]]);
    expect(r.engaged).toEqual(['engaged', 'disengaged']);
    r.play([['open', 132]]);
    expect(r.engaged).toEqual(['engaged', 'disengaged', 'engaged']);
  });
});
