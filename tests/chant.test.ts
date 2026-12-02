// Regole pure dell'Intonazione (src/combat/chant.ts): livelli, sigillo, H tenuto, scadenza, interruzione,
// e che il bonus valga solo per il lancio successivo.
import { describe, expect, it } from 'vitest';
import {
  CHANT_RULES,
  chantConsume,
  chantFill,
  chantHoldBegin,
  chantHoldEnd,
  chantInterrupt,
  chantMultiplier,
  chantSign,
  chantSignRelease,
  chantTick,
  createChant,
  holdLevel,
  type ChantState,
} from '../src/combat';

const R = CHANT_RULES;

/** Mostra un segno a `at` e lo rilascia dopo `holdS`. */
function sign(s: ChantState, id: string, at: number, holdS = 0.3): void {
  chantSign(s, id, at);
  chantTick(s, at + holdS);
  chantSignRelease(s, at + holdS);
}

describe('Intonazione con i segni', () => {
  it('un segno solo non dà livello', () => {
    const s = createChant();
    sign(s, 'horns', 0);
    expect(s.ready).toBe(0);
  });

  it('2 segni = livello 1, 3 segni = livello 2', () => {
    const s = createChant();
    sign(s, 'horns', 0);
    expect(chantSign(s, 'wave', 1)).toBe('up');
    expect(s.ready).toBe(1);
    chantSignRelease(s, 1.3);
    expect(chantSign(s, 'root', 2)).toBe('up');
    expect(s.ready).toBe(2);
  });

  it("3 segni con l'ultimo tenuto = livello 3 (sigillo)", () => {
    const s = createChant();
    sign(s, 'horns', 0);
    sign(s, 'wave', 1);
    chantSign(s, 'slab', 2);
    expect(chantTick(s, 2 + R.sealHoldS - 0.05)).toBe('none');
    expect(s.ready).toBe(2);
    expect(chantTick(s, 2 + R.sealHoldS + 0.01)).toBe('up');
    expect(s.ready).toBe(3);
  });

  it('lo stesso segno ripetuto non allunga la catena', () => {
    const s = createChant();
    sign(s, 'horns', 0);
    sign(s, 'horns', 1);
    expect(s.chain).toBe(1);
    expect(s.ready).toBe(0);
  });

  it('troppo tempo tra due segni: la catena riparte', () => {
    const s = createChant();
    sign(s, 'horns', 0, 0.3);
    chantSign(s, 'wave', 0.3 + R.signGapS + 0.1);
    expect(s.chain).toBe(1);
    expect(s.ready).toBe(0);
  });

  it('mentre il segno è tenuto la finestra non scade', () => {
    const s = createChant();
    chantSign(s, 'horns', 0);
    chantTick(s, 5);
    chantSignRelease(s, 5);
    chantSign(s, 'wave', 5.5);
    expect(s.ready).toBe(1);
  });
});

describe('Intonazione con H tenuto', () => {
  it('più a lungo = livello più alto', () => {
    expect(holdLevel(0.2)).toBe(0);
    expect(holdLevel(R.holdLevelS[0])).toBe(1);
    expect(holdLevel(R.holdLevelS[1])).toBe(2);
    expect(holdLevel(R.holdLevelS[2] + 1)).toBe(3);
  });

  it('il livello vale al rilascio', () => {
    const s = createChant();
    chantHoldBegin(s, 0);
    chantTick(s, 1.5);
    expect(s.ready).toBe(0);
    expect(chantHoldEnd(s, 1.5)).toBe('up');
    expect(s.ready).toBe(2);
  });

  it('rilascio troppo presto: niente', () => {
    const s = createChant();
    chantHoldBegin(s, 0);
    expect(chantHoldEnd(s, 0.3)).toBe('none');
    expect(s.ready).toBe(0);
  });

  it('la barra avanza mentre tieni premuto', () => {
    const s = createChant();
    chantHoldBegin(s, 0);
    const a = chantFill(s, 0.5);
    const b = chantFill(s, 1.5);
    expect(b).toBeGreaterThan(a);
    expect(chantFill(s, 10)).toBe(1);
  });
});

describe('Intonazione: consumo, scadenza, interruzione', () => {
  it('moltiplicatori ×1 / ×1,2 / ×1,4 / ×1,7', () => {
    expect(([0, 1, 2, 3] as const).map((l) => chantMultiplier(l))).toEqual([1, 1.2, 1.4, 1.7]);
  });

  it('vale solo per il lancio successivo', () => {
    const s = createChant();
    chantHoldBegin(s, 0);
    chantHoldEnd(s, 3);
    expect(chantConsume(s)).toBe(3);
    expect(chantConsume(s)).toBe(0);
  });

  it('il lancio azzera anche la catena in corso', () => {
    const s = createChant();
    sign(s, 'horns', 0);
    sign(s, 'wave', 1);
    chantConsume(s);
    chantSign(s, 'root', 1.5);
    expect(s.ready).toBe(0);
    expect(s.chain).toBe(1);
  });

  it('H ancora tenuto non si consuma: vale al rilascio, per il lancio dopo', () => {
    const s = createChant();
    chantHoldBegin(s, 0);
    expect(chantConsume(s)).toBe(0);
    chantHoldEnd(s, 1);
    expect(s.ready).toBe(1);
  });

  it('un livello non usato svanisce dopo readyS', () => {
    const s = createChant();
    chantHoldBegin(s, 0);
    chantHoldEnd(s, 1);
    expect(chantTick(s, 1 + R.readyS - 0.1)).toBe('none');
    expect(chantTick(s, 1 + R.readyS + 0.1)).toBe('expired');
    expect(s.ready).toBe(0);
  });

  it('colpito: si perde tutto (livello pronto, catena, H tenuto)', () => {
    const s = createChant();
    sign(s, 'horns', 0);
    sign(s, 'wave', 1);
    chantHoldBegin(s, 1.5);
    expect(chantInterrupt(s)).toBe('lost');
    expect(s.ready).toBe(0);
    expect(s.chain).toBe(0);
    expect(s.holding).toBe(false);
    expect(chantHoldEnd(s, 5)).toBe('none');
  });

  it('colpito senza intonazione: niente da perdere', () => {
    expect(chantInterrupt(createChant())).toBe('none');
  });

  it('un livello più basso non sostituisce quello pronto', () => {
    const s = createChant();
    chantHoldBegin(s, 0);
    chantHoldEnd(s, 3);
    sign(s, 'horns', 4);
    sign(s, 'wave', 5);
    expect(s.ready).toBe(3);
  });

  it('deterministico: stessi ingressi, stesso stato', () => {
    const play = () => {
      const s = createChant();
      sign(s, 'horns', 0);
      sign(s, 'wave', 0.9);
      chantSign(s, 'root', 1.8);
      chantTick(s, 3);
      return { ...s };
    };
    expect(play()).toEqual(play());
  });
});
