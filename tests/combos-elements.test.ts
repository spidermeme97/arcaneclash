// Combo di elementi: "prima X, poi Y sullo stesso punto in poco tempo".
import { describe, expect, it } from 'vitest';
import { ComboTracker, type ComboRule } from '../src/gameplay/combos';
import { spellSchema } from '../src/sdk';
import steam from '../content/combos/steam';
import firestorm from '../content/combos/firestorm';
import shatter from '../content/combos/shatter';
import fireball from '../content/spells/fireball';
import frost from '../content/spells/frost';
import lightning from '../content/spells/lightning';
import wind from '../content/spells/wind';

const RULES: ComboRule[] = [
  { id: 'combo-steam', first: 'frost', then: 'fireball', windowS: 1.8, radius: 6 },
  { id: 'combo-shatter', first: 'frost', then: 'lightning', windowS: 1.8, radius: 5 },
];
const at = (x: number, z = 0) => ({ x, y: 0, z });

describe('riconoscimento delle combo', () => {
  it('gelo poi fuoco sullo stesso punto = Vapore', () => {
    const c = new ComboTracker();
    expect(c.record('frost', at(10), 0, RULES)).toBeNull();
    expect(c.record('fireball', at(11), 1, RULES)?.id).toBe('combo-steam');
  });

  it('troppo tardi o troppo lontano: niente combo', () => {
    const c = new ComboTracker();
    c.record('frost', at(10), 0, RULES);
    expect(c.record('fireball', at(11), 2.5, RULES)).toBeNull();
    const d = new ComboTracker();
    d.record('frost', at(10), 0, RULES);
    expect(d.record('fireball', at(30), 0.5, RULES)).toBeNull();
  });

  it("l'ordine conta: fuoco poi gelo non è una combo", () => {
    const c = new ComboTracker();
    c.record('fireball', at(0), 0, RULES);
    expect(c.record('frost', at(0), 0.5, RULES)).toBeNull();
  });

  it('un gelo apre una sola combo: il secondo fuoco non la ripete', () => {
    const c = new ComboTracker();
    c.record('frost', at(0), 0, RULES);
    expect(c.record('fireball', at(0), 0.4, RULES)?.id).toBe('combo-steam');
    expect(c.record('fireball', at(0), 0.8, RULES)).toBeNull();
  });

  it('lo stesso gelo può chiudersi con il fulmine invece che col fuoco', () => {
    const c = new ComboTracker();
    c.record('frost', at(0), 0, RULES);
    expect(c.record('lightning', at(1), 0.3, RULES)?.id).toBe('combo-shatter');
  });
});

describe('contenuti delle combo', () => {
  const spells = [fireball, frost, lightning, wind].map((s) => spellSchema.parse(s));
  const combos = [steam, firestorm, shatter].map((s) => spellSchema.parse(s));

  it('ogni combo usa incantesimi che esistono ed è lanciabile dove lo sono entrambi', () => {
    for (const c of combos) {
      const a = spells.find((s) => s.id === c.combo!.first);
      const b = spells.find((s) => s.id === c.combo!.then);
      expect(a, c.id).toBeDefined();
      expect(b, c.id).toBeDefined();
      for (const m of c.modes) {
        expect(a!.modes).toContain(m);
        expect(b!.modes).toContain(m);
      }
    }
  });

  it('nessuna coppia è usata da due combo', () => {
    const pairs = combos.map((c) => `${c.combo!.first}>${c.combo!.then}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });
});
