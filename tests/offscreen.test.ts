import { describe, expect, it } from 'vitest';
import { placeMarker, type MarkerPlace } from '../src/systems/ui/offscreen';

const out = (): MarkerPlace => ({ x: 0, y: 0, onScreen: false, angle: 0 });
const W = 800;
const H = 600;
const M = 30;

describe('indicatore del nemico', () => {
  it('inquadrato: sta sopra di lui, in pixel', () => {
    const p = placeMarker(0, 0, 0, 0, false, W, H, M, out());
    expect(p.onScreen).toBe(true);
    expect(p.x).toBe(400);
    expect(p.y).toBe(300);
    const q = placeMarker(0.5, 0.5, 1, 1, false, W, H, M, out());
    expect(q.x).toBe(600);
    expect(q.y).toBe(150);
  });

  it('a destra fuori schermo: freccia sul bordo destro che punta a destra', () => {
    const p = placeMarker(3, 0, 5, 0, false, W, H, M, out());
    expect(p.onScreen).toBe(false);
    expect(p.x).toBeCloseTo(W - M);
    expect(p.y).toBeCloseTo(H / 2);
    expect(p.angle).toBeCloseTo(0);
  });

  it('alle spalle a sinistra: freccia a sinistra, non mai inquadrato', () => {
    const p = placeMarker(0.2, 0, -3, 0, true, W, H, M, out());
    expect(p.onScreen).toBe(false);
    expect(p.x).toBeCloseTo(M);
    expect(Math.abs(p.angle)).toBeCloseTo(Math.PI);
  });

  it('proprio dietro: freccia in basso, dentro lo schermo', () => {
    const p = placeMarker(0, 0, 0, 0, true, W, H, M, out());
    expect(p.onScreen).toBe(false);
    expect(p.y).toBeCloseTo(H - M);
    expect(p.angle).toBeCloseTo(Math.PI / 2);
  });

  it('in alto: resta entro i margini', () => {
    const p = placeMarker(0, 4, 0, 10, false, W, H, M, out());
    expect(p.y).toBeCloseTo(M);
    expect(p.x).toBeCloseTo(W / 2);
  });
});
