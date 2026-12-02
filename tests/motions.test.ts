// Gesti di movimento: Spinta, Strappo, Alzata, Spazzata. Ogni gesto con mani sintetiche,
// più i casi che NON devono scattare (rilascio normale, mira veloce, mano che si avvicina piano).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { computeFeatures, DEFAULT_CALIBRATION } from '../src/systems/gestures/features';
import { DEFAULT_POSE_PARAMS } from '../src/systems/gestures/recognizers';
import { emptyFrame, type InputEvent, type InputFrame } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema, spellSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import wind from '../content/spells/wind';
import frost from '../content/spells/frost';
import singularity from '../content/spells/singularity';
import growth from '../content/spells/growth';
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

type PoseName = keyof typeof POSES;
const REST = 1.7;

/** ruota i punti mondo attorno a x (palmo in su con −90°) o a y (mano di taglio con 90°) */
function rotate(w: Float32Array, axis: 'x' | 'y', a: number): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  for (let i = 0; i < 21; i++) {
    const x = w[i * 3]!;
    const y = w[i * 3 + 1]!;
    const z = w[i * 3 + 2]!;
    if (axis === 'x') {
      w[i * 3 + 1] = c * y - s * z;
      w[i * 3 + 2] = s * y + c * z;
    } else {
      w[i * 3] = c * x + s * z;
      w[i * 3 + 2] = -s * x + c * z;
    }
  }
}

interface HandOpts {
  scale?: number;
  cx?: number;
  cy?: number;
  orient?: 'facing' | 'up' | 'knife';
}

function hand(pose: PoseName, o: HandOpts = {}): HandObservation {
  const { image, world } = synthHand(POSES[pose]!, { cx: o.cx ?? 0.32, cy: o.cy, scale: o.scale ?? REST });
  if (o.orient === 'up') rotate(world, 'x', -Math.PI / 2);
  if (o.orient === 'knife') rotate(world, 'y', Math.PI / 2);
  return { handedness: 'Right', score: 0.97, image, world };
}

const allSequences = [...motions, ...sequences];

async function rig() {
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => allSequences);
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  return {
    hands,
    play(ms: number, make: (elapsed: number) => HandObservation[]) {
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

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));
const casts = (ev: InputEvent[]) => ev.filter((e) => e.type === 'cast').map((e) => (e.type === 'cast' ? `${e.hand}:${e.phase}` : ''));
const gestures = (ev: InputEvent[]) => ev.filter((e) => e.type === 'gesture').map((e) => (e.type === 'gesture' ? e.id : ''));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('orientamento del palmo', () => {
  const feat = (o: HandOpts) => {
    const h = hand('open', o);
    return computeFeatures(h.image, h.world, 'Right', 0.97, {
      aspect: 4 / 3,
      calibration: DEFAULT_CALIBRATION,
      cursorPoint: 'palm',
      extendedThreshold: DEFAULT_POSE_PARAMS.extended,
    });
  };
  it('palmo verso la camera: né in su né di taglio', () => {
    const f = feat({});
    expect(Math.abs(f.palmUp)).toBeLessThan(0.2);
    expect(Math.abs(f.palmFacing)).toBeGreaterThan(0.8);
  });
  it('palmo in su', () => {
    expect(feat({ orient: 'up' }).palmUp).toBeGreaterThan(0.8);
  });
  it('mano di taglio', () => {
    const f = feat({ orient: 'knife' });
    expect(Math.abs(f.palmFacing)).toBeLessThan(0.2);
    expect(Math.abs(f.palmUp)).toBeLessThan(0.2);
  });
});

describe('Spinta (pugno che si apre di scatto verso lo schermo)', () => {
  it('lancia il gesto e annulla la carica, senza alzare lo scudo', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(400, () => [hand('fist')]);
    const ev = r.play(900, (e) => [hand('open', { scale: lerp(REST, 2.4, e / 150) })]);
    expect(gestures(ev.events)).toEqual(['thrust']);
    expect(casts(ev.events)).toEqual(['main:cancel']);
    expect(ev.frames.some((f) => f.shield)).toBe(false);
    const g = ev.events.find((e) => e.type === 'gesture');
    expect(g?.type === 'gesture' && g.strength).toBeGreaterThanOrEqual(0.5);
  });

  it('aprire il pugno senza scatto è un normale rilascio', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(400, () => [hand('fist')]);
    const ev = r.play(400, () => [hand('open')]);
    expect(gestures(ev.events)).toEqual([]);
    expect(casts(ev.events)).toEqual(['main:release']);
  });
});

describe('Strappo (pugno tirato verso di sé)', () => {
  it('lancia il gesto; il pugno ancora chiuso non riparte a caricare e riaprirlo non lancia', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(400, () => [hand('fist')]);
    const pulled = r.play(600, (e) => [hand('fist', { scale: lerp(REST, 1.25, e / 250) })]);
    expect(gestures(pulled.events)).toEqual(['pull']);
    expect(casts(pulled.events)).toEqual(['main:cancel']);
    const reopen = r.play(400, () => [hand('open', { scale: 1.25 })]);
    expect(casts(reopen.events)).toEqual([]);
  });

  it('un pugno tenuto fermo non è uno Strappo', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const ev = r.play(1500, () => [hand('fist')]);
    expect(gestures(ev.events)).toEqual([]);
  });
});

describe('Alzata (palmo in su che sale)', () => {
  it('palmo in su che sale veloce = Alzata', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(300, () => [hand('open', { orient: 'up' })]);
    const ev = r.play(500, (e) => [hand('open', { orient: 'up', cy: lerp(0.68, 0.4, e / 250) })]);
    expect(gestures(ev.events)).toEqual(['rise']);
  });

  it('alzare la mano che mira (palmo verso lo schermo) non è un\'Alzata', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const ev = r.play(500, (e) => [hand('open', { cy: lerp(0.68, 0.4, e / 250) })]);
    expect(gestures(ev.events)).toEqual([]);
  });
});

describe('Spazzata (mano di taglio veloce di lato)', () => {
  it('mano di taglio che passa veloce = Spazzata', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(300, () => [hand('open', { orient: 'knife' })]);
    const ev = r.play(500, (e) => [hand('open', { orient: 'knife', cx: lerp(0.2, 0.55, e / 250) })]);
    expect(gestures(ev.events)).toEqual(['sweep']);
  });

  it('spostare veloce la mano che mira non è una Spazzata', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const ev = r.play(500, (e) => [hand('open', { cx: lerp(0.2, 0.55, e / 250) })]);
    expect(gestures(ev.events)).toEqual([]);
  });
});

describe('nessun falso positivo', () => {
  it('10 s di mira normale (mano aperta che si muove e si avvicina un po\') non lanciano niente', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const ev = r.play(10000, (e) => {
      const s = e / 1000;
      return [
        hand('open', {
          cx: 0.4 + 0.12 * Math.sin(s * 2.1) + 0.03 * Math.sin(s * 7.3),
          cy: 0.6 + 0.08 * Math.sin(s * 1.7 + 1),
          scale: REST * (1 + 0.06 * Math.sin(s * 0.9)),
        }),
      ];
    });
    expect(gestures(ev.events)).toEqual([]);
    expect(casts(ev.events)).toEqual([]);
    expect(ev.frames.some((f) => f.shield)).toBe(false);
  });
});

describe('incantesimi associati ai gesti', () => {
  it('ogni gesto ha un incantesimo e i file sono validi', () => {
    const parsed = [wind, frost, singularity, growth].map((s) => spellSchema.parse(s));
    expect(parsed.map((s) => s.gesture?.id).sort()).toEqual(['pull', 'rise', 'sweep', 'thrust']);
  });
});
