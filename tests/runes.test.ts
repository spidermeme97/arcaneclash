// Rune disegnate nell'aria: riconoscimento di forme imperfette, rifiuto degli scarabocchi.
import { describe, expect, it } from 'vitest';
import { buildRuneTemplates, recognizeRune, resample, type Stroke } from '../src/systems/gestures/strokes';

const T = buildRuneTemplates();

/** rumore deterministico (niente Math.random: test ripetibili) */
function jitter(points: Stroke, amount: number, seed = 1): Stroke {
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
  return points.map((p) => ({ x: p.x + rnd() * amount, y: p.y + rnd() * amount }));
}
/** come la disegnerebbe una mano: un po' schiacciata, spostata, ruotata e tremolante */
function handDrawn(points: Stroke, opts: { sx?: number; sy?: number; rot?: number; noise?: number; seed?: number } = {}): Stroke {
  const c = Math.cos(opts.rot ?? 0);
  const s = Math.sin(opts.rot ?? 0);
  const out = points.map((p) => ({ x: (p.x * c - p.y * s) * (opts.sx ?? 1) * 0.2 + 0.5, y: (p.x * s + p.y * c) * (opts.sy ?? 1) * 0.2 + 0.4 }));
  return jitter(out, opts.noise ?? 0.015, opts.seed);
}
const circle = (start = 0, turns = 1, r1 = 1, dir = 1): Stroke =>
  Array.from({ length: 60 }, (_, i) => {
    const k = i / 59;
    const a = start + dir * k * turns * Math.PI * 2;
    const r = 1 + (r1 - 1) * k;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
const poly = (v: Stroke): Stroke => resample(v, 60);

describe('rune', () => {
  it('cerchio storto, partito da un punto qualsiasi, in entrambi i versi', () => {
    for (const [start, dir] of [[0.3, 1], [2.1, -1], [4, 1]] as const) {
      const m = recognizeRune(handDrawn(circle(start, 1.05, 1, dir), { sx: 1.15, sy: 0.9, seed: start * 10 }), T);
      expect(m?.id, `start ${start}`).toBe('circle');
    }
  });

  it('triangolo con la punta in alto, un po\' ruotato', () => {
    const m = recognizeRune(handDrawn(poly([{ x: -0.9, y: 0.7 }, { x: 0.05, y: -1 }, { x: 0.95, y: 0.65 }, { x: -0.85, y: 0.72 }]), { rot: 0.15 }), T);
    expect(m?.id).toBe('triangle');
  });

  it('zigzag a fulmine dall\'alto in basso', () => {
    const m = recognizeRune(handDrawn(poly([{ x: 0.3, y: -1 }, { x: -0.3, y: -0.05 }, { x: 0.3, y: 0.1 }, { x: -0.4, y: 1 }]), { noise: 0.02 }), T);
    expect(m?.id).toBe('zigzag');
  });

  it('spirale verso il centro', () => {
    const m = recognizeRune(handDrawn(circle(1, 2, 0.2, -1), { noise: 0.01 }), T);
    expect(m?.id).toBe('spiral');
  });

  it('una linea dritta o uno scarabocchio non sono rune', () => {
    const line = recognizeRune(handDrawn(poly([{ x: -1, y: 0 }, { x: 1, y: 0.05 }])), T);
    expect(line?.id ?? '').toBe('');
    const scribble = recognizeRune(handDrawn(poly([{ x: 0, y: 0 }, { x: 0.8, y: 0.9 }, { x: -0.7, y: 0.2 }, { x: 0.9, y: -0.6 }, { x: -0.2, y: 1 }, { x: 0.1, y: -1 }])), T);
    expect(scribble?.id ?? '').toBe('');
  });
});

// ───────── dal vivo: indice puntato che disegna, poi mano aperta ─────────
import { afterEach, beforeEach, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput } from '../src/systems/gestures/handInput';
import { emptyFrame, type InputEvent } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema, spellSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import locomotion from '../content/gestures/locomotion';
import runes from '../content/gestures/runes';
import fireball from '../content/spells/fireball';
import lightning from '../content/spells/lightning';
import singularity from '../content/spells/singularity';
import tornado from '../content/spells/tornado';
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
const obs = (pose: keyof typeof POSES, cx: number, cy: number): HandObservation => {
  const { image, world } = synthHand(POSES[pose]!, { cx, cy });
  return { handedness: 'Right', score: 0.97, image, world };
};

describe('rune dal vivo', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => vi.useRealTimers());

  async function live(path: (k: number) => { x: number; y: number }, drawMs = 1500) {
    const seqs = [...locomotion, ...motions, ...runes, ...sequences];
    const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => seqs);
    const src = new FakeSource();
    await hands.start(src);
    let t = 0;
    const events: InputEvent[] = [];
    const step = (o: HandObservation) => {
      vi.advanceTimersByTime(33);
      t += 33;
      src.next = { t, hands: [o] };
      const f = emptyFrame();
      hands.poll(f, 0.033);
      events.push(...f.events);
    };
    const p0 = path(0);
    for (let e = 0; e < 600; e += 33) step(obs('open', p0.x, p0.y));
    for (let e = 0; e < 400; e += 33) step(obs('point', p0.x, p0.y));
    for (let e = 0; e <= drawMs; e += 33) {
      const p = path(e / drawMs);
      step(obs('point', p.x, p.y));
    }
    const pe = path(1);
    for (let e = 0; e < 400; e += 33) step(obs('open', pe.x, pe.y));
    return events.filter((x) => x.type === 'gesture').map((x) => (x.type === 'gesture' ? x.id : ''));
  }

  it('disegnare un cerchio con l\'indice = runa del cerchio', async () => {
    const ids = await live((k) => ({ x: 0.45 + 0.12 * Math.cos(k * Math.PI * 2.05), y: 0.55 + 0.12 * Math.sin(k * Math.PI * 2.05) }));
    expect(ids).toEqual(['rune-circle']);
  });

  it('indice puntato senza disegnare: niente runa e niente messaggio', async () => {
    const ids = await live(() => ({ x: 0.45, y: 0.55 }));
    expect(ids).toEqual([]);
  });

  it('ogni runa ha il suo incantesimo', () => {
    const r = [fireball, lightning, singularity, tornado].map((s) => spellSchema.parse(s).rune).sort();
    expect(r).toEqual(['circle', 'spiral', 'triangle', 'zigzag']);
  });
});
