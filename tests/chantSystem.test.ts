// Sistema dell'Intonazione nel gioco (src/gameplay/chant): consuma solo intenti, potenzia solo il prossimo
// lancio LOCALE e si spezza quando il giocatore subisce danno. Servizi finti: niente three né DOM.
import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/kernel/events';
import { ServiceRegistry } from '../src/kernel/services';
import { S, type GameContext, type GameEvents } from '../src/game/context';
import { ChantSystem } from '../src/gameplay/chant/chant';
import { emptyFrame } from '../src/systems/input/intents';
import type { CastPowerContext } from '../src/gameplay/spells/runtime';
import type { FrameContext } from '../src/kernel/loop';

function setup() {
  const events = new EventBus<GameEvents>();
  const services = new ServiceRegistry();
  const mods: Array<(c: CastPowerContext) => number> = [];
  const frame = emptyFrame();
  const combat = { time: 0 };
  const messages: string[] = [];
  const meterStub = { show: () => {}, set: () => {}, el: { classList: { toggle: () => {} } } };
  services.register(S.spells, { casterId: 'local', addPowerModifier: (fn: (c: CastPowerContext) => number) => (mods.push(fn), () => {}) } as never);
  services.register(S.modes, { current: { id: 'sandbox' } } as never);
  services.register(S.player, { spawned: true } as never);
  services.register(S.input, { gameplayEnabled: true, frame } as never);
  services.register(S.combat, combat as never);
  services.register(S.hud, { message: (m: string) => messages.push(m), meters: { get: () => meterStub } } as never);
  services.register(S.audio, { play: () => {} } as never);
  const game = { events, services } as unknown as GameContext;
  const chant = new ChantSystem(game);
  chant.install();
  const ctx = {} as FrameContext;
  /** un frame con questi intenti al tempo `t` (s) */
  const step = (t: number, ...ev: typeof frame.events) => {
    combat.time = t;
    frame.events.length = 0;
    frame.events.push(...ev);
    chant.update(ctx);
  };
  const cast = (local = true) => mods.reduce((m, f) => m * f({ spell: {} as never, castId: 'c', casterId: local ? 'local' : 'enemy:1', charge: 1, local }), 1);
  return { chant, events, step, cast, messages };
}

describe('sistema Intonazione', () => {
  it('H tenuto → il prossimo lancio locale è più forte, il successivo no', () => {
    const { step, cast } = setup();
    step(0, { type: 'action', id: 'chant', phase: 'begin' });
    step(1.5, { type: 'action', id: 'chant', phase: 'end' });
    expect(cast(false)).toBe(1);
    expect(cast()).toBeCloseTo(1.4);
    expect(cast()).toBe(1);
  });

  it('segni dalle mani (intenti gesture) → livello 1', () => {
    const { step, cast } = setup();
    step(0, { type: 'gesture', id: 'sign-horns', hand: 'main', strength: 1 });
    step(0.4, { type: 'gesture', id: 'sign-release', hand: 'main', strength: 1 });
    step(0.8, { type: 'gesture', id: 'sign-wave', hand: 'main', strength: 1 });
    expect(cast()).toBeCloseTo(1.2);
  });

  it('danno al giocatore spezza l’intonazione; il danno agli altri no', () => {
    const { step, cast, events } = setup();
    step(0, { type: 'action', id: 'chant', phase: 'begin' });
    step(1.5, { type: 'action', id: 'chant', phase: 'end' });
    const hit = { type: 'damage' as const, sourceId: 'enemy:1', spellId: 'fireball', school: 'fire' as const, amount: 10, absorbed: 0, periodic: false, hp: 80, killed: false };
    events.emit('combat', { ...hit, targetId: 'dummy' });
    expect(cast()).toBeCloseTo(1.4);
    step(2, { type: 'action', id: 'chant', phase: 'begin' });
    step(4, { type: 'action', id: 'chant', phase: 'end' });
    events.emit('combat', { ...hit, targetId: 'local' });
    expect(cast()).toBe(1);
  });

  it('vale anche nel duello (la potenza viaggia col lancio) ma non nel menu', () => {
    const { step, cast, chant } = setup();
    const services = (chant as unknown as { game: GameContext }).game.services;
    services.replace(S.modes, { current: { id: 'duel' } } as never);
    step(0, { type: 'action', id: 'chant', phase: 'begin' });
    step(3, { type: 'action', id: 'chant', phase: 'end' });
    expect(cast()).toBeGreaterThan(1);
    services.replace(S.modes, { current: { id: 'menu' } } as never);
    step(4, { type: 'action', id: 'chant', phase: 'begin' });
    step(7, { type: 'action', id: 'chant', phase: 'end' });
    expect(cast()).toBe(1);
  });
});
