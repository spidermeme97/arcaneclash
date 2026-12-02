// Grimorio: le magie che porti in partita (principali + secondarie) con un budget di punti.
// Regole pure: niente contenuti, niente DOM. Le magie arrivano come {id, cost}; chi chiama decide quali sono scegliibili.
import { GRIMOIRE_BUDGET, GRIMOIRE_MAIN, GRIMOIRE_SIDE } from './rules';

export interface Grimoire {
  main: string[];
  side: string[];
}

export interface GrimoireSpell {
  id: string;
  /** punti (1-3) */
  cost: number;
}

export interface GrimoireLimits {
  main: number;
  side: number;
  budget: number;
}

export const GRIMOIRE_LIMITS: Readonly<GrimoireLimits> = { main: GRIMOIRE_MAIN, side: GRIMOIRE_SIDE, budget: GRIMOIRE_BUDGET };

/** Tutte le magie del grimorio in ordine: prima le principali, poi le secondarie. */
export const grimoireSpells = (g: Grimoire): string[] => [...g.main, ...g.side];

/** Punti spesi (le magie sconosciute non contano). */
export function grimoireCost(g: Grimoire, pool: readonly GrimoireSpell[]): number {
  let total = 0;
  for (const id of grimoireSpells(g)) total += pool.find((s) => s.id === id)?.cost ?? 0;
  return total;
}

/**
 * Rende valido un grimorio qualunque (salvato, vecchio, di un'altra versione): toglie doppioni e magie
 * sconosciute, rispetta i posti e il budget (si scartano le ultime aggiunte). Non riempie i posti vuoti.
 */
export function normalizeGrimoire(g: Partial<Grimoire> | null | undefined, pool: readonly GrimoireSpell[], limits: GrimoireLimits = GRIMOIRE_LIMITS): Grimoire {
  const seen = new Set<string>();
  const out: Grimoire = { main: [], side: [] };
  let spent = 0;
  const take = (ids: readonly string[] | undefined, into: string[], max: number) => {
    for (const id of ids ?? []) {
      if (into.length >= max || seen.has(id)) continue;
      const s = pool.find((x) => x.id === id);
      if (!s || spent + s.cost > limits.budget) continue;
      seen.add(id);
      spent += s.cost;
      into.push(id);
    }
  };
  take(g?.main, out.main, limits.main);
  take(g?.side, out.side, limits.side);
  return out;
}

export type GrimoireToggle = { ok: true; grimoire: Grimoire } | { ok: false; reason: 'full' | 'budget' | 'unknown' };

/**
 * Tocca una magia nella lista: se c'è la toglie, altrimenti la aggiunge nel primo posto libero
 * (prima le principali, poi le secondarie) se i punti bastano.
 */
export function toggleGrimoire(g: Grimoire, id: string, pool: readonly GrimoireSpell[], limits: GrimoireLimits = GRIMOIRE_LIMITS): GrimoireToggle {
  if (g.main.includes(id) || g.side.includes(id)) {
    return { ok: true, grimoire: { main: g.main.filter((x) => x !== id), side: g.side.filter((x) => x !== id) } };
  }
  const s = pool.find((x) => x.id === id);
  if (!s) return { ok: false, reason: 'unknown' };
  if (grimoireCost(g, pool) + s.cost > limits.budget) return { ok: false, reason: 'budget' };
  if (g.main.length < limits.main) return { ok: true, grimoire: { main: [...g.main, id], side: [...g.side] } };
  if (g.side.length < limits.side) return { ok: true, grimoire: { main: [...g.main], side: [...g.side, id] } };
  return { ok: false, reason: 'full' };
}

/** Sposta una magia tra principali e secondarie (scambiandola con l'ultima dell'altro gruppo se è pieno). */
export function swapGrimoireGroup(g: Grimoire, id: string, limits: GrimoireLimits = GRIMOIRE_LIMITS): Grimoire {
  const inMain = g.main.includes(id);
  const from = inMain ? g.main : g.side;
  if (!from.includes(id)) return g;
  const to = inMain ? g.side : g.main;
  const max = inMain ? limits.side : limits.main;
  const nextFrom = from.filter((x) => x !== id);
  const nextTo = [...to];
  if (nextTo.length >= max) nextFrom.push(nextTo.pop()!);
  nextTo.push(id);
  return inMain ? { main: nextFrom, side: nextTo } : { main: nextTo, side: nextFrom };
}

/** Indice di ordinamento di una magia nel grimorio (-1 = non c'è). */
export function grimoireIndex(g: Grimoire, id: string): number {
  const i = g.main.indexOf(id);
  if (i >= 0) return i;
  const j = g.side.indexOf(id);
  return j >= 0 ? g.main.length + j : -1;
}

/**
 * Riempie un grimorio a partire da una lista di preferenze (es. le magie di una vecchia classe),
 * poi con le magie più economiche finché ci sono posti e punti.
 */
export function grimoireFrom(prefs: readonly string[], pool: readonly GrimoireSpell[], limits: GrimoireLimits = GRIMOIRE_LIMITS): Grimoire {
  let g: Grimoire = { main: [], side: [] };
  const cheap = [...pool].sort((a, b) => a.cost - b.cost || a.id.localeCompare(b.id)).map((s) => s.id);
  for (const id of [...prefs, ...cheap]) {
    const r = toggleGrimoire(g, id, pool, limits);
    if (r.ok && r.grimoire.main.length + r.grimoire.side.length > g.main.length + g.side.length) g = r.grimoire;
  }
  return g;
}
