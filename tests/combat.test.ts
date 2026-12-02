// Nucleo di combattimento: vita, mana, aure, ritorni decrescenti, regole di lancio.
import { describe, expect, it } from 'vitest';
import {
  type AuraSpec,
  type CastCost,
  type CombatEvent,
  DUEL_RULES,
  DEFAULT_RULES,
  MANA_REGEN,
  MANA_REGEN_DELAY,
  MANA_REGEN_DELAYED,
  applyAura,
  applyHeal,
  checkCast,
  chargesAvailable,
  commitCast,
  createCombatant,
  dealDamage,
  isRooted,
  moveSpeedMult,
  resetCombatant,
  startCooldown,
  tickCombatant,
} from '../src/combat';

const hit = (amount: number, school: 'fire' | 'frost' | 'storm' | 'arcane' = 'fire', periodic = false) => ({ amount, school, sourceId: 'p1', spellId: 'test', periodic });
const step = (c: ReturnType<typeof createCombatant>, seconds: number, out: CombatEvent[] = []) => {
  for (let t = 0; t < seconds - 1e-9; t += 0.05) tickCombatant(c, 0.05, out);
  return out;
};

describe('pipeline del danno', () => {
  it('toglie vita, emette l’evento e uccide a zero', () => {
    const c = createCombatant('p0');
    const out: CombatEvent[] = [];
    expect(dealDamage(c, hit(30), out).dealt).toBe(30);
    expect(c.hp).toBe(70);
    const r = dealDamage(c, hit(500), out);
    expect(r).toEqual({ dealt: 70, absorbed: 0, killed: true });
    expect(c.alive).toBe(false);
    expect(out.map((e) => e.type)).toEqual(['damage', 'damage', 'death']);
    // un morto non subisce altro
    expect(dealDamage(c, hit(5), out).dealt).toBe(0);
  });

  it('lo scudo assorbente si consuma prima della vita', () => {
    const c = createCombatant('p0');
    const out: CombatEvent[] = [];
    applyAura(c, { id: 'barrier', kind: 'absorb', duration: 5, value: 20 }, 'p0', 'ward', 0, out);
    const r = dealDamage(c, hit(15), out);
    expect(r).toMatchObject({ dealt: 0, absorbed: 15 });
    const r2 = dealDamage(c, hit(15), out);
    expect(r2).toMatchObject({ dealt: 10, absorbed: 5 });
    expect(c.auras).toHaveLength(0);
    expect(out.some((e) => e.type === 'aura.removed' && e.reason === 'consumed')).toBe(true);
  });

  it('vulnerabilità per scuola: solo la scuola indicata fa di più', () => {
    const c = createCombatant('p0');
    applyAura(c, { id: 'wet', kind: 'vulnerable', duration: 5, value: 0.5, vsSchool: 'storm' }, 'p1', 'x', 0, []);
    expect(dealDamage(c, hit(10, 'fire'), []).dealt).toBe(10);
    expect(dealDamage(c, hit(10, 'storm'), []).dealt).toBe(15);
  });

  it('il danno "raw" (riferito dalla vittima) salta scudi e modificatori', () => {
    const c = createCombatant('p0');
    applyAura(c, { id: 'barrier', kind: 'absorb', duration: 5, value: 50 }, 'p0', 'ward', 0, []);
    expect(dealDamage(c, { ...hit(12), raw: true }, []).dealt).toBe(12);
  });

  it('un colpo diretto forte rompe il congelamento; un tick di dot no', () => {
    const c = createCombatant('p0');
    applyAura(c, { id: 'frozen', kind: 'root', duration: 2, value: 0, breakOnDamage: 12 }, 'p1', 'frost', 0, []);
    dealDamage(c, hit(20, 'fire', true), []);
    expect(isRooted(c)).toBe(true);
    dealDamage(c, hit(8), []);
    expect(isRooted(c)).toBe(true);
    dealDamage(c, hit(12), []);
    expect(isRooted(c)).toBe(false);
  });

  it('la cura non supera la vita massima', () => {
    const c = createCombatant('p0');
    dealDamage(c, hit(10), []);
    expect(applyHeal(c, 50, 'p0', 'h', false, [])).toBe(10);
    expect(c.hp).toBe(100);
  });
});

describe('aure', () => {
  const burn: AuraSpec = { id: 'burn', kind: 'dot', duration: 3, value: 2, tickInterval: 1, school: 'fire' };

  it('un dot di 3 s con tick da 1 s fa esattamente 3 tick, poi scade', () => {
    const c = createCombatant('p0');
    applyAura(c, burn, 'p1', 'fireball', 0, []);
    const out = step(c, 3.2);
    const ticks = out.filter((e) => e.type === 'damage');
    expect(ticks).toHaveLength(3);
    expect(ticks.every((e) => e.type === 'damage' && e.periodic && e.amount === 2)).toBe(true);
    expect(c.hp).toBe(94);
    expect(c.auras).toHaveLength(0);
  });

  it('la stessa aura dallo stesso lanciatore si rinnova, non si somma', () => {
    const c = createCombatant('p0');
    applyAura(c, burn, 'p1', 'fireball', 0, []);
    step(c, 1.5);
    const out: CombatEvent[] = [];
    applyAura(c, burn, 'p1', 'fireball', 1.5, out);
    expect(c.auras).toHaveLength(1);
    expect(c.auras[0]!.remaining).toBe(3);
    expect(out[0]).toMatchObject({ type: 'aura.applied', refreshed: true });
    // da un altro lanciatore invece convive
    applyAura(c, burn, 'p2', 'fireball', 1.5, []);
    expect(c.auras).toHaveLength(2);
  });

  it('gli stack salgono fino al massimo e poi diventano un’altra aura (Gelo ×3 → Congelato)', () => {
    const c = createCombatant('p0');
    const chill: AuraSpec = { id: 'chill', kind: 'slow', duration: 3, value: 0.2, maxStacks: 3, atMaxStacks: { id: 'frozen', kind: 'root', duration: 1.5, value: 0 } };
    applyAura(c, chill, 'p1', 'frost', 0, []);
    expect(moveSpeedMult(c)).toBeCloseTo(0.8);
    applyAura(c, chill, 'p1', 'frost', 0.5, []);
    expect(moveSpeedMult(c)).toBeCloseTo(0.6);
    const out: CombatEvent[] = [];
    applyAura(c, chill, 'p1', 'frost', 1, out);
    expect(c.auras.map((a) => a.id)).toEqual(['frozen']);
    expect(moveSpeedMult(c)).toBe(0);
    expect(out.map((e) => e.type)).toEqual(['aura.applied', 'aura.removed', 'aura.applied']);
  });

  it('conta solo il rallentamento più forte; le accelerazioni si sommano', () => {
    const c = createCombatant('p0');
    applyAura(c, { id: 'a', kind: 'slow', duration: 5, value: 0.3 }, 'x', 'x', 0, []);
    applyAura(c, { id: 'b', kind: 'slow', duration: 5, value: 0.5 }, 'x', 'x', 0, []);
    expect(moveSpeedMult(c)).toBeCloseTo(0.5);
    applyAura(c, { id: 'h', kind: 'haste', duration: 5, value: 0.2 }, 'x', 'x', 0, []);
    expect(moveSpeedMult(c)).toBeCloseTo(0.6);
  });

  it('ritorni decrescenti sui controlli: piena, metà, un quarto, immune; poi si azzera', () => {
    const c = createCombatant('p0');
    const stun = (n: number): AuraSpec => ({ id: `stun${n}`, kind: 'stun', duration: 2, value: 0 });
    const durations: Array<number | null> = [];
    for (let i = 0; i < 4; i++) {
      const r = applyAura(c, stun(i), 'p1', 'arc', i * 0.1, []);
      durations.push(r.aura ? r.aura.duration : null);
    }
    expect(durations).toEqual([2, 1, 0.5, null]);
    c.auras.length = 0;
    expect(applyAura(c, stun(9), 'p1', 'arc', 20, []).aura?.duration).toBe(2);
  });

  it('alla morte le aure se ne vanno', () => {
    const c = createCombatant('p0');
    applyAura(c, burn, 'p1', 'fireball', 0, []);
    dealDamage(c, hit(200), []);
    expect(c.auras).toHaveLength(0);
  });
});

describe('regole di lancio', () => {
  const fireball: CastCost = { id: 'fireball', mana: 12, cooldown: 0.6 };

  it('ordine fisso dei controlli: morto, stordito, silenziato, ricarica, GCD, mana', () => {
    const c = createCombatant('p0');
    applyAura(c, { id: 's', kind: 'silence', duration: 1, value: 0 }, 'x', 'x', 0, []);
    applyAura(c, { id: 't', kind: 'stun', duration: 1, value: 0 }, 'x', 'x', 0, []);
    expect(checkCast(c, fireball, 0, DUEL_RULES)).toMatchObject({ ok: false, reason: 'stunned' });
    c.auras = c.auras.filter((a) => a.kind !== 'stun');
    expect(checkCast(c, fireball, 0, DUEL_RULES)).toMatchObject({ ok: false, reason: 'silenced' });
    c.auras.length = 0;
    commitCast(c, fireball, 0, DUEL_RULES);
    expect(checkCast(c, fireball, 0.1, DUEL_RULES)).toMatchObject({ ok: false, reason: 'cooldown' });
    expect(checkCast(c, { id: 'other', mana: 0, cooldown: 1 }, 0.1, DUEL_RULES)).toMatchObject({ ok: false, reason: 'gcd' });
    expect(checkCast(c, { id: 'ward', mana: 0, cooldown: 1, offGcd: true }, 0.1, DUEL_RULES)).toEqual({ ok: true });
    c.mana = 5;
    expect(checkCast(c, fireball, 5, DUEL_RULES)).toMatchObject({ ok: false, reason: 'mana' });
    dealDamage(c, hit(999), []);
    expect(checkCast(c, fireball, 5, DUEL_RULES)).toMatchObject({ ok: false, reason: 'dead' });
  });

  it('dove il mana è spento (sandbox) il lancio non lo consuma', () => {
    const c = createCombatant('local');
    commitCast(c, fireball, 0, DEFAULT_RULES);
    expect(c.mana).toBe(100);
    expect(checkCast(c, fireball, 1, DEFAULT_RULES)).toEqual({ ok: true });
  });

  it('cariche: due usi di fila, poi tornano uno alla volta', () => {
    const c = createCombatant('p0');
    const bolt: CastCost = { id: 'lightning', mana: 0, cooldown: 1.6, charges: 2 };
    expect(chargesAvailable(c, bolt, 0)).toBe(2);
    startCooldown(c, bolt, 0);
    startCooldown(c, bolt, 0.1);
    expect(chargesAvailable(c, bolt, 0.2)).toBe(0);
    expect(checkCast(c, bolt, 0.2, DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'cooldown' });
    expect(chargesAvailable(c, bolt, 1.6)).toBe(1);
    expect(chargesAvailable(c, bolt, 3.2)).toBe(2);
  });

  it('mana: regola del ritardo dopo la spesa, poi rigenerazione piena', () => {
    const c = createCombatant('p0');
    commitCast(c, { id: 'big', mana: 50, cooldown: 0 }, 0, DUEL_RULES);
    expect(c.mana).toBe(50);
    step(c, 1);
    expect(c.mana).toBeCloseTo(50 + MANA_REGEN * MANA_REGEN_DELAYED, 5);
    step(c, MANA_REGEN_DELAY - 1 + 1);
    expect(c.mana).toBeGreaterThan(50 + MANA_REGEN * MANA_REGEN_DELAYED * MANA_REGEN_DELAY + MANA_REGEN * 0.9);
    step(c, 10);
    expect(c.mana).toBe(100);
  });

  it('reset del round: tutto pieno, niente aure né ricariche', () => {
    const c = createCombatant('p0');
    dealDamage(c, hit(60), []);
    commitCast(c, fireball, 0, DUEL_RULES);
    applyAura(c, { id: 'burn', kind: 'dot', duration: 3, value: 1 }, 'x', 'x', 0, []);
    resetCombatant(c);
    expect(c).toMatchObject({ hp: 100, mana: 100, alive: true, auras: [] });
    expect(checkCast(c, fireball, 0, DUEL_RULES)).toEqual({ ok: true });
  });
});

describe('determinismo (golden trace)', () => {
  // Stessa sequenza di azioni → stessi eventi, byte per byte (il test "golden trace" di WoC in piccolo).
  const run = () => {
    const a = createCombatant('p0');
    const b = createCombatant('p1');
    const out: CombatEvent[] = [];
    const fire: CastCost = { id: 'fireball', mana: 12, cooldown: 0.6 };
    let now = 0;
    for (let i = 0; i < 120; i++) {
      now = i * 0.05;
      if (i % 13 === 0 && checkCast(a, fire, now, DUEL_RULES).ok) {
        commitCast(a, fire, now, DUEL_RULES);
        dealDamage(b, { amount: 10 + (i % 7), school: 'fire', sourceId: 'p0', spellId: 'fireball' }, out);
        applyAura(b, { id: 'burn', kind: 'dot', duration: 3, value: 2, tickInterval: 1, school: 'fire' }, 'p0', 'fireball', now, out);
      }
      tickCombatant(a, 0.05, out);
      tickCombatant(b, 0.05, out);
    }
    return { out, a: { hp: a.hp, mana: Math.round(a.mana * 1000) }, b: { hp: b.hp, auras: b.auras.length } };
  };

  it('due esecuzioni identiche danno la stessa traccia', () => {
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it('traccia attesa', () => {
    const r = run();
    // 8 palle di fuoco + le bruciature bastano a far cadere p1 prima della nona
    expect(r.out.filter((e) => e.type === 'damage' && !e.periodic)).toHaveLength(8);
    expect(r.b).toEqual({ hp: 0, auras: 0 });
    expect(r.out.filter((e) => e.type === 'death')).toHaveLength(1);
  });
});
