// Corpo a corpo puro (src/combat): Vigore, combo, Scintilla, Eco, cono, regole delle armi, schema delle armi.
import { describe, expect, it } from 'vitest';
import {
  type MeleeEvent,
  type MeleeWeaponStats,
  ECHO_DELAY_S,
  ECHO_FRACTION,
  MELEE_CHAIN_S,
  SPARK_CAST_WINDOW_S,
  SPARK_DELAY_S,
  SPARK_MULT,
  SPARK_REFUND,
  SPARK_WINDOW_HANDS_S,
  SPARK_WINDOW_S,
  VIGOR_DASH_COST,
  VIGOR_REGEN,
  VIGOR_REGEN_DELAY,
  VIGOR_WINDED_DAMAGE,
  VIGOR_WINDED_ENTER,
  VIGOR_WINDED_EXIT,
  VIGOR_WINDED_SLOW,
  applyAura,
  breakShields,
  canAfford,
  chargeSpark,
  coneHit,
  confirmImpact,
  createCombatant,
  createMelee,
  createVigor,
  nullifyOneAura,
  pressMelee,
  refundVigor,
  ruleApplies,
  sparkOpen,
  sparkProgress,
  spendVigor,
  tickMelee,
  tickVigor,
  vigorDamageMult,
} from '../src/combat';
import { weaponSchema } from '../src/sdk';

const DT = 1 / 60;

const FIST: MeleeWeaponStats = {
  id: 'test',
  reach: 2,
  arc: 35,
  speed: 1,
  vigorMult: 1,
  light: { damage: 10, knockback: 3, vigor: 5, windup: 0.1, recovery: 0.2 },
  heavy: { damage: 20, knockback: 8, vigor: 10, windup: 0.15, recovery: 0.3 },
};

/** Banco di prova: avanza il tempo a passo fisso e raccoglie gli eventi. */
function bench(w: MeleeWeaponStats = FIST) {
  const st = createMelee();
  const vigor = createVigor();
  const events: MeleeEvent[] = [];
  let now = 0;
  const step = (out: MeleeEvent[]) => {
    now += DT;
    tickVigor(vigor, DT);
    tickMelee(st, w, vigor, now, out);
  };
  return {
    st,
    vigor,
    events,
    get now() {
      return now;
    },
    press() {
      pressMelee(st, w, vigor, now, events);
    },
    /** avanza `s` secondi; ogni impatto viene confermato "a segno" se `connect` */
    run(s: number, connect = true) {
      const end = now + s - 1e-9;
      const out: MeleeEvent[] = [];
      while (now < end) {
        out.length = 0;
        step(out);
        for (const e of out) {
          events.push(e);
          if (e.type === 'impact') confirmImpact(st, connect, now);
        }
      }
    },
    /** avanza fino all'impatto successivo (compreso) */
    untilImpact(connect = true) {
      for (let i = 0; i < 600; i++) {
        const n = events.length;
        this.run(DT, connect);
        if (events.slice(n).some((e) => e.type === 'impact')) return;
      }
      throw new Error('nessun impatto');
    },
    of<T extends MeleeEvent['type']>(type: T) {
      return events.filter((e): e is Extract<MeleeEvent, { type: T }> => e.type === type);
    },
  };
}

describe('Vigore', () => {
  it('si spende, aspetta il ritardo e poi si rigenera', () => {
    const v = createVigor();
    spendVigor(v, 40);
    expect(v.value).toBe(60);
    for (let t = 0; t < VIGOR_REGEN_DELAY - 0.05; t += DT) tickVigor(v, DT);
    expect(v.value).toBe(60);
    for (let t = 0; t < 1; t += DT) tickVigor(v, DT);
    expect(v.value).toBeGreaterThan(60 + VIGOR_REGEN * 0.8);
    for (let t = 0; t < 10; t += DT) tickVigor(v, DT);
    expect(v.value).toBe(100);
  });

  it('non scende sotto zero e lo scatto chiede il vigore pieno del costo', () => {
    const v = createVigor();
    spendVigor(v, 250);
    expect(v.value).toBe(0);
    expect(canAfford(v, VIGOR_DASH_COST)).toBe(false);
    refundVigor(v, VIGOR_DASH_COST);
    expect(canAfford(v, VIGOR_DASH_COST)).toBe(true);
  });

  it('affanno con isteresi: entra sotto la soglia, esce solo risalendo oltre la seconda', () => {
    const v = createVigor();
    spendVigor(v, 100 - (VIGOR_WINDED_ENTER - 1));
    expect(v.winded).toBe(true);
    expect(vigorDamageMult(v)).toBe(VIGOR_WINDED_DAMAGE);
    refundVigor(v, VIGOR_WINDED_EXIT - VIGOR_WINDED_ENTER - 2);
    expect(v.value).toBeGreaterThan(VIGOR_WINDED_ENTER);
    expect(v.winded).toBe(true);
    refundVigor(v, 10);
    expect(v.winded).toBe(false);
  });
});

describe('combo leggero, leggero, pesante', () => {
  it('tre colpi concatenati: leggero, leggero, pesante; poi si ricomincia', () => {
    const b = bench();
    for (let i = 0; i < 4; i++) {
      b.press();
      b.run(0.3, false);
    }
    expect(b.of('swing').map((e) => e.kind)).toEqual(['light', 'light', 'heavy', 'light']);
    expect(b.of('impact').map((e) => e.step)).toEqual([0, 1, 2, 0]);
  });

  it('troppo tempo tra due colpi: la combo riparte dal primo', () => {
    const b = bench();
    b.press();
    b.run(0.3 + MELEE_CHAIN_S + 0.1, false);
    b.press();
    b.run(0.3, false);
    expect(b.of('swing').map((e) => e.step)).toEqual([0, 0]);
  });

  it('un colpo premuto durante il recupero parte appena finisce (uno solo, anche premendo di più)', () => {
    const b = bench();
    b.press();
    b.run(0.05, false);
    b.press();
    b.press();
    b.press();
    b.run(1, false);
    expect(b.of('swing')).toHaveLength(2);
  });

  it('costa vigore; in affanno il colpo è più debole e più lento', () => {
    const b = bench();
    b.press();
    expect(b.vigor.value).toBe(100 - FIST.light.vigor);
    b.untilImpact(false);
    const fresh = b.of('impact')[0]!;
    expect(fresh.damage).toBe(FIST.light.damage);
    const tFresh = b.st.strike.impactAt - b.st.strike.startAt;

    const w = bench();
    spendVigor(w.vigor, 95);
    w.press();
    w.untilImpact(false);
    const tired = w.of('impact')[0]!;
    expect(tired.winded).toBe(true);
    expect(tired.damage).toBeCloseTo(FIST.light.damage * VIGOR_WINDED_DAMAGE);
    expect(w.st.strike.impactAt - w.st.strike.startAt).toBeCloseTo(tFresh * VIGOR_WINDED_SLOW);
  });

  it('le armi lente allungano i tempi e il moltiplicatore di vigore aumenta il costo', () => {
    const slow = bench({ ...FIST, speed: 0.5, vigorMult: 2 });
    slow.press();
    expect(slow.vigor.value).toBe(100 - FIST.light.vigor * 2);
    slow.untilImpact(false);
    expect(slow.now).toBeGreaterThanOrEqual(FIST.light.windup * 2 - 1e-6);
  });
});

describe('Scintilla (colpo perfetto a tempo)', () => {
  /** primo colpo a segno, poi attende `wait` secondi dall'impatto e preme */
  function secondAt(wait: number, hands = false) {
    const b = bench();
    b.st.hands = hands;
    b.press();
    b.untilImpact(true);
    b.run(wait, true);
    b.press();
    b.run(0.5, true);
    return b;
  }

  it('nella finestra: ×2,5 danno e vigore restituito', () => {
    const b = secondAt(SPARK_DELAY_S + SPARK_WINDOW_S / 2);
    const sw = b.of('swing');
    expect(sw[1]!.spark).toBe(true);
    const imp = b.of('impact');
    expect(imp[1]!.damage).toBeCloseTo(FIST.light.damage * SPARK_MULT);
    // 100 − 5 (primo) − 5 (secondo) + rimborso (nessuna rigenerazione: siamo nel ritardo)
    expect(b.vigor.value).toBeCloseTo(100 - 2 * FIST.light.vigor + SPARK_REFUND);
  });

  it('troppo presto (spam) o troppo tardi: colpo normale', () => {
    expect(secondAt(0.05).of('swing')[1]!.spark).toBe(false);
    expect(secondAt(SPARK_DELAY_S + SPARK_WINDOW_S + 0.05).of('swing')[1]!.spark).toBe(false);
  });

  it('premere presto chiude la finestra: un secondo tocco dentro non la recupera', () => {
    const b = bench();
    b.press();
    b.untilImpact(true);
    b.run(0.03, true);
    b.press(); // spam
    b.run(SPARK_DELAY_S, true);
    b.press(); // ora sarebbe nella finestra
    b.run(0.6, true);
    expect(b.of('swing').some((e) => e.spark)).toBe(false);
  });

  it('solo dopo un colpo andato a segno', () => {
    const b = bench();
    b.press();
    b.untilImpact(false);
    b.run(SPARK_DELAY_S + SPARK_WINDOW_S / 2, false);
    expect(sparkOpen(b.st, b.now)).toBe(false);
    b.press();
    b.run(0.5, false);
    expect(b.of('swing')[1]!.spark).toBe(false);
  });

  it('con le mani la finestra è più larga', () => {
    const late = SPARK_DELAY_S + (SPARK_WINDOW_S + SPARK_WINDOW_HANDS_S) / 2;
    expect(secondAt(late, false).of('swing')[1]!.spark).toBe(false);
    expect(secondAt(late, true).of('swing')[1]!.spark).toBe(true);
  });

  it('indicatore: si avvicina (0..1), poi è aperta (1), poi sparisce (-1)', () => {
    const b = bench();
    expect(sparkProgress(b.st, b.now)).toBe(-1);
    b.press();
    b.untilImpact(true);
    b.run(SPARK_DELAY_S / 2, true);
    const mid = sparkProgress(b.st, b.now);
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(0.8);
    b.run(SPARK_DELAY_S / 2 + SPARK_WINDOW_S / 2, true);
    expect(sparkProgress(b.st, b.now)).toBe(1);
    b.run(SPARK_WINDOW_S, true);
    expect(sparkProgress(b.st, b.now)).toBe(-1);
  });

  it('Scintilla sugli incantesimi caricati: rilascio appena dopo la carica piena', () => {
    expect(chargeSpark(1, 1.05)).toBe(true);
    expect(chargeSpark(1, 1 + SPARK_CAST_WINDOW_S + 0.01)).toBe(false);
    expect(chargeSpark(1, 0.9)).toBe(false);
    expect(chargeSpark(-Infinity, 3)).toBe(false);
  });
});

describe('Eco (secondo impatto del terzo colpo)', () => {
  it('il terzo colpo a segno colpisce di nuovo dopo il ritardo, con una frazione del danno', () => {
    const b = bench();
    for (let i = 0; i < 3; i++) {
      b.press();
      b.untilImpact(true);
      // fuori dalla finestra della Scintilla, dentro la catena
      b.run(SPARK_DELAY_S + SPARK_WINDOW_S + 0.05, true);
    }
    const third = b.of('impact')[2]!;
    expect(third.kind).toBe('heavy');
    const echo = b.of('echo');
    expect(echo).toHaveLength(1);
    expect(echo[0]!.damage).toBeCloseTo(third.damage * ECHO_FRACTION);
    // nessun Eco sui primi due
    expect(b.events.findIndex((e) => e.type === 'echo')).toBeGreaterThan(b.events.indexOf(third));
  });

  it('arriva dopo ECHO_DELAY_S; niente Eco se il terzo colpo va a vuoto', () => {
    const b = bench();
    b.press();
    b.run(0.32, false);
    b.press();
    b.run(0.32, false);
    b.press();
    b.untilImpact(false);
    b.run(ECHO_DELAY_S + 0.1, false);
    expect(b.of('echo')).toHaveLength(0);

    const c = bench();
    c.press();
    c.run(0.32, false);
    c.press();
    c.run(0.32, false);
    c.press();
    c.untilImpact(true);
    const t = c.now;
    c.run(ECHO_DELAY_S - 0.03, true);
    expect(c.of('echo')).toHaveLength(0);
    c.run(0.06, true);
    expect(c.of('echo')).toHaveLength(1);
    expect(c.now - t).toBeGreaterThanOrEqual(ECHO_DELAY_S - 1e-6);
  });
});

describe('cono del colpo', () => {
  it('davanti e a portata sì; dietro, di lato o lontano no', () => {
    expect(coneHit(0, 0, -1.5, 0, 0, -1, 2, 35, 0.4)).toBeCloseTo(1.5);
    expect(coneHit(0, 0, 1.5, 0, 0, -1, 2, 35, 0.4)).toBe(-1);
    expect(coneHit(1.5, 0, -0.2, 0, 0, -1, 2, 35, 0.4)).toBe(-1);
    expect(coneHit(0, 0, -3, 0, 0, -1, 2, 35, 0.4)).toBe(-1);
  });
  it('un bersaglio grosso si prende anche un po\' fuori dal cono e oltre la portata', () => {
    expect(coneHit(0, 0, -2.6, 0, 0, -1, 2, 35, 0.8)).toBeGreaterThan(0);
    expect(coneHit(1.2, 0, -1.2, 0, 0, -1, 2, 35, 0.2)).toBe(-1);
    expect(coneHit(1.2, 0, -1.2, 0, 0, -1, 2, 35, 1.2)).toBeGreaterThan(0);
  });
});

describe('regole delle armi', () => {
  it('nullify toglie UN\'aura benefica, prima lo scudo, e non tocca i malus', () => {
    const c = createCombatant('t');
    const out: Parameters<typeof nullifyOneAura>[1] = [];
    applyAura(c, { id: 'slowed', kind: 'slow', duration: 5, value: 0.3 }, 'p', 'x', 0, out);
    applyAura(c, { id: 'quick', kind: 'haste', duration: 5, value: 0.3 }, 'e', 'x', 0, out);
    applyAura(c, { id: 'ward', kind: 'absorb', duration: 5, value: 30 }, 'e', 'x', 0, out);
    expect(nullifyOneAura(c, out)).toBe('absorb');
    expect(nullifyOneAura(c, out)).toBe('haste');
    expect(nullifyOneAura(c, out)).toBe(null);
    expect(c.auras.map((a) => a.kind)).toEqual(['slow']);
  });

  it('breakShield rompe tutti gli scudi, solo col colpo pesante', () => {
    const c = createCombatant('t');
    const out: Parameters<typeof breakShields>[1] = [];
    applyAura(c, { id: 'a', kind: 'absorb', duration: 5, value: 30 }, 'e', 'x', 0, out);
    applyAura(c, { id: 'b', kind: 'absorb', duration: 5, value: 10 }, 'e', 'x', 0, out);
    expect(breakShields(c, out)).toBe(2);
    expect(c.auras).toHaveLength(0);
    const g: MeleeWeaponStats = { ...FIST, rule: 'breakShield' };
    expect(ruleApplies(g, 'light')).toBe(false);
    expect(ruleApplies(g, 'heavy')).toBe(true);
    expect(ruleApplies({ ...FIST, rule: 'nullify' }, 'light')).toBe(true);
    expect(ruleApplies(FIST, 'heavy')).toBe(false);
  });
});

describe('determinismo', () => {
  it('stessa sequenza di input → stessi eventi', () => {
    const play = () => {
      const b = bench();
      for (const wait of [0.05, 0.33, 0.25, 0.4, 0.1, 0.9]) {
        b.press();
        b.run(wait, true);
      }
      return JSON.stringify(b.events);
    };
    expect(play()).toBe(play());
  });
});

describe('schema delle armi', () => {
  const weapons = import.meta.glob('../content/weapons/*.ts', { eager: true, import: 'default' });

  it('le armi dei contenuti sono valide: a mani nude + tre armi con la loro regola', () => {
    const parsed = Object.values(weapons).map((w) => weaponSchema.parse(w));
    expect(parsed.map((w) => w.id).sort()).toEqual(['bare-hands', 'granite-gauntlet', 'pilgrim-chain', 'void-blade']);
    const byId = Object.fromEntries(parsed.map((w) => [w.id, w]));
    expect(byId['void-blade']!.rule).toBe('nullify');
    expect(byId['granite-gauntlet']!.rule).toBe('breakShield');
    expect(byId['pilgrim-chain']!.reach).toBeGreaterThan(byId['bare-hands']!.reach + 1);
    expect(byId['pilgrim-chain']!.speed).toBeLessThan(1);
    // ordini diversi: il giro con B è stabile
    expect(new Set(parsed.map((w) => w.order)).size).toBe(parsed.length);
  });

  it('valori di default e rifiuto dei dati rotti', () => {
    const w = weaponSchema.parse({
      id: 'stick', name: { it: 'Bastone', en: 'Stick' }, icon: '/', color: '#aa8855', category: 'blunt', reach: 2, model: 'blade',
      light: { damage: 5, knockback: 1, vigor: 4, windup: 0.1, recovery: 0.2 },
      heavy: { damage: 9, knockback: 3, vigor: 8, windup: 0.2, recovery: 0.3 },
    });
    expect(w.speed).toBe(1);
    expect(w.vigorMult).toBe(1);
    expect(w.arc).toBe(35);
    expect(weaponSchema.safeParse({ ...w, reach: 40 }).success).toBe(false);
    expect(weaponSchema.safeParse({ ...w, id: 'Con Spazi' }).success).toBe(false);
    expect(weaponSchema.safeParse({ ...w, rule: 'explode' }).success).toBe(false);
  });
});
