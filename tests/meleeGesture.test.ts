// Gesto "jab" (pugno chiuso spinto verso la webcam) con mani sintetiche, più i casi che NON devono
// scattare: pugno fermo, pugno che si avvicina piano, Spinta (il pugno si apre), Strappo, mira normale.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { emptyFrame, type InputEvent, type InputFrame } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import melee from '../content/gestures/melee';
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

function hand(pose: PoseName, o: { scale?: number; cx?: number; cy?: number } = {}): HandObservation {
  const { image, world } = synthHand(POSES[pose]!, { cx: o.cx ?? 0.32, cy: o.cy, scale: o.scale ?? REST });
  return { handedness: 'Right', score: 0.97, image, world };
}

// stesso ordine del gioco (alfabetico per file): melee, motions, sequences
const allSequences = [...melee, ...motions, ...sequences];

async function rig() {
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => allSequences);
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  return {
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
const gestures = (ev: InputEvent[]) => ev.filter((e) => e.type === 'gesture').map((e) => (e.type === 'gesture' ? e.id : ''));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('jab (pugno chiuso spinto verso la webcam)', () => {
  it('un pugno chiuso spinto di scatto emette un solo jab, dalla mano principale', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(400, () => [hand('fist')]);
    const ev = r.play(700, (e) => [hand('fist', { scale: lerp(REST, 2.4, e / 150) })]);
    expect(gestures(ev.events)).toEqual(['jab']);
    const g = ev.events.find((e) => e.type === 'gesture');
    expect(g?.type === 'gesture' && g.hand).toBe('main');
    // il pugno resta chiuso: non è una Spinta e lo scudo non si alza
    expect(ev.frames.some((f) => f.shield)).toBe(false);
  });

  it('due jab di fila (con la mano riportata indietro piano) sono due colpi', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(400, () => [hand('fist')]);
    const first = r.play(500, (e) => [hand('fist', { scale: lerp(REST, 2.3, e / 150) })]);
    // ritorno lento (non è uno Strappo)
    r.play(900, (e) => [hand('fist', { scale: lerp(2.3, REST, e / 900) })]);
    r.play(200, () => [hand('fist')]);
    const second = r.play(500, (e) => [hand('fist', { scale: lerp(REST, 2.3, e / 150) })]);
    expect(gestures(first.events)).toEqual(['jab']);
    expect(gestures(second.events)).toEqual(['jab']);
  });

  it('la Spinta (il pugno si apre andando avanti) non è un jab', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(400, () => [hand('fist')]);
    const ev = r.play(700, (e) => [hand('open', { scale: lerp(REST, 2.4, e / 150) })]);
    expect(gestures(ev.events)).toEqual(['thrust']);
  });

  it('un pugno tenuto fermo, o che si avvicina piano, non è un jab', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    expect(gestures(r.play(1500, () => [hand('fist')]).events)).toEqual([]);
    const slow = r.play(2000, (e) => [hand('fist', { scale: lerp(REST, 2.1, e / 2000) })]);
    expect(gestures(slow.events)).toEqual([]);
  });

  it('lo Strappo (pugno tirato indietro) non è un jab', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    r.play(400, () => [hand('fist')]);
    const ev = r.play(600, (e) => [hand('fist', { scale: lerp(REST, 1.25, e / 250) })]);
    expect(gestures(ev.events)).toEqual(['pull']);
  });

  it('una mano che si chiude mentre va avanti non è un jab (serve il pugno già chiuso)', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const ev = r.play(700, (e) => [hand(e < 60 ? 'open' : 'fist', { scale: lerp(REST, 2.4, e / 120) })]);
    expect(gestures(ev.events)).not.toContain('jab');
  });

  it('10 s di mira normale non producono jab', async () => {
    const r = await rig();
    r.play(600, () => [hand('open')]);
    const ev = r.play(10000, (e) => {
      const s = e / 1000;
      return [hand('open', { cx: 0.4 + 0.12 * Math.sin(s * 2.1), cy: 0.6 + 0.08 * Math.sin(s * 1.7 + 1), scale: REST * (1 + 0.06 * Math.sin(s * 0.9)) })];
    });
    expect(gestures(ev.events)).toEqual([]);
  });
});
