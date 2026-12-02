import { describe, expect, it } from 'vitest';
import { createVigor, drainVigor, spendVigor, tickVigor, vigorAllows, VIGOR_DASH_COST, VIGOR_WINDED_EXIT, VIGOR_SPRINT_PER_S } from '../src/combat';

describe('Senza fiato', () => {
  it('in affanno niente colpi, scatti o corsa finché non si risale oltre la soglia', () => {
    const v = createVigor();
    expect(vigorAllows(v, VIGOR_DASH_COST)).toBe(true);
    spendVigor(v, v.max - 5);
    expect(v.winded).toBe(true);
    expect(vigorAllows(v)).toBe(false);
    for (let i = 0; i < 200 && v.value < VIGOR_WINDED_EXIT; i++) tickVigor(v, 0.05);
    expect(vigorAllows(v)).toBe(true);
  });
  it('la corsa consuma vigore', () => {
    const v = createVigor();
    drainVigor(v, VIGOR_SPRINT_PER_S, 1);
    expect(v.value).toBeCloseTo(v.max - VIGOR_SPRINT_PER_S);
  });
});
