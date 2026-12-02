// Ventaglio touch degli incantesimi: un anello fino a FAN_RING, poi due anelli bilanciati.
import { describe, expect, it } from 'vitest';
import { FAN_RING, fanSlot } from '../src/systems/ui/hud';

describe('ventaglio degli incantesimi (touch)', () => {
  it('fino a FAN_RING incantesimi stanno tutti nell\'anello interno', () => {
    for (let i = 0; i < FAN_RING; i++) expect(fanSlot(i, FAN_RING)).toEqual({ ring: 0, j: i, m: FAN_RING });
    expect(fanSlot(0, 1)).toEqual({ ring: 0, j: 0, m: 1 });
  });
  it('oltre si dividono in due anelli e ogni incantesimo ha un posto solo', () => {
    for (const n of [7, 8, 11, 12]) {
      const seen = new Set<string>();
      for (let i = 0; i < n; i++) {
        const f = fanSlot(i, n);
        expect(f.j).toBeGreaterThanOrEqual(0);
        expect(f.j).toBeLessThan(f.m);
        seen.add(`${f.ring}:${f.j}`);
      }
      expect(seen.size).toBe(n);
      expect(fanSlot(0, n).m + fanSlot(n - 1, n).m).toBe(n);
    }
  });
});
