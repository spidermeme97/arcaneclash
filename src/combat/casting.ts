// Regole di lancio: controlli in un ordine FISSO, ognuno col suo motivo di rifiuto
// (come castAbility di WoC: prima si controlla tutto, solo dopo si spende).
//   morto → stordito → silenziato → ricarica/cariche → ricarica globale → mana
import type { Combatant, DeniedReason } from './types';
import { isSilenced, isStunned, manaRegenMult } from './auras';
import type { CombatRules } from './rules';
import { MANA_REGEN_DELAY, MANA_REGEN_DELAYED } from './rules';

/** Ciò che serve sapere di un incantesimo per decidere se si può lanciare. */
export interface CastCost {
  id: string;
  /** mana spesi al lancio */
  mana: number;
  /** secondi di ricarica (con le cariche: tempo per ricaricarne una) */
  cooldown: number;
  /** usi immagazzinati (1 = classico) */
  charges?: number;
  /** fuori dalla ricarica globale (es. Scudo, combo) */
  offGcd?: boolean;
}

export type CastCheck = { ok: true } | { ok: false; reason: DeniedReason; /** secondi a quando sarà pronto (ricarica/GCD) */ wait: number };

const OK: CastCheck = { ok: true };

function chargeState(c: Combatant, spell: CastCost, now: number) {
  const max = Math.max(1, spell.charges ?? 1);
  let st = c.charges.get(spell.id);
  if (!st) {
    st = { count: max, nextAt: Infinity };
    c.charges.set(spell.id, st);
  }
  // ricarica una carica alla volta
  while (st.count < max && now >= st.nextAt) {
    st.count++;
    st.nextAt = st.count < max ? st.nextAt + spell.cooldown : Infinity;
  }
  return st;
}

/** Secondi alla fine della ricarica (0 = pronto). Con le cariche: 0 se ce n'è almeno una. */
export function cooldownRemaining(c: Combatant, spell: CastCost, now: number): number {
  if ((spell.charges ?? 1) > 1) {
    const st = chargeState(c, spell, now);
    return st.count > 0 ? 0 : Math.max(0, st.nextAt - now);
  }
  return Math.max(0, (c.cooldowns.get(spell.id) ?? 0) - now);
}

/** Cariche disponibili (per il badge sulla barra); 1 per gli incantesimi senza cariche se pronti. */
export function chargesAvailable(c: Combatant, spell: CastCost, now: number): number {
  if ((spell.charges ?? 1) > 1) return chargeState(c, spell, now).count;
  return cooldownRemaining(c, spell, now) > 0 ? 0 : 1;
}

export function checkCast(c: Combatant, spell: CastCost, now: number, rules: CombatRules): CastCheck {
  if (!c.alive) return { ok: false, reason: 'dead', wait: Infinity };
  if (isStunned(c)) return { ok: false, reason: 'stunned', wait: 0 };
  if (isSilenced(c)) return { ok: false, reason: 'silenced', wait: 0 };
  const cd = cooldownRemaining(c, spell, now);
  if (cd > 0) return { ok: false, reason: 'cooldown', wait: cd };
  if (!spell.offGcd && rules.gcd > 0 && now < c.gcdUntil) return { ok: false, reason: 'gcd', wait: c.gcdUntil - now };
  if (rules.mana && spell.mana > 0 && c.mana < spell.mana) return { ok: false, reason: 'mana', wait: 0 };
  return OK;
}

/** Spende ciò che il lancio costa. Va chiamata solo dopo un checkCast riuscito. */
export function commitCast(c: Combatant, spell: CastCost, now: number, rules: CombatRules, armCooldown = true): void {
  if (rules.mana && spell.mana > 0) spendMana(c, spell.mana);
  if (!spell.offGcd && rules.gcd > 0) c.gcdUntil = now + rules.gcd;
  if (armCooldown) startCooldown(c, spell, now);
}

/** Fa partire la ricarica (o consuma una carica). Separata: i canalizzati ricaricano a fine canale. */
export function startCooldown(c: Combatant, spell: CastCost, now: number, seconds = spell.cooldown): void {
  if ((spell.charges ?? 1) > 1) {
    const st = chargeState(c, spell, now);
    if (st.count > 0) st.count--;
    if (st.nextAt === Infinity) st.nextAt = now + spell.cooldown;
    return;
  }
  c.cooldowns.set(spell.id, Math.max(c.cooldowns.get(spell.id) ?? 0, now + seconds));
}

/** Spende mana (se basta). Ritorna false se non basta: niente viene speso. */
export function spendMana(c: Combatant, amount: number): boolean {
  if (amount <= 0) return true;
  if (c.mana < amount) return false;
  c.mana -= amount;
  c.sinceManaSpend = 0;
  return true;
}

/** Rigenerazione del mana per `dt` secondi (piena solo dopo il ritardo dall'ultima spesa). */
export function regenMana(c: Combatant, dt: number): void {
  c.sinceManaSpend += dt;
  if (!c.alive || c.mana >= c.maxMana) return;
  const rate = c.manaRegen * manaRegenMult(c) * (c.sinceManaSpend < MANA_REGEN_DELAY ? MANA_REGEN_DELAYED : 1);
  c.mana = Math.min(c.maxMana, c.mana + rate * dt);
}
