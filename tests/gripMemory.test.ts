import { describe, expect, it } from 'vitest';
import { GripMemory, LeakyMin, meanFingerExtension } from '../src/systems/gestures/gripMemory';
import { computeFeatures, DEFAULT_CALIBRATION } from '../src/systems/gestures/features';
import { POSES, synthHand } from './helpers/synthHand';

const feat = (curl: number) => {
  const { image, world } = synthHand({ curl: [curl, curl, curl, curl, curl] });
  return computeFeatures(image, world, 'Right', 1, { aspect: 4 / 3, calibration: DEFAULT_CALIBRATION, cursorPoint: 'palm', extendedThreshold: 1.2 });
};

describe('LeakyMin', () => {
  it('scende subito col valore e risale piano', () => {
    const m = new LeakyMin(1);
    expect(m.update(1, 0.033)).toBe(0);
    expect(m.update(0.5, 0.033)).toBe(0);
    expect(m.value).toBe(0.5);
    // il valore risale di colpo: la risalita è quasi tutta visibile
    expect(m.update(1, 0.033)).toBeCloseTo(0.5);
    // tenendo il valore a lungo il minimo lo raggiunge
    for (let i = 0; i < 300; i++) m.update(1, 0.033);
    expect(m.update(1, 0.033)).toBeLessThan(0.01);
  });

  it('ignora valori non validi e si azzera', () => {
    const m = new LeakyMin();
    expect(m.update(Number.NaN, 0.03)).toBe(0);
    m.update(0.3, 0.03);
    m.reset();
    expect(Number.isNaN(m.value)).toBe(true);
  });
});

describe('GripMemory', () => {
  it('pugno → mano aperta: openRise grande; pugno tenuto: ~0', () => {
    const g = new GripMemory();
    const fist = feat(1);
    for (let i = 0; i < 30; i++) g.apply(fist, 0.033);
    expect(fist.openRise).toBeLessThan(0.02);
    const open = feat(0);
    g.apply(open, 0.033);
    expect(open.openRise).toBeGreaterThan(0.5);
  });

  it('pizzico → apertura: pinchRise grande', () => {
    const g = new GripMemory();
    const { image, world } = synthHand(POSES.pinch!);
    const p = computeFeatures(image, world, 'Right', 1, { aspect: 4 / 3, calibration: DEFAULT_CALIBRATION, cursorPoint: 'palm', extendedThreshold: 1.2 });
    for (let i = 0; i < 10; i++) g.apply(p, 0.033);
    const open = feat(0);
    g.apply(open, 0.033);
    expect(open.pinchRise).toBeGreaterThan(0.5);
  });

  it('apertura media: pugno < mano aperta', () => {
    expect(meanFingerExtension(feat(1))).toBeLessThan(0.8);
    expect(meanFingerExtension(feat(0))).toBeGreaterThan(1.2);
  });
});
