import { describe, expect, it } from 'vitest';
import {
  GRIMOIRE_LIMITS, grimoireCost, grimoireFrom, grimoireIndex, grimoireSpells, normalizeGrimoire, swapGrimoireGroup, toggleGrimoire,
  type GrimoireSpell,
} from '../src/combat';

const pool: GrimoireSpell[] = [
  { id: 'a', cost: 1 }, { id: 'b', cost: 2 }, { id: 'c', cost: 2 }, { id: 'd', cost: 3 },
  { id: 'e', cost: 1 }, { id: 'f', cost: 3 }, { id: 'g', cost: 2 }, { id: 'h', cost: 1 },
];

describe('grimorio', () => {
  it('aggiunge prima nelle principali, poi nelle secondarie', () => {
    let g = { main: [] as string[], side: [] as string[] };
    for (const id of ['a', 'b', 'c', 'e', 'h']) {
      const r = toggleGrimoire(g, id, pool);
      expect(r.ok).toBe(true);
      if (r.ok) g = r.grimoire;
    }
    expect(g).toEqual({ main: ['a', 'b', 'c', 'e'], side: ['h'] });
    expect(grimoireCost(g, pool)).toBe(7);
    expect(grimoireSpells(g)).toEqual(['a', 'b', 'c', 'e', 'h']);
    expect(grimoireIndex(g, 'h')).toBe(4);
    expect(grimoireIndex(g, 'zz')).toBe(-1);
  });

  it('rispetta il budget e i posti', () => {
    const g = { main: ['d', 'f', 'b', 'c'], side: [] };
    expect(toggleGrimoire(g, 'a', pool)).toEqual({ ok: false, reason: 'budget' });
    const full = { main: ['a', 'e', 'h', 'b'], side: ['c', 'g'] };
    expect(grimoireCost(full, pool)).toBe(9);
    expect(toggleGrimoire(full, 'a', pool)).toMatchObject({ ok: true, grimoire: { main: ['e', 'h', 'b'] } });
    expect(toggleGrimoire(full, 'zz', pool)).toEqual({ ok: false, reason: 'unknown' });
  });

  it('pieno: niente altre magie', () => {
    const g = { main: ['a', 'e', 'h', 'b'], side: ['c', 'g'] };
    const pool2 = pool.map((s) => ({ ...s, cost: 1 }));
    expect(toggleGrimoire(g, 'd', pool2)).toEqual({ ok: false, reason: 'full' });
  });

  it('normalizza grimori salvati: doppioni, sconosciute, budget, posti', () => {
    const g = normalizeGrimoire({ main: ['d', 'd', 'zz', 'f', 'b'], side: ['f', 'a', 'e', 'h'] }, pool);
    expect(g.main).toEqual(['d', 'f', 'b']);
    expect(g.side).toEqual(['a', 'e']);
    expect(normalizeGrimoire({ main: ['d', 'f', 'b', 'c', 'a'], side: ['e'] }, pool)).toEqual({ main: ['d', 'f', 'b', 'c'], side: [] });
    expect(grimoireCost(g, pool)).toBeLessThanOrEqual(GRIMOIRE_LIMITS.budget);
    expect(normalizeGrimoire(null, pool)).toEqual({ main: [], side: [] });
  });

  it('sposta tra principali e secondarie', () => {
    const g = { main: ['a', 'b', 'c', 'e'], side: ['h'] };
    expect(swapGrimoireGroup(g, 'h')).toEqual({ main: ['a', 'b', 'c', 'h'], side: ['e'] });
    expect(swapGrimoireGroup(g, 'a')).toEqual({ main: ['b', 'c', 'e'], side: ['h', 'a'] });
  });

  it('riempie da una lista di preferenze entro i punti', () => {
    const g = grimoireFrom(['d', 'f', 'b'], pool);
    expect(g.main.slice(0, 3)).toEqual(['d', 'f', 'b']);
    expect(grimoireCost(g, pool)).toBeLessThanOrEqual(GRIMOIRE_LIMITS.budget);
    expect(grimoireSpells(g).length).toBeGreaterThanOrEqual(4);
  });
});
