// Classi (loadout): schema dei contenuti, filtro degli incantesimi, modificatori puri.
import { describe, expect, it } from 'vitest';
import { playerClassSchema, spellSchema, type PlayerClassDefinition, type SpellDefinition } from '../src/sdk';
import { classAllows, classMaxHp, classPower, createCombatant, regenHp, setMaxHp, MAX_HP } from '../src/combat';
import { allowedSpells, resolveClass, DEFAULT_CLASS } from '../src/gameplay/classes/classes';
import { SpellSystem } from '../src/gameplay/spells/runtime';
import type { GameContext } from '../src/game/context';
import type { EffectRegistry } from '../src/gameplay/effects/registry';

const rawClasses = import.meta.glob('../content/classes/*.ts', { eager: true, import: 'default' });
const rawSpells = import.meta.glob('../content/spells/*.ts', { eager: true, import: 'default' });
const classes: PlayerClassDefinition[] = Object.values(rawClasses).map((c) => playerClassSchema.parse(c));
const spells: SpellDefinition[] = Object.values(rawSpells).map((s) => spellSchema.parse(s));
const spellIds = new Set(spells.map((s) => s.id));

describe('classi: contenuti', () => {
  it.each(Object.entries(rawClasses))('%s è valida', (_p, c) => {
    const r = playerClassSchema.safeParse(c);
    expect(r.success, JSON.stringify(!r.success && r.error.issues)).toBe(true);
  });

  it('ci sono Libera (predefinita), Tiratore, Lottatore e Custode', () => {
    expect(classes.map((c) => c.id).sort()).toEqual(['brawler', 'free', 'marksman', 'warden']);
    expect(resolveClass(classes, DEFAULT_CLASS).spells).toBe('all');
  });

  it('gli incantesimi delle classi esistono tutti', () => {
    for (const c of classes) if (c.spells !== 'all') for (const id of c.spells) expect(spellIds.has(id), `${c.id}: ${id}`).toBe(true);
  });

  it('id sconosciuto → classe predefinita', () => {
    expect(resolveClass(classes, 'non-esiste').id).toBe(DEFAULT_CLASS);
    expect(resolveClass([], 'marksman').id).toBe(DEFAULT_CLASS);
  });

  it('i modificatori mancanti prendono i valori neutri', () => {
    const c = playerClassSchema.parse({ id: 'x', name: { it: 'x', en: 'x' }, description: { it: '', en: '' }, spells: 'all' });
    expect(c.modifiers).toEqual({ maxHp: 1, power: 1, regen: 0 });
  });

  it('lo schema rifiuta numeri fuori misura', () => {
    const bad = { id: 'x', name: { it: 'x', en: 'x' }, description: { it: '', en: '' }, spells: 'all', modifiers: { power: 9 } };
    expect(playerClassSchema.safeParse(bad).success).toBe(false);
  });

  it('carattere delle classi: Tiratore più potente, Lottatore più vita, Custode rigenera', () => {
    const by = (id: string) => resolveClass(classes, id).modifiers;
    expect(by('marksman').power).toBeGreaterThan(1);
    expect(by('brawler').maxHp).toBeGreaterThan(by('marksman').maxHp);
    expect(by('warden').regen).toBeGreaterThan(0);
    expect(resolveClass(classes, 'warden').spells).toContain('ward');
  });
});

describe('classi: filtro degli incantesimi', () => {
  const fakeGame = { content: { spells: { list: () => spells } } } as unknown as GameContext;

  it('available() e spellForGesture rispettano il filtro impostato da fuori', () => {
    const sys = new SpellSystem(fakeGame, {} as EffectRegistry);
    const all = sys.available().map((s) => s.id);
    const marks = allowedSpells(resolveClass(classes, 'marksman'));
    sys.spellFilter = (s) => classAllows(marks, s.id);
    const list = sys.available().map((s) => s.id);
    expect(list.length).toBeLessThan(all.length);
    expect(list.every((id) => classAllows(marks, id))).toBe(true);
    expect(list).toContain('fireball');
    expect(list).not.toContain('tornado');
    // i gesti seguono la classe: l'arco (a due mani) sì, il vento (spinta) no
    expect(sys.spellForGesture('bow')?.id).toBe('arc');
    expect(sys.spellForGesture('thrust')).toBeNull();
    sys.spellFilter = null;
    expect(sys.available().map((s) => s.id)).toEqual(all);
  });

  it('Libera = tutti', () => {
    const free = allowedSpells(resolveClass(classes, 'free'));
    expect(free).toBe('all');
    for (const id of spellIds) expect(classAllows(free, id)).toBe(true);
  });
});

describe('classi: modificatori (regole pure)', () => {
  it('vita massima e potenza dentro i limiti', () => {
    expect(classMaxHp({ maxHp: 1.4, power: 1, regen: 0 })).toBe(Math.round(MAX_HP * 1.4));
    expect(classMaxHp({ maxHp: 50, power: 1, regen: 0 })).toBe(MAX_HP * 2);
    expect(classPower({ maxHp: 1, power: 1.25, regen: 0 })).toBe(1.25);
    expect(classPower({ maxHp: 1, power: 0, regen: 0 })).toBe(0.5);
  });

  it('cambiare la vita massima tiene la stessa frazione', () => {
    const c = createCombatant('local');
    c.hp = 50;
    setMaxHp(c, 140);
    expect(c.maxHp).toBe(140);
    expect(c.hp).toBe(70);
  });

  it('un combattente a terra resta a terra', () => {
    const c = createCombatant('local');
    c.hp = 0;
    c.alive = false;
    setMaxHp(c, 150);
    expect(c.hp).toBe(0);
  });

  it('rigenerazione: sale fino al massimo, mai da morti', () => {
    const c = createCombatant('local');
    c.hp = 90;
    expect(regenHp(c, { maxHp: 1, power: 1, regen: 2 }, 1)).toBe(2);
    regenHp(c, { maxHp: 1, power: 1, regen: 2 }, 100);
    expect(c.hp).toBe(c.maxHp);
    c.alive = false;
    c.hp = 10;
    expect(regenHp(c, { maxHp: 1, power: 1, regen: 2 }, 1)).toBe(0);
  });
});
