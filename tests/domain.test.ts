// Santuario e Cerchio Minimo: regole pure (Risonanza, attivazione, durata, colpo garantito, esaurimento,
// scontro deterministico, Cerchio Minimo) e il servizio di gioco che le collega a lanci e combattimento.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  activateCircle,
  activateDomain,
  applyBurnout,
  checkCast,
  checkCircle,
  checkDomain,
  circleSlowAura,
  clashCast,
  clashShare,
  collapseOnDeath,
  createCombatant,
  createDomainState,
  gainResonance,
  inCircle,
  inDomain,
  shieldedFromSureHit,
  stepDomains,
  sureHitDamage,
  sureHitOn,
  takeSureHit,
  applyAura,
  DEFAULT_RULES,
  DOMAIN_BURNOUT_S,
  DOMAIN_DURATION_S,
  DOMAIN_RADIUS,
  DOMAIN_RES_PER_DEALT,
  DOMAIN_SURE_HIT_DAMAGE,
  DOMAIN_SURE_HIT_GAP_S,
  MINIMAL_CIRCLE_COOLDOWN_S,
  MINIMAL_CIRCLE_RADIUS,
  MINIMAL_CIRCLE_S,
  type CombatEvent,
  type DomainClash,
  type DomainEvent,
  type DomainState,
} from '../src/combat';
import { EventBus } from '../src/kernel/events';
import { ServiceRegistry } from '../src/kernel/services';
import { S, type GameContext, type GameEvents } from '../src/game/context';
import { CombatSystem } from '../src/gameplay/combat';
import { TargetRegistry, type Hit, type Target } from '../src/gameplay/targets';
import { DomainSystem } from '../src/gameplay/domain/domains';

const DT = 0.05;

function full(id: string): DomainState {
  const st = createDomainState(id);
  st.resonance = 1;
  return st;
}

function run(states: DomainState[], clashes: DomainClash[], seconds: number, out: DomainEvent[]): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) stepDomains(states, clashes, DT, out);
}

describe('Risonanza', () => {
  it('si carica infliggendo e subendo danno, si ferma a 1 e avvisa una volta sola', () => {
    const st = createDomainState('a');
    const out: DomainEvent[] = [];
    gainResonance(st, 'dealt', 40, out);
    expect(st.resonance).toBeCloseTo(40 * DOMAIN_RES_PER_DEALT);
    gainResonance(st, 'taken', 40, out);
    expect(st.resonance).toBeGreaterThan(40 * DOMAIN_RES_PER_DEALT * 2);
    for (let i = 0; i < 20; i++) gainResonance(st, 'dealt', 30, out);
    expect(st.resonance).toBe(1);
    expect(out.filter((e) => e.type === 'domain.ready')).toHaveLength(1);
  });

  it('non si carica durante il proprio santuario né durante l\'esaurimento', () => {
    const st = full('a');
    const out: DomainEvent[] = [];
    activateDomain(st, 0, 0, 0, out);
    run([st], [], 2, out);
    const r = st.resonance;
    gainResonance(st, 'dealt', 100, out);
    expect(st.resonance).toBe(r);
    run([st], [], DOMAIN_DURATION_S, out);
    expect(st.phase).toBe('burnout');
    gainResonance(st, 'dealt', 100, out);
    expect(st.resonance).toBe(0);
  });
});

describe('attivazione e durata', () => {
  it('serve la barra piena, fuori dall\'esaurimento, vivi e non silenziati', () => {
    const c = createCombatant('a');
    const st = createDomainState('a');
    expect(checkDomain(st, c)).toBe('resonance');
    st.resonance = 1;
    expect(checkDomain(st, c)).toBeNull();
    applyAura(c, { id: 'mute', kind: 'silence', duration: 2, value: 0 }, 'b', 'x', 0, []);
    expect(checkDomain(st, c)).toBe('silenced');
    c.alive = false;
    expect(checkDomain(st, c)).toBe('dead');
    st.phase = 'burnout';
    expect(checkDomain(st, null)).toBe('burnout');
  });

  it('zona fissa attorno al punto di attivazione per 8 s; la Risonanza cala come carburante', () => {
    const st = full('a');
    const out: DomainEvent[] = [];
    activateDomain(st, 10, 0, -5, out);
    expect(out).toEqual([{ type: 'domain.activated', id: 'a' }]);
    expect(checkDomain(st, null)).toBe('active');
    expect(inDomain(st, 10, 1, -5)).toBe(true);
    expect(inDomain(st, 10 + DOMAIN_RADIUS - 0.5, 0, -5)).toBe(true);
    expect(inDomain(st, 10 + DOMAIN_RADIUS + 0.5, 0, -5)).toBe(false);
    run([st], [], DOMAIN_DURATION_S / 2, out);
    expect(st.resonance).toBeCloseTo(0.5, 1);
    run([st], [], DOMAIN_DURATION_S / 2 - 0.2, out);
    expect(st.phase).toBe('active');
    run([st], [], 0.3, out);
    expect(st.phase).toBe('burnout');
    expect(out.find((e) => e.type === 'domain.ended')).toEqual({ type: 'domain.ended', id: 'a', reason: 'expired', burnout: DOMAIN_BURNOUT_S });
    expect(inDomain(st, 10, 1, -5)).toBe(false);
  });
});

describe('colpo garantito', () => {
  it('scatta a ogni lancio del proprietario, al massimo uno ogni DOMAIN_SURE_HIT_GAP_S', () => {
    const st = full('a');
    const out: DomainEvent[] = [];
    expect(takeSureHit(st)).toBe(false);
    activateDomain(st, 0, 0, 0, out);
    expect(takeSureHit(st)).toBe(true);
    expect(takeSureHit(st)).toBe(false);
    run([st], [], DOMAIN_SURE_HIT_GAP_S + DT, out);
    expect(takeSureHit(st)).toBe(true);
  });

  it('danno base × potenza del lancio', () => {
    expect(sureHitDamage(1)).toBe(DOMAIN_SURE_HIT_DAMAGE);
    expect(sureHitDamage(1.5)).toBeCloseTo(DOMAIN_SURE_HIT_DAMAGE * 1.5);
    expect(sureHitDamage(-1)).toBe(0);
  });
});

describe('esaurimento', () => {
  it('silenzio per tutta la durata anche con i ritorni decrescenti al massimo, e non li consuma', () => {
    const c = createCombatant('a');
    c.dr.silence.level = 3;
    c.dr.silence.resetAt = 100;
    const ev: CombatEvent[] = [];
    applyBurnout(c, DOMAIN_BURNOUT_S, 1, ev);
    expect(c.auras[0]).toMatchObject({ kind: 'silence', remaining: DOMAIN_BURNOUT_S, id: 'domain-burnout' });
    expect(c.dr.silence).toEqual({ level: 3, resetAt: 100 });
    expect(checkCast(c, { id: 'fireball', mana: 0, cooldown: 0 }, 1, DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'silenced' });
    expect(ev.some((e) => e.type === 'aura.applied' && e.kind === 'silence')).toBe(true);
  });

  it('dopo l\'esaurimento il mago torna pronto (ma con la Risonanza da ricaricare)', () => {
    const st = full('a');
    const out: DomainEvent[] = [];
    activateDomain(st, 0, 0, 0, out);
    run([st], [], DOMAIN_DURATION_S + DOMAIN_BURNOUT_S + 0.1, out);
    expect(st.phase).toBe('idle');
    expect(out.some((e) => e.type === 'domain.recovered')).toBe(true);
    expect(checkDomain(st, null)).toBe('resonance');
  });
});

describe('scontro tra santuari', () => {
  function duel(lateBy: number, castsA = 0, castsB = 0) {
    const a = full('a');
    const b = full('b');
    const clashes: DomainClash[] = [];
    const out: DomainEvent[] = [];
    activateDomain(a, 0, 0, 0, out);
    run([a, b], clashes, lateBy, out);
    activateDomain(b, DOMAIN_RADIUS, 0, 0, out);
    stepDomains([a, b], clashes, DT, out);
    for (let i = 0; i < 40; i++) {
      if (i < castsA) clashCast(a, 1);
      if (i < castsB) clashCast(b, 1);
      stepDomains([a, b], clashes, DT, out);
    }
    run([a, b], clashes, 5, out);
    return { a, b, out, clashes };
  }

  it('due zone sovrapposte avviano lo scontro e il colpo garantito si sospende', () => {
    const a = full('a');
    const b = full('b');
    const clashes: DomainClash[] = [];
    const out: DomainEvent[] = [];
    activateDomain(a, 0, 0, 0, out);
    activateDomain(b, DOMAIN_RADIUS * 1.5, 0, 0, out);
    stepDomains([a, b], clashes, DT, out);
    expect(out.some((e) => e.type === 'clash.started')).toBe(true);
    expect(clashes).toHaveLength(1);
    expect(sureHitOn(a)).toBe(false);
    expect(takeSureHit(a)).toBe(false);
    expect(clashShare(a) + clashShare(b)).toBeCloseTo(1);
  });

  it('zone lontane non si scontrano', () => {
    const a = full('a');
    const b = full('b');
    const clashes: DomainClash[] = [];
    const out: DomainEvent[] = [];
    activateDomain(a, 0, 0, 0, out);
    activateDomain(b, DOMAIN_RADIUS * 2.5, 0, 0, out);
    stepDomains([a, b], clashes, DT, out);
    expect(clashes).toHaveLength(0);
    expect(sureHitOn(a)).toBe(true);
  });

  it('chi ha più Risonanza residua (ha attivato dopo) vince; chi perde crolla con esaurimento doppio', () => {
    const { a, b, out } = duel(2);
    expect(out).toContainEqual({ type: 'clash.resolved', winner: 'b', loser: 'a' });
    expect(out).toContainEqual({ type: 'domain.ended', id: 'a', reason: 'clash-lost', burnout: DOMAIN_BURNOUT_S * 2 });
    expect(a.phase).toBe('burnout');
    expect(b.phase).toBe('active');
    expect(sureHitOn(b)).toBe(true);
  });

  it('chi lancia di più durante lo scontro può ribaltarlo', () => {
    const { out } = duel(1, 12, 0);
    expect(out).toContainEqual({ type: 'clash.resolved', winner: 'a', loser: 'b' });
  });

  it('è deterministico: stessi ingressi, stessi eventi', () => {
    const r1 = duel(1.3, 5, 3).out;
    const r2 = duel(1.3, 5, 3).out;
    expect(r1).toEqual(r2);
  });

  it('parità perfetta: crollano tutti e due', () => {
    const { a, b, out } = duel(0);
    expect(out).toContainEqual({ type: 'clash.resolved', winner: null, loser: null });
    expect(a.phase).toBe('burnout');
    expect(b.phase).toBe('burnout');
  });

  it('se un mago muore durante lo scontro, vince l\'altro', () => {
    const a = full('a');
    const b = full('b');
    const clashes: DomainClash[] = [];
    const out: DomainEvent[] = [];
    activateDomain(a, 0, 0, 0, out);
    activateDomain(b, 5, 0, 0, out);
    stepDomains([a, b], clashes, DT, out);
    collapseOnDeath(a, clashes, out);
    expect(out).toContainEqual({ type: 'clash.resolved', winner: 'b', loser: 'a' });
    expect(out).toContainEqual({ type: 'domain.ended', id: 'a', reason: 'death', burnout: 0 });
    expect(clashes).toHaveLength(0);
    expect(sureHitOn(b)).toBe(true);
  });
});

describe('Cerchio Minimo', () => {
  it('bolla a tempo con ricarica: protegge dal colpo garantito chi ci sta dentro', () => {
    const st = createDomainState('d');
    const out: DomainEvent[] = [];
    expect(checkCircle(st, createCombatant('d'))).toBeNull();
    activateCircle(st, 3, 1, 3, out);
    expect(checkCircle(st, null)).toBe('active');
    expect(inCircle(st, 3, 1, 3)).toBe(true);
    expect(shieldedFromSureHit([st], 3 + MINIMAL_CIRCLE_RADIUS * 0.8, 1, 3)).toBe(true);
    expect(shieldedFromSureHit([st], 3 + MINIMAL_CIRCLE_RADIUS * 1.2, 1, 3)).toBe(false);
    run([st], [], MINIMAL_CIRCLE_S + DT, out);
    expect(out).toContainEqual({ type: 'circle.ended', id: 'd' });
    expect(shieldedFromSureHit([st], 3, 1, 3)).toBe(false);
    expect(checkCircle(st, null)).toBe('cooldown');
    run([st], [], MINIMAL_CIRCLE_COOLDOWN_S - MINIMAL_CIRCLE_S, out);
    expect(checkCircle(st, null)).toBeNull();
  });

  it('rallenta molto chi lo usa', () => {
    const a = circleSlowAura();
    expect(a.kind).toBe('slow');
    expect(a.value).toBeGreaterThanOrEqual(0.7);
    expect(a.duration).toBe(MINIMAL_CIRCLE_S);
  });
});

// ───────── servizio di gioco ─────────

function rig() {
  const events = new EventBus<GameEvents>();
  const services = new ServiceRegistry();
  const game = { events, services, content: { spells: { get: () => undefined, list: () => [] } } } as unknown as GameContext;
  const combat = services.register(S.combat, new CombatSystem(game));
  const targets = services.register(S.targets, new TargetRegistry());
  const noop = () => {};
  services.register(S.spells, { casterId: 'local' } as never);
  services.register(S.hud, { message: noop } as never);
  services.register(S.audio, { play: noop } as never);
  services.register(S.vfx, { bolt: noop, burst: noop, shockwave: noop, flashLight: noop } as never);
  services.register(S.player, { spawned: false, position: new THREE.Vector3(), addTrauma: noop } as never);
  services.register(S.render, { scene: new THREE.Scene(), distort: () => {}, impact: () => {}, setZone: () => {}, flash: () => {} } as never);
  const domains = new DomainSystem(game);
  /** un bersaglio fermo in (x, 1, z), combattente con 100 di vita */
  const dummy = (id: string, x: number, z: number): Target => {
    combat.ensure(id);
    const t: Target = {
      id,
      authoritative: true,
      radius: 0.5,
      halfHeight: 1,
      center: (out) => out.set(x, 1, z),
      warded: () => true, // scudo alzato: il colpo garantito lo ignora
      onHit: (hit: Hit) => {
        combat.hit(id, hit);
      },
    };
    targets.add(t);
    return t;
  };
  const cast = (casterId: string, castId: string) => events.emit('spell.cast', { spellId: 'fireball', casterId, charge: 1, castId, point: null });
  return { events, combat, domains, dummy, cast };
}

describe('DomainSystem', () => {
  it('Risonanza dai colpi, colpo garantito su chi è nella zona (× potenza), Cerchio Minimo, esaurimento', () => {
    const { combat, domains, dummy, cast } = rig();
    combat.ensure('local');
    dummy('near', 4, 0);
    dummy('far', 30, 0);
    dummy('hidden', -4, 0);
    domains.ensure('local');
    expect(domains.tryActivate('local', { x: 0, y: 0, z: 0 })).toEqual({ ok: false, reason: 'resonance' });
    // la Risonanza si carica colpendo
    for (let i = 0; i < 10 && domains.resonance('local') < 1; i++) {
      combat.reset('far');
      combat.damageRaw('far', 40, 'local', 'x');
    }
    expect(domains.resonance('local')).toBe(1);
    combat.reset('far');
    expect(domains.tryActivate('local', { x: 0, y: 0, z: 0 })).toEqual({ ok: true });
    expect(domains.activeAt({ x: 3, y: 1, z: 0 })?.id).toBe('local');
    expect(domains.activeAt({ x: 40, y: 0, z: 0 })).toBeNull();
    // chi sta nel Cerchio Minimo è al sicuro (e il cerchio rallenta chi lo apre)
    expect(domains.tryMinimalCircle('hidden')).toEqual({ ok: true });
    expect(combat.moveSpeed('hidden')).toBeLessThan(0.3);
    cast('local', 'c1');
    expect(combat.get('near')!.hp).toBe(100 - DOMAIN_SURE_HIT_DAMAGE);
    expect(combat.get('far')!.hp).toBe(100);
    expect(combat.get('hidden')!.hp).toBe(100);
    // potenza del lancio ×2 (dopo la pausa minima tra due colpi garantiti)
    for (let i = 0; i < 10; i++) domains.fixedUpdate(DT);
    combat.setCastPower('c2', 2);
    cast('local', 'c2');
    expect(combat.get('near')!.hp).toBe(100 - DOMAIN_SURE_HIT_DAMAGE * 3);
    // i lanci degli altri non hanno colpo garantito
    for (let i = 0; i < 10; i++) domains.fixedUpdate(DT);
    cast('near', 'c3');
    expect(combat.get('far')!.hp).toBe(100);
    // fine del santuario: esaurimento (silenzio) per il proprietario
    for (let i = 0; i < Math.round(DOMAIN_DURATION_S / DT); i++) {
      combat.fixedUpdate(DT);
      domains.fixedUpdate(DT);
    }
    expect(domains.stateOf('local')?.phase).toBe('burnout');
    expect(combat.silenced('local')).toBe(true);
    expect(domains.tryActivate('local', { x: 0, y: 0, z: 0 })).toEqual({ ok: false, reason: 'burnout' });
    for (let i = 0; i < Math.round((DOMAIN_BURNOUT_S + 0.2) / DT); i++) {
      combat.fixedUpdate(DT);
      domains.fixedUpdate(DT);
    }
    expect(combat.silenced('local')).toBe(false);
    expect(domains.stateOf('local')?.phase).toBe('idle');
  });

  it('funziona per qualsiasi mago: un nemico apre il suo santuario e colpisce il giocatore', () => {
    const { combat, domains, dummy, cast } = rig();
    dummy('local', 2, 2);
    const st = domains.ensure('enemy:1');
    st.resonance = 1;
    combat.ensure('enemy:1');
    expect(domains.tryActivate('enemy:1', { x: 0, y: 0, z: 0 }).ok).toBe(true);
    cast('enemy:1', 'e1');
    expect(combat.get('local')!.hp).toBe(100 - DOMAIN_SURE_HIT_DAMAGE);
    // il giocatore colpito accumula Risonanza (per il contro-santuario)
    expect(domains.resonance('local')).toBeGreaterThan(0);
  });
});
