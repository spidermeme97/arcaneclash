// Pipeline del danno e della cura: OGNI colpo passa dagli stessi passi, nello stesso ordine
// (come dealDamage/applyHeal di WoC):
//   morto? → modificatori del bersaglio (vulnerabilità per scuola) → assorbimento (scudi)
//   → vita → rottura delle aure fragili (congelamento) → morte → eventi.
import type { Combatant, DamageInput, DamageResult, EventSink } from './types';
import { damageTakenMult, removeAuraAt, removeAuras } from './auras';

const NO_DAMAGE: DamageResult = { dealt: 0, absorbed: 0, killed: false };

export function dealDamage(target: Combatant, hit: DamageInput, out: EventSink): DamageResult {
  if (!target.alive || !(hit.amount > 0)) return NO_DAMAGE;
  let amount = hit.amount;
  let absorbed = 0;
  if (!hit.raw) {
    amount *= damageTakenMult(target, hit.school);
    // scudi assorbenti: il più vecchio per primo; uno scudo svuotato si consuma
    for (let i = 0; i < target.auras.length && amount > 0; ) {
      const a = target.auras[i]!;
      if (a.kind !== 'absorb') {
        i++;
        continue;
      }
      const take = Math.min(a.value, amount);
      a.value -= take;
      amount -= take;
      absorbed += take;
      if (a.value <= 1e-6) removeAuraAt(target, i, 'consumed', out);
      else i++;
    }
  }
  amount = Math.round(amount);
  absorbed = Math.round(absorbed);
  const dealt = Math.min(target.hp, amount);
  target.hp -= dealt;
  // un colpo diretto abbastanza forte rompe le aure fragili (es. il ghiaccio del congelamento)
  if (!hit.periodic) {
    for (let i = target.auras.length - 1; i >= 0; i--) {
      const a = target.auras[i]!;
      if (a.breakOnDamage > 0 && amount >= a.breakOnDamage) removeAuraAt(target, i, 'broken', out);
    }
  }
  const killed = target.hp <= 0;
  out.push({
    type: 'damage',
    targetId: target.id,
    sourceId: hit.sourceId,
    spellId: hit.spellId,
    school: hit.school,
    amount: dealt,
    absorbed,
    periodic: !!hit.periodic,
    hp: target.hp,
    killed,
  });
  if (killed) {
    target.hp = 0;
    target.alive = false;
    removeAuras(target, null, 'death', out);
    out.push({ type: 'death', targetId: target.id, sourceId: hit.sourceId });
  }
  return { dealt, absorbed, killed };
}

export function applyHeal(target: Combatant, amount: number, sourceId: string, spellId: string, periodic: boolean, out: EventSink): number {
  if (!target.alive || !(amount > 0)) return 0;
  const healed = Math.min(target.maxHp - target.hp, Math.round(amount));
  target.hp += healed;
  out.push({ type: 'heal', targetId: target.id, sourceId, spellId, amount: healed, periodic, hp: target.hp });
  return healed;
}
