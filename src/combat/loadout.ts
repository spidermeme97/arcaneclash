// Classi (loadout): regole pure dei modificatori. Le classi sono dati (content/classes, schema in sdk.ts);
// qui c'è solo come i loro numeri cambiano vita, potenza e rigenerazione di un combattente.
import type { Combatant } from './types';
import { CLASS_MAX_HP_MULT, CLASS_MAX_REGEN, CLASS_POWER_MULT, MAX_HP } from './rules';

export interface ClassModifiers {
  /** moltiplicatore della vita massima (1 = normale) */
  maxHp: number;
  /** moltiplicatore della potenza degli incantesimi (1 = normale) */
  power: number;
  /** vita rigenerata al secondo (0 = nessuna) */
  regen: number;
}

export const NEUTRAL_MODIFIERS: Readonly<ClassModifiers> = { maxHp: 1, power: 1, regen: 0 };

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Vita massima della classe (intera, dentro i limiti). */
export function classMaxHp(m: ClassModifiers, base = MAX_HP): number {
  return Math.round(base * clamp(m.maxHp, CLASS_MAX_HP_MULT[0], CLASS_MAX_HP_MULT[1]));
}

/** Potenza degli incantesimi della classe (dentro i limiti). */
export function classPower(m: ClassModifiers): number {
  return clamp(m.power, CLASS_POWER_MULT[0], CLASS_POWER_MULT[1]);
}

/** L'incantesimo `id` è nella lista della classe ('all' = tutti). */
export function classAllows(spells: 'all' | ReadonlySet<string>, id: string): boolean {
  return spells === 'all' || spells.has(id);
}

/**
 * Cambia la vita massima tenendo la stessa frazione di vita (un cambio di classe non cura né ferisce).
 * Un combattente a terra resta a terra.
 */
export function setMaxHp(c: Combatant, maxHp: number): void {
  if (maxHp <= 0 || c.maxHp === maxHp) return;
  const frac = c.maxHp > 0 ? c.hp / c.maxHp : 1;
  c.maxHp = maxHp;
  c.hp = c.alive ? Math.max(1, Math.min(maxHp, Math.round(frac * maxHp * 100) / 100)) : 0;
}

/** Rigenerazione della vita per `dt` secondi; ritorna la vita recuperata. Niente rigenerazione da morti. */
export function regenHp(c: Combatant, m: ClassModifiers, dt: number): number {
  const rate = clamp(m.regen, 0, CLASS_MAX_REGEN);
  if (rate <= 0 || !c.alive || c.hp >= c.maxHp || dt <= 0) return 0;
  const before = c.hp;
  c.hp = Math.min(c.maxHp, c.hp + rate * dt);
  return c.hp - before;
}
