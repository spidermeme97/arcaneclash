// Sistema del corpo a corpo (src/gameplay/melee): intenti → colpi a cono sui bersagli veri (TargetRegistry +
// CombatSystem), jab con le mani (annulla la carica, assorbe lo Strappo del pugno che torna), armi, scatto.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus } from '../src/kernel/events';
import { ServiceRegistry, type ServiceKey } from '../src/kernel/services';
import { ContentRegistry } from '../src/kernel/registry';
import { GameLoop } from '../src/kernel/loop';
import { S, type GameContext, type GameEvents } from '../src/game/context';
import { weaponSchema, type WeaponDefinition } from '../src/sdk';
import { TargetRegistry, type Hit } from '../src/gameplay/targets';
import { CombatSystem } from '../src/gameplay/combat';
import { MeleeSystem } from '../src/gameplay/melee/melee';
import { emptyFrame, type InputEvent } from '../src/systems/input/intents';
import { VIGOR_DASH_COST } from '../src/combat';

const weaponFiles = import.meta.glob('../content/weapons/*.ts', { eager: true, import: 'default' });

function setup() {
  const services = new ServiceRegistry();
  const events = new EventBus<GameEvents>();
  const weapons = new ContentRegistry<WeaponDefinition>('arma', weaponSchema as never);
  for (const w of Object.values(weaponFiles)) weapons.register(w);
  const game = {
    services,
    events,
    loop: new GameLoop(),
    content: { weapons, spells: { get: () => undefined, list: () => [] } },
    settings: { get: () => ({ reduceFlashes: false }) },
  } as unknown as GameContext;
  const player = {
    id: 'local',
    spawned: true,
    position: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    character: null,
    inputMode: 'kbm',
    view: 'first',
    addTrauma: () => {},
    canDash: () => true,
  };
  const noop = () => {};
  const mode = { id: 'sandbox' };
  /** stub parziale di un servizio (il sistema usa solo i membri indicati) */
  const reg = <T>(key: ServiceKey<T>, v: unknown) => services.register(key, v as T);
  reg(S.modes, { current: mode });
  reg(S.player, player);
  const modifiers: Array<(c: unknown) => number> = [];
  reg(S.spells, { casterId: 'local', enabled: true, charge: () => 0, addPowerModifier: (fn: (c: unknown) => number) => modifiers.push(fn) });
  reg(S.input, { gameplayEnabled: true });
  const targets = new TargetRegistry();
  reg(S.targets, targets);
  const combat = new CombatSystem(game);
  reg(S.combat, combat);
  const messages: string[] = [];
  reg(S.hud, { message: (m: string) => messages.push(m) });
  reg(S.audio, { play: noop });
  reg(S.vfx, { burst: noop, shockwave: noop, flashLight: noop });
  reg(S.render, { flash: noop, camera: new THREE.PerspectiveCamera() });
  reg(S.physics, { raycast: () => null });
  reg(S.pieces, { explode: () => 0 });
  const melee = new MeleeSystem(game);
  melee.connect();

  /** bersaglio fermo in (x, z) con vita nel combattimento */
  const dummy = (id: string, x: number, z: number) => {
    combat.ensure(id, { maxHp: 200 });
    const hits: Hit[] = [];
    targets.add({
      id,
      authoritative: true,
      radius: 0.4,
      halfHeight: 0.9,
      center: (out) => out.set(x, 0.9, z),
      warded: () => false,
      onHit: (h) => {
        hits.push(h);
        combat.hit(id, h);
      },
    });
    return hits;
  };
  /** un frame con questi intenti, poi `s` secondi di passi fissi */
  const frame = (evs: InputEvent[], s = 0) => {
    const f = emptyFrame();
    f.events.push(...evs);
    melee.handleInput(f, 1 / 60);
    for (let t = 0; t < s; t += 1 / 60) melee.fixedUpdate(1 / 60);
    return f.events;
  };
  const press: InputEvent = { type: 'action', id: 'melee', phase: 'begin' };
  return { melee, combat, player, mode, events, messages, modifiers, dummy, frame, press };
}

describe('MeleeSystem', () => {
  it('parte a mani nude; il tasto colpisce il bersaglio davanti e non quello dietro', () => {
    const r = setup();
    expect(r.melee.weapon?.id).toBe('bare-hands');
    const front = r.dummy('front', 0, -1.6);
    const back = r.dummy('back', 0, 1.6);
    r.frame([r.press], 0.4);
    expect(front).toHaveLength(1);
    expect(back).toHaveLength(0);
    expect(r.combat.get('front')!.hp).toBe(200 - r.melee.weapon!.light.damage);
    // spinta in avanti (−z) e un po' in su
    expect(front[0]!.knockback.z).toBeLessThan(0);
    expect(front[0]!.knockback.y).toBeGreaterThan(0);
    expect(r.melee.vigor.value).toBeLessThan(100);
  });

  it('fuori portata o nel menu non colpisce (nel duello sì: il colpo viaggia in rete)', () => {
    const r = setup();
    const far = r.dummy('far', 0, -4);
    r.frame([r.press], 0.4);
    expect(far).toHaveLength(0);
    r.mode.id = 'menu';
    const near = r.dummy('near', 0, -1.2);
    r.frame([r.press], 0.4);
    expect(near).toHaveLength(0);
  });

  it('la combo completa fa l\'Eco sul terzo colpo (quattro colpi sul bersaglio)', () => {
    const r = setup();
    const hits = r.dummy('d', 0, -1.5);
    for (let i = 0; i < 3; i++) r.frame([r.press], 0.6);
    expect(hits).toHaveLength(4);
    expect(new Set(hits.map((h) => h.castId)).size).toBe(4);
    expect(hits[3]!.castId.endsWith('-eco')).toBe(true);
  });

  it('jab: colpisce, annulla la carica del pugno e assorbe lo Strappo del pugno che torna indietro', () => {
    const r = setup();
    const hits = r.dummy('d', 0, -1.5);
    const after = r.frame([{ type: 'gesture', id: 'jab', hand: 'main', strength: 1 }], 0.3);
    expect(after).toContainEqual({ type: 'cast', phase: 'cancel', source: 'hands', hand: 'main' });
    expect(hits).toHaveLength(1);
    const pulled = r.frame([{ type: 'gesture', id: 'pull', hand: 'main', strength: 1 }]);
    expect(pulled.some((e) => e.type === 'gesture')).toBe(false);
    // molto dopo, uno Strappo vero resta
    for (let i = 0; i < 60; i++) r.frame([]);
    const real = r.frame([{ type: 'gesture', id: 'pull', hand: 'main', strength: 1 }]);
    expect(real.some((e) => e.type === 'gesture' && e.id === 'pull')).toBe(true);
  });

  it('B cambia arma nell\'ordine dei dati; la Lama del Vuoto toglie uno scudo al contatto', () => {
    const r = setup();
    r.frame([{ type: 'action', id: 'weapon-next', phase: 'begin' }]);
    expect(r.melee.weapon?.id).toBe('void-blade');
    r.dummy('d', 0, -2.2);
    r.combat.applyAura('d', { id: 'ward', kind: 'absorb', duration: 10, value: 50 }, 'enemy');
    r.frame([r.press], 0.4);
    expect(r.combat.get('d')!.auras.some((a) => a.kind === 'absorb')).toBe(false);
    expect(r.combat.get('d')!.hp).toBe(200 - r.melee.weapon!.light.damage);
    r.frame([{ type: 'action', id: 'weapon-next', phase: 'begin' }]);
    r.frame([{ type: 'action', id: 'weapon-next', phase: 'begin' }]);
    r.frame([{ type: 'action', id: 'weapon-next', phase: 'begin' }]);
    expect(r.melee.weapon?.id).toBe('bare-hands');
  });

  it('la Catena del Pellegrino arriva dove i pugni non arrivano', () => {
    const r = setup();
    const hits = r.dummy('d', 0, -3.8);
    r.frame([r.press], 0.5);
    expect(hits).toHaveLength(0);
    r.frame([{ type: 'action', id: 'weapon-next', phase: 'begin' }]);
    r.frame([{ type: 'action', id: 'weapon-next', phase: 'begin' }]);
    expect(r.melee.weapon?.id).toBe('pilgrim-chain');
    r.frame([r.press], 0.8);
    expect(hits).toHaveLength(1);
  });

  it('lo scatto costa vigore e senza vigore non parte', () => {
    const r = setup();
    const player = r.player as { canDash: () => boolean };
    expect(player.canDash()).toBe(true);
    r.events.emit('player.dash', { slide: false });
    expect(r.melee.vigor.value).toBe(100 - VIGOR_DASH_COST);
    r.melee.vigor.value = VIGOR_DASH_COST - 1;
    expect(player.canDash()).toBe(false);
  });
});
