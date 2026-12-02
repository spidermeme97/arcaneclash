// Un passo del combattente: aure (scadenza, tick dei dot/hot) e rigenerazione.
// Si chiama a passo fisso; tutto scala con dt, niente orologio di sistema.
import type { Combatant, EventSink } from './types';
import { removeAuraAt } from './auras';
import { applyHeal, dealDamage } from './damage';
import { regenMana } from './casting';

export function tickCombatant(c: Combatant, dt: number, out: EventSink): void {
  if (!c.alive) return;
  for (let i = c.auras.length - 1; i >= 0 && c.alive; i--) {
    const a = c.auras[i];
    if (!a) continue;
    if (a.kind === 'dot' || a.kind === 'hot') {
      a.tickTimer -= dt;
      // tick anche sull'ultimo istante (un dot di 3 s con tick da 1 s fa 3 tick)
      while (a.tickTimer <= 1e-6 && a.remaining > -1e-6 && c.alive) {
        a.tickTimer += a.tickInterval;
        const v = a.value * a.stacks;
        if (a.kind === 'dot') dealDamage(c, { amount: v, school: a.school, sourceId: a.sourceId, spellId: a.spellId, periodic: true }, out);
        else applyHeal(c, v, a.sourceId, a.spellId, true, out);
      }
      if (!c.alive) break;
    }
    a.remaining -= dt;
    if (a.remaining <= 1e-6) {
      const idx = c.auras.indexOf(a);
      if (idx >= 0) removeAuraAt(c, idx, 'expired', out);
    }
  }
  regenMana(c, dt);
}
