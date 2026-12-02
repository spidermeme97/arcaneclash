import { describe, expect, it } from 'vitest';
import { NO_VOW, VOW_POWER_MAX, vowForbids, vowPower } from '../src/combat';
import { vowSchema } from '../src/sdk';

describe('Patti', () => {
  it('nessun patto non cambia niente', () => {
    expect(vowPower(NO_VOW, 0)).toBe(1);
    expect(vowForbids(NO_VOW, 'shield')).toBe(false);
  });
  it('pazienza premia l’attesa e punisce la fretta', () => {
    const v = { forbids: [], power: 1, patience: { waitS: 3, mult: 1.55, penalty: 0.85 } };
    expect(vowPower(v, 4)).toBeCloseTo(1.55);
    expect(vowPower(v, 1)).toBeCloseTo(0.85);
  });
  it('il guadagno ha un tetto', () => {
    expect(vowPower({ forbids: ['shield'], power: 1.6, patience: { waitS: 1, mult: 1.6, penalty: 1 } }, 5)).toBe(VOW_POWER_MAX);
  });
  it('i patti dei contenuti sono validi', async () => {
    const mods = import.meta.glob('../content/vows/*.ts', { eager: true, import: 'default' });
    const list = Object.values(mods).map((m) => vowSchema.parse(m));
    expect(list.length).toBeGreaterThanOrEqual(4);
    expect(list.find((v) => v.id === 'broken-wall')?.forbids).toContain('shield');
  });
});
