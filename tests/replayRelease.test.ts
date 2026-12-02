// Registrazione reale (webcam USB a ~16 fps, poca luce): 7 cariche col pugno, ognuna rilasciata riaprendo la
// mano e spingendola in avanti (il gesto naturale di "tiro"). Prima 6 su 7 venivano lette come Spinta:
// la carica si annullava e la magia non partiva, e dopo ogni lancio si alzava lo scudo a palmo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { emptyFrame, type InputEvent } from '../src/systems/input/intents';
import { sessionToFrames, type RecordedSession } from '../src/adapters/handtracking/replay';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema, type PoseDefinition, type SequenceDefinition } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import { POSES, synthHand } from './helpers/synthHand';

// tutte le sequenze del gioco, nell'ordine in cui le carica content/index.ts (alfabetico per file)
const mods = import.meta.glob('../content/gestures/*.ts', { eager: true, import: 'default' }) as Record<string, unknown[]>;
const poses: PoseDefinition[] = [];
const seqs: SequenceDefinition[] = [];
for (const k of Object.keys(mods).sort()) {
  for (const g of mods[k]!) {
    if (g && typeof g === 'object' && 'states' in g) seqs.push(g as SequenceDefinition);
    else poses.push(g as PoseDefinition);
  }
}

class FakeSource implements HandSource {
  readonly kind = 'replay' as const;
  readonly video = null;
  readonly stats = { hz: 16, inferenceMs: 0, delegate: 'replay' as const };
  next: HandFrame | null = null;
  async start(): Promise<void> {}
  stop(): void {}
  poll(): HandFrame | null {
    const f = this.next;
    this.next = null;
    return f;
  }
}

async function rig() {
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => seqs);
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  const events: InputEvent[] = [];
  let shieldFrames = 0;
  const feed = (frame: HandFrame, dtMs: number) => {
    vi.advanceTimersByTime(dtMs);
    t += dtMs;
    src.next = { t, hands: frame.hands };
    const f = emptyFrame();
    hands.poll(f, dtMs / 1000);
    events.push(...f.events);
    if (f.shield) shieldFrames++;
  };
  return { hands, events, feed, shield: () => shieldFrames };
}

const phases = (ev: InputEvent[]) => ev.filter((e) => e.type === 'cast').map((e) => (e.type === 'cast' ? e.phase : ''));
const gestures = (ev: InputEvent[]) => ev.filter((e) => e.type === 'gesture').map((e) => (e.type === 'gesture' ? e.id : ''));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('registrazione reale: carica e rilascio spingendo in avanti', () => {
  it('ogni carica col pugno parte al rilascio (nessun annullamento, nessuna Spinta)', async () => {
    const session = JSON.parse(readFileSync('tests/fixtures/landmarks/real-release-forward.json', 'utf8')) as RecordedSession;
    const r = await rig();
    if (session.meta) r.hands.calibration = session.meta.calibration;
    let prev = session.frames[0]!.t;
    for (const f of sessionToFrames(session)) {
      r.feed(f, Math.max(1, f.t - prev));
      prev = f.t;
    }
    const p = phases(r.events);
    expect(p.filter((x) => x === 'begin')).toHaveLength(7);
    expect(p.filter((x) => x === 'release')).toHaveLength(7);
    expect(p).not.toContain('cancel');
    expect(gestures(r.events)).not.toContain('thrust');
  });
});

describe('carica lunga contro Spinta', () => {
  const hand = (pose: keyof typeof POSES, scale = 1.7): HandObservation => {
    const { image, world } = synthHand(POSES[pose]!, { cx: 0.32, scale });
    return { handedness: 'Right', score: 0.97, image, world };
  };
  const play = (r: Awaited<ReturnType<typeof rig>>, ms: number, make: (e: number) => HandObservation) => {
    for (let e = 0; e < ms; e += 33) r.feed({ t: 0, hands: [make(e)] }, 33);
  };

  it('pugno tenuto a lungo e aperto spingendo in avanti = rilascio, non Spinta', async () => {
    const r = await rig();
    play(r, 600, () => hand('open'));
    play(r, 1200, () => hand('fist'));
    play(r, 600, (e) => hand('open', 1.7 + 0.7 * Math.min(1, e / 150)));
    expect(phases(r.events)).toEqual(['begin', 'release']);
    expect(gestures(r.events)).toEqual([]);
    // la mano rimasta avanti dopo il lancio non alza lo scudo a palmo
    expect(r.shield()).toBe(0);
  });
});
