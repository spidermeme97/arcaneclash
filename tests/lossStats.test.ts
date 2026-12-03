// Diagnosi delle mani perse: cause e durate.
import { describe, expect, it } from 'vitest';
import { LossTracker, lossCause } from '../src/systems/gestures/lossStats';

describe('mani perse', () => {
  it('classifica la causa probabile', () => {
    expect(lossCause({ x: 0.97, y: 0.5, speed: 0, depth: 1 })).toBe('edge');
    expect(lossCause({ x: 0.5, y: 0.5, speed: 5, depth: 1 })).toBe('fast');
    expect(lossCause({ x: 0.5, y: 0.5, speed: 1, depth: 0.5 })).toBe('far');
    expect(lossCause({ x: 0.5, y: 0.5, speed: 1, depth: 1 })).toBe('other');
  });

  it('conta perdite, sfarfallii e buco più lungo', () => {
    const l = new LossTracker();
    const h = { x: 0.5, y: 0.5, speed: 4, depth: 1 };
    l.lost(h, 0);
    l.found(100);
    l.lost(h, 1000);
    l.found(3000);
    const s = l.summary(60000);
    expect(s.losses).toBe(2);
    expect(s.short).toBe(1);
    expect(s.longestMs).toBe(2000);
    expect(s.byCause.fast).toBe(2);
    expect(s.perMinute).toBeCloseTo(2, 1);
  });
});
