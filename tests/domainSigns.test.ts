// Segni del Santuario (palme unite, poi aperte di scatto) e del Cerchio Minimo (mano a coppa, palmo in su),
// con mani sintetiche attraverso HandInput vero; più i casi che NON devono scattare.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { emptyFrame, type InputEvent } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import domainSigns from '../content/gestures/domain';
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
type Orient = 'facing' | 'up' | 'knife';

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
  /** centro nell'immagine NON specchiata */
  cx: number;
  cy?: number;
  orient?: Orient;
  /** frazione della rotazione (0 = palmo verso la camera, 1 = orientamento pieno) */
  turn?: number;
}

/** Mano destra del giocatore: nell'immagine non specchiata sta a sinistra (x piccola). */
function right(pose: PoseName, o: HandOpts): HandObservation {
  const { image, world } = synthHand(POSES[pose]!, { cx: o.cx, cy: o.cy });
  const k = o.turn ?? 1;
  if (o.orient === 'up') rotate(world, 'x', (-Math.PI / 2) * k);
  if (o.orient === 'knife') rotate(world, 'y', (Math.PI / 2) * k);
  return { handedness: 'Right', score: 0.97, image, world };
}

/** Mano sinistra: specchio della destra. */
function left(pose: PoseName, o: HandOpts): HandObservation {
  const h = right(pose, o);
  for (let i = 0; i < 21; i++) {
    h.world[i * 3] = -h.world[i * 3]!;
    h.image[i * 3] = 2 * o.cx - h.image[i * 3]!;
  }
  return { ...h, handedness: 'Left' };
}

const allSequences = [...domainSigns, ...motions, ...sequences];

async function rig() {
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => allSequences);
  hands.offHandMode = 'free';
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  return {
    play(ms: number, make: (elapsed: number) => HandObservation[]) {
      const events: InputEvent[] = [];
      for (let e = 0; e < ms; e += 33) {
        vi.advanceTimersByTime(33);
        t += 33;
        src.next = { t, hands: make(e) };
        const f = emptyFrame();
        hands.poll(f, 0.033);
        events.push(...f.events);
      }
      return events;
    },
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));
const gestures = (ev: InputEvent[]) => ev.filter((e) => e.type === 'gesture').map((e) => (e.type === 'gesture' ? e.id : ''));
const casts = (ev: InputEvent[]) => ev.filter((e) => e.type === 'cast');

/** le due mani alzate e agganciate, palmi verso lo schermo */
const engageBoth = (r: Awaited<ReturnType<typeof rig>>) =>
  r.play(700, () => [right('open', { cx: 0.38 }), left('open', { cx: 0.62 })]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('segno del Santuario (palme unite, poi aperte di scatto)', () => {
  it('palme unite ferme, poi aperte di scatto girando i palmi = "domain" (niente Spazzata, niente lanci)', async () => {
    const r = await rig();
    engageBoth(r);
    // le mani si uniscono con calma (di scatto sarebbe un Battito)
    const joined = r.play(1100, (e) => {
      const k = Math.min(1, e / 600);
      return [right('open', { cx: lerp(0.38, 0.46, k), orient: 'knife', turn: Math.min(1, k) }), left('open', { cx: lerp(0.62, 0.54, k), orient: 'knife', turn: Math.min(1, k) })];
    });
    expect(gestures(joined)).toEqual([]);
    const ev = r.play(700, (e) => {
      const k = e / 180;
      return [
        right('open', { cx: lerp(0.46, 0.3, k), orient: 'knife', turn: 1 - Math.min(1, k * 2) }),
        left('open', { cx: lerp(0.54, 0.7, k), orient: 'knife', turn: 1 - Math.min(1, k * 2) }),
      ];
    });
    const g = gestures(ev);
    expect(g).toContain('domain');
    expect(g.filter((id) => id !== 'domain')).toEqual([]);
    expect(casts(ev)).toEqual([]);
  });

  it('basta una mano (il tracker perde l\'altra con i palmi uniti)', async () => {
    const r = await rig();
    r.play(700, () => [right('open', { cx: 0.4 })]);
    r.play(600, () => [right('open', { cx: 0.46, orient: 'knife' })]);
    const ev = r.play(600, (e) => {
      const k = e / 180;
      return [right('open', { cx: lerp(0.46, 0.3, k), orient: 'knife', turn: 1 - Math.min(1, k * 2) })];
    });
    expect(gestures(ev)).toEqual(['domain']);
  });

  it('palme unite e poi separate piano: niente Santuario', async () => {
    const r = await rig();
    engageBoth(r);
    r.play(1100, (e) => {
      const k = Math.min(1, e / 600);
      return [right('open', { cx: lerp(0.38, 0.46, k), orient: 'knife', turn: Math.min(1, k) }), left('open', { cx: lerp(0.62, 0.54, k), orient: 'knife', turn: Math.min(1, k) })];
    });
    const ev = r.play(2000, (e) => {
      const k = e / 2000;
      return [
        right('open', { cx: lerp(0.46, 0.38, k), orient: 'knife', turn: 1 - k }),
        left('open', { cx: lerp(0.54, 0.62, k), orient: 'knife', turn: 1 - k }),
      ];
    });
    expect(gestures(ev)).not.toContain('domain');
  });

  it('una Spazzata (mano di taglio veloce, senza la pausa a palme unite) resta una Spazzata', async () => {
    const r = await rig();
    r.play(700, () => [right('open', { cx: 0.4 })]);
    r.play(200, () => [right('open', { cx: 0.2, orient: 'knife' })]);
    const ev = r.play(500, (e) => [right('open', { cx: lerp(0.2, 0.55, e / 250), orient: 'knife' })]);
    expect(gestures(ev)).toEqual(['sweep']);
  });
});

describe('segno del Cerchio Minimo (mano a coppa, palmo in su)', () => {
  it('palmo in su tenuto fermo = "minimal-circle", una volta sola finché resta in su', async () => {
    const r = await rig();
    r.play(700, () => [right('open', { cx: 0.4 })]);
    const ev = r.play(2000, () => [right('open', { cx: 0.4, orient: 'up' })]);
    expect(gestures(ev)).toEqual(['minimal-circle']);
    // girata la mano e rifatta la coppa, il segno riparte
    r.play(400, () => [right('open', { cx: 0.4 })]);
    const again = r.play(800, () => [right('open', { cx: 0.4, orient: 'up' })]);
    expect(gestures(again)).toEqual(['minimal-circle']);
  });

  it('palmo in su che sale veloce è un\'Alzata, non il Cerchio Minimo', async () => {
    const r = await rig();
    r.play(700, () => [right('open', { cx: 0.4 })]);
    r.play(250, () => [right('open', { cx: 0.4, orient: 'up', cy: 0.68 })]);
    const ev = r.play(500, (e) => [right('open', { cx: 0.4, orient: 'up', cy: lerp(0.68, 0.4, e / 250) })]);
    expect(gestures(ev)).toEqual(['rise']);
  });

  it('palmo in su per un attimo (meno di mezzo secondo) non basta', async () => {
    const r = await rig();
    r.play(700, () => [right('open', { cx: 0.4 })]);
    r.play(300, () => [right('open', { cx: 0.4, orient: 'up' })]);
    const ev = r.play(600, () => [right('open', { cx: 0.4 })]);
    expect(gestures(ev)).toEqual([]);
  });
});

describe('nessun falso positivo', () => {
  it('10 s di mira con due mani che si muovono non aprono né Santuario né Cerchio', async () => {
    const r = await rig();
    engageBoth(r);
    const ev = r.play(10000, (e) => {
      const s = e / 1000;
      return [
        right('open', { cx: 0.36 + 0.1 * Math.sin(s * 2.1), cy: 0.6 + 0.08 * Math.sin(s * 1.7 + 1) }),
        left('open', { cx: 0.64 + 0.1 * Math.sin(s * 1.6 + 2), cy: 0.6 + 0.07 * Math.sin(s * 1.3) }),
      ];
    });
    const g = gestures(ev);
    expect(g).not.toContain('domain');
    expect(g).not.toContain('minimal-circle');
  });
});
