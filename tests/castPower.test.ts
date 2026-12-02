// Potenza dei lanci: un moltiplicatore per castId, deciso dai modificatori di SpellSystem e applicato
// da CombatSystem.hit (un punto solo per colpo perfetto, intonazione, classi, difficoltà dei bot).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CombatSystem } from '../src/gameplay/combat';
import type { GameContext } from '../src/game/context';
import { EventBus } from '../src/kernel/events';

function game(): GameContext {
  return { events: new EventBus(), content: { spells: { get: () => undefined } } } as unknown as GameContext;
}
const hit = (castId: string, damage: number) => ({ castId, spellId: 'x', casterId: 'a', damage, knockback: new THREE.Vector3(), slowSeconds: 0, point: new THREE.Vector3() });

describe('potenza dei lanci', () => {
  it('moltiplica il danno di tutti i colpi di quel lancio, e solo di quello', () => {
    const c = new CombatSystem(game());
    c.ensure('b', { maxHp: 100 });
    c.setCastPower('forte', 1.5);
    c.hit('b', hit('forte', 20));
    expect(c.get('b')!.hp).toBe(70);
    c.hit('b', hit('normale', 20));
    expect(c.get('b')!.hp).toBe(50);
  });

  it('dimentica le potenze dei lanci vecchi', () => {
    const c = new CombatSystem(game());
    c.setCastPower('x', 2);
    expect(c.powerOf('x')).toBe(2);
    for (let i = 0; i < 60 * 45; i++) c.fixedUpdate(1 / 60);
    expect(c.powerOf('x')).toBe(1);
  });
});
