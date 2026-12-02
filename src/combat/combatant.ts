// Creazione e reset dei combattenti (giocatore, avversario, bot, manichini: stesse regole per tutti).
import type { Combatant } from './types';
import { MAX_HP, MAX_MANA, MANA_REGEN, MANA_REGEN_DELAY } from './rules';

export interface CombatantOptions {
  maxHp?: number;
  maxMana?: number;
  manaRegen?: number;
}

export function createCombatant(id: string, o: CombatantOptions = {}): Combatant {
  const maxHp = o.maxHp ?? MAX_HP;
  const maxMana = o.maxMana ?? MAX_MANA;
  return {
    id,
    hp: maxHp,
    maxHp,
    mana: maxMana,
    maxMana,
    manaRegen: o.manaRegen ?? MANA_REGEN,
    sinceManaSpend: MANA_REGEN_DELAY,
    alive: true,
    auras: [],
    cooldowns: new Map(),
    charges: new Map(),
    gcdUntil: 0,
    dr: {
      stun: { level: 0, resetAt: 0 },
      root: { level: 0, resetAt: 0 },
      silence: { level: 0, resetAt: 0 },
    },
  };
}

/**
 * Riporta il combattente a pieno (nuovo round). Le aure vengono tolte SENZA eventi:
 * chi chiama sa già che è un reset.
 */
export function resetCombatant(c: Combatant): void {
  c.hp = c.maxHp;
  c.mana = c.maxMana;
  c.sinceManaSpend = MANA_REGEN_DELAY;
  c.alive = true;
  c.auras.length = 0;
  c.cooldowns.clear();
  c.charges.clear();
  c.gcdUntil = 0;
  c.dr.stun.level = c.dr.root.level = c.dr.silence.level = 0;
  c.dr.stun.resetAt = c.dr.root.resetAt = c.dr.silence.resetAt = 0;
}

export function hpFraction(c: Combatant): number {
  return c.maxHp > 0 ? Math.max(0, Math.min(1, c.hp / c.maxHp)) : 0;
}

export function manaFraction(c: Combatant): number {
  return c.maxMana > 0 ? Math.max(0, Math.min(1, c.mana / c.maxMana)) : 0;
}
