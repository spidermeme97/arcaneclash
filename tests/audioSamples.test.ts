import { describe, expect, it } from 'vitest';
import { pickVariant, SAMPLE_BANK, sampleFiles } from '../src/adapters/audio/samples';
import { existsSync } from 'node:fs';

describe('banca dei campioni', () => {
  it('ogni file citato esiste in public/sfx', () => {
    for (const f of sampleFiles()) expect(existsSync(`public/sfx/${f}`), f).toBe(true);
  });
  it('variante e pitch restano nei limiti', () => {
    const s = SAMPLE_BANK['debris']!;
    for (const r of [0, 0.5, 0.999]) {
      const v = pickVariant(s, r, r);
      expect(s.files).toContain(v.file);
      expect(v.rate).toBeGreaterThanOrEqual(s.pitch * (1 - s.jitter) - 1e-9);
      expect(v.rate).toBeLessThanOrEqual(s.pitch * (1 + s.jitter) + 1e-9);
    }
  });
});
