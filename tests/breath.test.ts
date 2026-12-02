import { describe, expect, it } from 'vitest';
import { BREATH_RULES, breathBegin, breathEnd, breathInterrupt, breathTick, createBreath, createCombatant } from '../src/combat';

describe('Respiro', () => {
  it('cura dopo il riscaldamento e spende mana', () => {
    const c = createCombatant('p');
    c.hp = 50;
    const s = createBreath();
    expect(breathBegin(s, 0)).toBe(true);
    expect(breathTick(s, c, 0.1, 0.1, true)).toBe('none');
    expect(c.hp).toBe(50);
    expect(breathTick(s, c, 1, BREATH_RULES.warmupS + 0.1, true)).toBe('start');
    expect(c.hp).toBeCloseTo(50 + BREATH_RULES.healPerS);
    expect(c.mana).toBeCloseTo(c.maxMana - BREATH_RULES.manaPerS);
    expect(breathEnd(s)).toBe('stop');
  });
  it('un colpo la spezza e la blocca', () => {
    const s = createBreath();
    breathBegin(s, 0);
    expect(breathInterrupt(s, 1)).toBe('broken');
    expect(breathBegin(s, 1.5)).toBe(false);
    expect(breathBegin(s, 1 + BREATH_RULES.lockoutS + 0.01)).toBe(true);
  });
  it('si ferma senza mana', () => {
    const c = createCombatant('p');
    c.hp = 10;
    c.mana = 0;
    const s = createBreath();
    breathBegin(s, 0);
    expect(breathTick(s, c, 0.1, 1, true)).toBe('empty');
    expect(s.holding).toBe(false);
  });
});
