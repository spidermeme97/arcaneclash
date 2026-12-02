import { describe, expect, it } from 'vitest';
import { DEAD_ZONE, DOUBLE_TAP_MS, DoubleTap, SPRINT_AT, STICK_RADIUS, TAP_MAX_MS, stickToMove } from '../src/systems/input/touch';
import { portraitFov } from '../src/adapters/render/renderer';

const out = () => ({ x: 0, z: 0, mag: 0 });

describe('joystick touch', () => {
  it('fermo dentro la zona morta', () => {
    expect(stickToMove(STICK_RADIUS * DEAD_ZONE * 0.9, 0, STICK_RADIUS, out())).toEqual({ x: 0, z: 0, mag: 0 });
  });
  it('pollice in su = avanti, a destra = destra', () => {
    const up = stickToMove(0, -STICK_RADIUS, STICK_RADIUS, out());
    expect(up.z).toBeCloseTo(1);
    expect(up.x).toBeCloseTo(0);
    const right = stickToMove(STICK_RADIUS / 2, 0, STICK_RADIUS, out());
    expect(right.x).toBeGreaterThan(0);
    expect(right.z).toBeCloseTo(0);
  });
  it('oltre il bordo resta a 1 e fa correre', () => {
    const r = stickToMove(STICK_RADIUS * 3, STICK_RADIUS * 3, STICK_RADIUS, out());
    expect(Math.hypot(r.x, r.z)).toBeCloseTo(1);
    expect(r.mag).toBeGreaterThanOrEqual(SPRINT_AT);
  });
  it('a metà corsa non corre', () => {
    expect(stickToMove(0, -STICK_RADIUS * 0.5, STICK_RADIUS, out()).mag).toBeLessThan(SPRINT_AT);
  });
});

describe('campo visivo in verticale', () => {
  it('in orizzontale resta quello scelto', () => {
    expect(portraitFov(75, 16 / 9)).toBe(75);
    expect(portraitFov(75, 4 / 3)).toBe(75);
  });
  it('in verticale si allarga, ma non oltre 100°', () => {
    const f = portraitFov(75, 390 / 844);
    expect(f).toBeGreaterThan(75);
    expect(f).toBeLessThanOrEqual(100);
    expect(portraitFov(75, 0.9)).toBeGreaterThan(75);
  });
});

describe('doppio tocco (Arco e Battito)', () => {
  it('due tocchi brevi e vicini = doppio tocco', () => {
    const d = new DoubleTap();
    expect(d.press(0)).toBe(false);
    d.release(120, false);
    expect(d.press(120 + DOUBLE_TAP_MS - 10)).toBe(true);
  });
  it('troppo lento fra i tocchi: niente', () => {
    const d = new DoubleTap();
    d.press(0);
    d.release(100, false);
    expect(d.press(100 + DOUBLE_TAP_MS + 50)).toBe(false);
  });
  it('primo tocco tenuto a lungo (una carica normale): niente', () => {
    const d = new DoubleTap();
    d.press(0);
    d.release(TAP_MAX_MS + 200, false);
    expect(d.press(TAP_MAX_MS + 250)).toBe(false);
  });
  it('tre tocchi non fanno due doppi tocchi', () => {
    const d = new DoubleTap();
    d.press(0);
    d.release(80, false);
    expect(d.press(200)).toBe(true);
    d.release(260, true);
    expect(d.press(380)).toBe(false);
  });
});

describe('pulsanti touch delle meccaniche', () => {
  const frame = () => ({ events: [] as Array<{ type: string; id?: string; phase?: string }> });
  it('tocco = begin, dito alzato = end, una volta sola', async () => {
    const { ActionQueue } = await import('../src/systems/input/touch');
    const q = new ActionQueue();
    const f = frame();
    q.press('chant');
    q.press('chant');
    q.flush(f as never);
    expect(f.events).toEqual([{ type: 'action', id: 'chant', phase: 'begin' }]);
    const g = frame();
    q.release('chant');
    q.release('chant');
    q.flush(g as never);
    expect(g.events).toEqual([{ type: 'action', id: 'chant', phase: 'end' }]);
  });
  it('releaseAll chiude le azioni tenute', async () => {
    const { ActionQueue } = await import('../src/systems/input/touch');
    const q = new ActionQueue();
    q.press('melee');
    q.releaseAll();
    const f = frame();
    q.flush(f as never);
    expect(f.events.map((e) => e.phase)).toEqual(['begin', 'end']);
  });
});
