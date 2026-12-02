// Aure: applicazione (rinnovo, stack, ritorni decrescenti), rimozione e domande di stato.
// Regola di WoC: la stessa aura dallo stesso lanciatore SI SOSTITUISCE, non si somma;
// un'aura `unique` si sostituisce anche tra lanciatori diversi.
import type { Aura, AuraKind, AuraRemoveReason, AuraSpec, Combatant, EventSink, School } from './types';
import { isControl } from './types';
import { DR_FACTORS, DR_RESET_S, MAX_SLOW } from './rules';

export interface ApplyAuraResult {
  /** l'aura risultante (null se il bersaglio era immune o morto) */
  aura: Aura | null;
  immune: boolean;
}

/** Fattore di durata dei ritorni decrescenti per un controllo applicato ora (e avanza il livello). */
export function drFactor(c: Combatant, kind: AuraKind, now: number, advance = true): number {
  if (!isControl(kind)) return 1;
  const st = c.dr[kind];
  if (now >= st.resetAt) st.level = 0;
  const f = DR_FACTORS[Math.min(st.level, DR_FACTORS.length - 1)]!;
  if (advance) {
    st.level = Math.min(st.level + 1, DR_FACTORS.length - 1);
    st.resetAt = now + DR_RESET_S;
  }
  return f;
}

function findAura(c: Combatant, id: string, sourceId: string, unique: boolean): number {
  for (let i = 0; i < c.auras.length; i++) {
    const a = c.auras[i]!;
    if (a.id === id && (unique || a.sourceId === sourceId)) return i;
  }
  return -1;
}

/**
 * Applica un'aura. `now` è il tempo del combattimento (per i ritorni decrescenti).
 * Rinnovo: durata piena, +1 stack fino a maxStacks. Al massimo degli stack con `atMaxStacks`
 * l'aura si consuma e applica quella (es. tre colpi di Gelo → Congelato).
 */
export function applyAura(c: Combatant, spec: AuraSpec, sourceId: string, spellId: string, now: number, out: EventSink): ApplyAuraResult {
  if (!c.alive || spec.duration <= 0) return { aura: null, immune: false };
  let duration = spec.duration;
  if (isControl(spec.kind)) {
    // un controllo già attivo dallo stesso lanciatore si rinnova senza far salire i ritorni decrescenti
    const live = findAura(c, spec.id, sourceId, !!spec.unique);
    const f = live >= 0 ? 1 : drFactor(c, spec.kind, now);
    if (f <= 0) {
      out.push({ type: 'aura.immune', targetId: c.id, auraId: spec.id, kind: spec.kind });
      return { aura: null, immune: true };
    }
    duration *= f;
  }
  const maxStacks = Math.max(1, spec.maxStacks ?? 1);
  const i = findAura(c, spec.id, sourceId, !!spec.unique);
  if (i >= 0) {
    const a = c.auras[i]!;
    a.sourceId = sourceId;
    a.spellId = spellId;
    a.duration = duration;
    a.remaining = duration;
    a.value = spec.value;
    a.stacks = Math.min(maxStacks, a.stacks + 1);
    out.push({ type: 'aura.applied', targetId: c.id, sourceId, auraId: a.id, kind: a.kind, stacks: a.stacks, duration, refreshed: true });
    if (a.stacks >= maxStacks && a.atMaxStacks) {
      const next = a.atMaxStacks;
      removeAuraAt(c, i, 'consumed', out);
      return applyAura(c, next, sourceId, spellId, now, out);
    }
    return { aura: a, immune: false };
  }
  const tick = spec.tickInterval ?? 1;
  const a: Aura = {
    id: spec.id,
    kind: spec.kind,
    sourceId,
    school: spec.school ?? 'arcane',
    duration,
    remaining: duration,
    value: spec.value,
    stacks: 1,
    maxStacks,
    tickInterval: tick,
    tickTimer: tick,
    vsSchool: spec.vsSchool ?? null,
    breakOnDamage: spec.breakOnDamage ?? 0,
    atMaxStacks: spec.atMaxStacks ?? null,
    spellId,
  };
  c.auras.push(a);
  out.push({ type: 'aura.applied', targetId: c.id, sourceId, auraId: a.id, kind: a.kind, stacks: 1, duration, refreshed: false });
  if (maxStacks <= 1 && a.atMaxStacks) {
    removeAuraAt(c, c.auras.length - 1, 'consumed', out);
    return applyAura(c, spec.atMaxStacks!, sourceId, spellId, now, out);
  }
  return { aura: a, immune: false };
}

export function removeAuraAt(c: Combatant, index: number, reason: AuraRemoveReason, out: EventSink): void {
  const a = c.auras[index];
  if (!a) return;
  c.auras.splice(index, 1);
  out.push({ type: 'aura.removed', targetId: c.id, auraId: a.id, kind: a.kind, reason });
}

/** Toglie tutte le aure di un tipo (o tutte se `kind` è null). Ritorna quante. */
export function removeAuras(c: Combatant, kind: AuraKind | null, reason: AuraRemoveReason, out: EventSink): number {
  let n = 0;
  for (let i = c.auras.length - 1; i >= 0; i--) {
    if (kind === null || c.auras[i]!.kind === kind) {
      removeAuraAt(c, i, reason, out);
      n++;
    }
  }
  return n;
}

export function hasAura(c: Combatant, kind: AuraKind): boolean {
  for (const a of c.auras) if (a.kind === kind) return true;
  return false;
}

export function auraById(c: Combatant, id: string): Aura | null {
  for (const a of c.auras) if (a.id === id) return a;
  return null;
}

export const isStunned = (c: Combatant): boolean => hasAura(c, 'stun');
export const isRooted = (c: Combatant): boolean => hasAura(c, 'root') || hasAura(c, 'stun');
export const isSilenced = (c: Combatant): boolean => hasAura(c, 'silence');

/**
 * Moltiplicatore di velocità di movimento. Come nei MMO classici conta solo il rallentamento PIÙ forte
 * (due rallentamenti non si sommano), mentre le accelerazioni si sommano.
 */
export function moveSpeedMult(c: Combatant): number {
  if (isRooted(c)) return 0;
  let slow = 0;
  let haste = 0;
  for (const a of c.auras) {
    if (a.kind === 'slow') slow = Math.max(slow, a.value * a.stacks);
    else if (a.kind === 'haste') haste += a.value * a.stacks;
  }
  return Math.max(0, (1 - Math.min(MAX_SLOW, slow)) * (1 + haste));
}

/** Moltiplicatore del danno subito da una scuola (aure `vulnerable`). */
export function damageTakenMult(c: Combatant, school: School): number {
  let m = 1;
  for (const a of c.auras) {
    if (a.kind === 'vulnerable' && (a.vsSchool === null || a.vsSchool === school)) m += a.value * a.stacks;
  }
  return m;
}

/** Moltiplicatore della rigenerazione del mana (aure `manaRegen`). */
export function manaRegenMult(c: Combatant): number {
  let m = 1;
  for (const a of c.auras) if (a.kind === 'manaRegen') m += a.value * a.stacks;
  return Math.max(0, m);
}
