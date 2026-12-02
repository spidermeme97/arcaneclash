// Respiro: regole pure. Tieni premuto per canalizzare: dopo `warmupS` cura `healPerS` al secondo spendendo
// `manaPerS` di mana (se il mana conta). Un colpo subito la interrompe e la blocca per `lockoutS`.
import { BREATH_RULES, type BreathRules } from './rules';
import type { Combatant } from './types';

export interface BreathState {
  holding: boolean;
  since: number;
  lockedUntil: number;
  /** sta curando adesso (oltre il riscaldamento) */
  flowing: boolean;
}

export type BreathChange = 'none' | 'start' | 'stop' | 'broken' | 'empty' | 'full';

export function createBreath(): BreathState {
  return { holding: false, since: 0, lockedUntil: 0, flowing: false };
}

export function breathBegin(s: BreathState, now: number): boolean {
  if (now < s.lockedUntil || s.holding) return false;
  s.holding = true;
  s.since = now;
  s.flowing = false;
  return true;
}

export function breathEnd(s: BreathState): BreathChange {
  if (!s.holding) return 'none';
  s.holding = false;
  s.flowing = false;
  return 'stop';
}

export function breathInterrupt(s: BreathState, now: number, rules: BreathRules = BREATH_RULES): BreathChange {
  s.lockedUntil = now + rules.lockoutS;
  if (!s.holding) return 'none';
  s.holding = false;
  s.flowing = false;
  return 'broken';
}

/** Avanza di `dt`: cura e spende mana. Ritorna cosa è cambiato. */
export function breathTick(s: BreathState, c: Combatant, dt: number, now: number, manaOn: boolean, rules: BreathRules = BREATH_RULES): BreathChange {
  if (!s.holding || !c.alive) return 'none';
  if (now - s.since < rules.warmupS) return 'none';
  if (c.hp >= c.maxHp) {
    s.holding = false;
    s.flowing = false;
    return 'full';
  }
  const cost = manaOn ? rules.manaPerS * dt : 0;
  if (cost > 0 && c.mana < cost) {
    s.holding = false;
    s.flowing = false;
    return 'empty';
  }
  c.mana -= cost;
  c.hp = Math.min(c.maxHp, c.hp + rules.healPerS * dt);
  const started = !s.flowing;
  s.flowing = true;
  return started ? 'start' : 'none';
}

/** 0..1: riscaldamento (per l'anello del pulsante / la barra) */
export function breathWarmup(s: BreathState, now: number, rules: BreathRules = BREATH_RULES): number {
  if (!s.holding) return 0;
  return Math.min(1, (now - s.since) / rules.warmupS);
}
