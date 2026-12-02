import { describe, expect, it } from 'vitest';
import { HoldMeter, StillDetector, median, sanitizeCalibration } from '../src/systems/gestures/calibration';
import { DEFAULT_CALIBRATION } from '../src/systems/gestures/features';

describe('calibrazione robusta', () => {
  it('mediana: un valore sbagliato non pesa', () => {
    expect(median([0.1, 0.11, 0.12, 0.9])).toBeCloseTo(0.115);
    expect(median([3, 1, 2])).toBe(2);
    expect(Number.isNaN(median([]))).toBe(true);
  });

  it('HoldMeter: un frame storto non fa ricominciare il passo', () => {
    const m = new HoldMeter(900);
    for (let i = 0; i < 20; i++) m.update(true, 33);
    const before = m.progress;
    m.update(false, 33);
    expect(m.progress).toBeGreaterThan(before - 0.1);
    for (let i = 0; i < 10; i++) m.update(true, 33);
    expect(m.progress).toBe(1);
  });

  it('HoldMeter: senza la posa l\'avanzamento cala fino a zero', () => {
    const m = new HoldMeter(300);
    for (let i = 0; i < 5; i++) m.update(true, 33);
    for (let i = 0; i < 20; i++) m.update(false, 33);
    expect(m.progress).toBe(0);
  });

  it('StillDetector: il tremolio piccolo conta come fermo, uno spostamento no', () => {
    const s = new StillDetector();
    let still = false;
    for (let i = 0; i < 20; i++) still = s.update({ x: 0.5 + (i % 2) * 0.006, y: 0.5 });
    expect(still).toBe(true);
    for (let i = 0; i < 5; i++) still = s.update({ x: 0.5 + i * 0.05, y: 0.5 });
    expect(still).toBe(false);
  });

  it('sanitizeCalibration: riporta valori assurdi a valori sensati', () => {
    const c = sanitizeCalibration({ handSize: 2, boxMin: [0.6, 0.5], boxMax: [0.55, 0.52], pinchClose: 0.8 });
    expect(c.handSize).toBe(DEFAULT_CALIBRATION.handSize);
    expect(c.pinchClose).toBeLessThanOrEqual(0.3);
    for (const a of [0, 1] as const) expect(c.boxMax[a] - c.boxMin[a]).toBeGreaterThanOrEqual(0.2);
    // una calibrazione buona resta com'era
    expect(sanitizeCalibration(DEFAULT_CALIBRATION)).toEqual(DEFAULT_CALIBRATION);
  });
});
