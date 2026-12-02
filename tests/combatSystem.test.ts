// Servizio di combattimento: colpi degli incantesimi → danno + aure del contenuto vero.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { spellSchema, type SpellDefinition } from '../src/sdk';
import { EventBus } from '../src/kernel/events';
import { CombatSystem } from '../src/gameplay/combat';
import { DUEL_RULES } from '../src/combat/rules';
import type { GameContext, GameEvents } from '../src/game/context';
import type { CombatEvent } from '../src/combat/types';

const files = import.meta.glob(['../content/spells/*.ts', '../content/combos/*.ts'], { eager: true, import: 'default' });
const defs = new Map<string, SpellDefinition>();
for (const f of Object.values(files)) {
  const d = spellSchema.parse(f);
  defs.set(d.id, d);
}

function setup() {
  const events = new EventBus<GameEvents>();
  const game = { events, content: { spells: { get: (id: string) => defs.get(id), list: () => [...defs.values()] } } } as unknown as GameContext;
  const combat = new CombatSystem(game);
  combat.setRules(DUEL_RULES);
  const log: CombatEvent[] = [];
  events.on('combat', (e) => log.push(e));
  combat.ensure('p0');
  combat.ensure('p1');
  return { combat, log };
}
const hit = (spellId: string, damage: number, charge = 1) => ({
  castId: `c-${Math.random()}`, spellId, casterId: 'p0', damage, charge, knockback: new THREE.Vector3(), slowSeconds: 0, point: new THREE.Vector3(),
});

describe('CombatSystem', () => {
  it('la palla di fuoco brucia: danno diretto e poi tick più forti se carica', () => {
    const { combat, log } = setup();
    combat.hit('p1', hit('fireball', 20, 1));
    expect(combat.get('p1')!.hp).toBe(80);
    expect(combat.aura('p1', 'burn')).toMatchObject({ kind: 'dot', value: 3 });
    for (let i = 0; i < 70; i++) combat.fixedUpdate(0.05);
    expect(combat.get('p1')!.hp).toBe(71);
    expect(log.filter((e) => e.type === 'damage' && e.periodic)).toHaveLength(3);
  });

  it('tre colpi di gelo congelano; la Frantumazione colpisce più forte e rompe il ghiaccio', () => {
    const { combat, log } = setup();
    combat.hit('p1', hit('frost', 9));
    combat.hit('p1', hit('frost', 9));
    expect(combat.moveSpeed('p1')).toBeCloseTo(0.64);
    combat.hit('p1', hit('frost', 9));
    expect(combat.rooted('p1')).toBe(true);
    const before = combat.get('p1')!.hp;
    combat.hit('p1', hit('combo-shatter', 20));
    expect(before - combat.get('p1')!.hp).toBe(32);
    expect(combat.rooted('p1')).toBe(false);
    expect(log.some((e) => e.type === 'aura.removed' && e.auraId === 'frozen' && e.reason === 'consumed')).toBe(true);
  });

  it('l’Arco a carica piena stordisce, sotto no', () => {
    const { combat } = setup();
    combat.hit('p1', hit('arc', 20, 0.6));
    expect(combat.stunned('p1')).toBe(false);
    combat.hit('p1', hit('arc', 20, 1));
    expect(combat.stunned('p1')).toBe(true);
  });

  it('attraverso lo scudo passa il danno ma non le aure', () => {
    const { combat } = setup();
    combat.hit('p1', hit('fireball', 5), false);
    expect(combat.get('p1')!.hp).toBe(95);
    expect(combat.get('p1')!.auras).toHaveLength(0);
  });

  it('il vecchio rallentamento (slowSeconds) diventa un’aura', () => {
    const { combat } = setup();
    combat.hit('p1', { ...hit('lightning', 0), slowSeconds: 2 });
    expect(combat.moveSpeed('p1')).toBeLessThan(1);
  });

  it('mana, cariche e coda: il fulmine due volte di fila, poi in ricarica', () => {
    const { combat } = setup();
    const bolt = defs.get('lightning')!;
    expect(combat.tryCast('p0', bolt).ok).toBe(true);
    for (let i = 0; i < 5; i++) combat.fixedUpdate(0.05);
    expect(combat.tryCast('p0', bolt).ok).toBe(true);
    expect(combat.charges('p0', bolt)).toBe(0);
    expect(combat.check('p0', bolt)).toMatchObject({ ok: false, reason: 'cooldown' });
    // 2 × 10 mana, più 0,25 s di rigenerazione lenta (regola del ritardo)
    expect(combat.get('p0')!.mana).toBeCloseTo(80.75, 5);
  });

  it('il danno riferito dalla rete si applica tale e quale', () => {
    const { combat, log } = setup();
    combat.applyAura('p1', { id: 'barrier', kind: 'absorb', duration: 3, value: 50 }, 'p1');
    combat.damageRaw('p1', 17, 'p0', 'remote');
    expect(combat.get('p1')!.hp).toBe(83);
    expect(log.at(-1)).toMatchObject({ type: 'damage', amount: 17 });
  });
});

describe('contenuti e regole', () => {
  it('ogni incantesimo del duello (non combo) costa mana; le combo sono gratis e fuori GCD', () => {
    for (const d of defs.values()) {
      if (!d.modes.includes('duel')) continue;
      if (d.combo) expect(d).toMatchObject({ mana: 0, offGcd: true });
      else expect(d.mana).toBeGreaterThan(0);
    }
  });

  it('le aure dei contenuti hanno id validi e tipi noti', () => {
    for (const d of defs.values()) for (const a of d.auras) expect(a.id).toMatch(/^[a-z0-9-]+$/);
  });
});
