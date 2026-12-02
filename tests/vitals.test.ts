// Logica pura del HUD di combattimento: vignetta, mana basso, enfasi dei colpi, combo pronte.
import { describe, expect, it } from 'vitest';
import { iconSvg } from '../src/systems/ui/icons';
import { HitEmphasis, LOW_HP, isLowMana, lowHealthVignette, auraTone, AURA_ICON } from '../src/systems/ui/vitals';
import { ComboTracker } from '../src/gameplay/combos';
import { AURA_KINDS } from '../src/combat/types';

describe('vignetta della vita bassa', () => {
  it('nascosta sopra la soglia e a zero, sempre più forte e veloce scendendo', () => {
    expect(lowHealthVignette(1).opacity).toBe(0);
    expect(lowHealthVignette(LOW_HP).opacity).toBe(0);
    expect(lowHealthVignette(0).opacity).toBe(0);
    const a = lowHealthVignette(0.3);
    const b = lowHealthVignette(0.05);
    expect(a.opacity).toBeGreaterThan(0);
    expect(b.opacity).toBeGreaterThan(a.opacity);
    expect(b.hz).toBeGreaterThan(a.hz);
    expect(b.opacity).toBeLessThan(1);
  });
});

describe('mana e aure', () => {
  it('mana basso sotto il 25%', () => {
    expect(isLowMana(0.2)).toBe(true);
    expect(isLowMana(0.3)).toBe(false);
  });
  it('ogni tipo di aura ha un\'icona e un tono', () => {
    for (const k of AURA_KINDS) {
      expect(iconSvg(AURA_ICON[k] ?? '')).toBeTruthy();
      expect(['buff', 'debuff']).toContain(auraTone(k));
    }
    expect(auraTone('absorb')).toBe('buff');
    expect(auraTone('dot')).toBe('debuff');
  });
});

describe('enfasi dei colpi grossi', () => {
  it('nessun colpo grosso finché non c’è una media, poi solo quelli ben sopra la media', () => {
    const e = new HitEmphasis();
    expect(e.observe(100)).toBe(false);
    for (let i = 0; i < 5; i++) expect(e.observe(10)).toBe(false);
    expect(e.observe(12)).toBe(false);
    expect(e.observe(40)).toBe(true);
  });
  it('si adatta a chi colpisce sempre forte', () => {
    const e = new HitEmphasis();
    for (let i = 0; i < 10; i++) e.observe(30);
    expect(e.observe(35)).toBe(false);
    expect(e.observe(60)).toBe(true);
  });
});

describe('combo pronte (bagliore sulla barra)', () => {
  const rules = [{ id: 'combo-steam', first: 'frost', then: 'fireball', windowS: 1.8, radius: 6 }];
  it('il secondo incantesimo si illumina finché la finestra è aperta', () => {
    const c = new ComboTracker();
    expect(c.primes('fireball', 0, rules)).toBe(false);
    c.record('frost', { x: 0, y: 0, z: 0 }, 0, rules);
    expect(c.primes('fireball', 1, rules)).toBe(true);
    expect(c.primes('frost', 1, rules)).toBe(false);
    expect(c.primes('fireball', 2, rules)).toBe(false);
  });
  it('dopo la combo non è più pronta', () => {
    const c = new ComboTracker();
    c.record('frost', { x: 0, y: 0, z: 0 }, 0, rules);
    c.record('fireball', { x: 0, y: 0, z: 0 }, 0.5, rules);
    expect(c.primes('fireball', 0.6, rules)).toBe(false);
  });
});
