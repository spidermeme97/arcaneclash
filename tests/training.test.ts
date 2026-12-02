import { describe, expect, it } from 'vitest';
import { KINDS, applyHp, resolveHit } from '../src/gameplay/modes/training/kinds';
import { COURSES, LESSONS, stars } from '../src/gameplay/modes/training/lessons';
import { t, type I18nKey } from '../src/systems/ui/i18n';
import type { SpellDefinition } from '../src/sdk';

const allSpells = [
  ...Object.values(import.meta.glob('../content/spells/*.ts', { eager: true, import: 'default' })),
  ...Object.values(import.meta.glob('../content/combos/*.ts', { eager: true, import: 'default' })),
] as SpellDefinition[];

describe('allenamento: debolezze e immunità', () => {
  it('il ferro è immune al fuoco e debole al fulmine', () => {
    expect(resolveHit(KINDS.iron, 'fireball', 30)).toEqual({ verdict: 'immune', delta: 0 });
    const r = resolveHit(KINDS.iron, 'lightning', 14);
    expect(r.verdict).toBe('weak');
    expect(r.delta).toBe(-28);
  });
  it('lo spirito di fuoco si cura col fuoco e si spegne col gelo', () => {
    const heal = resolveHit(KINDS.spirit, 'fireball', 20);
    expect(heal.verdict).toBe('heal');
    expect(applyHp(KINDS.spirit, 10, heal)).toBe(20);
    expect(applyHp(KINDS.spirit, KINDS.spirit.hp, heal)).toBe(KINDS.spirit.hp);
    expect(resolveHit(KINDS.spirit, 'frost', 9).verdict).toBe('weak');
  });
  it('un colpo debole fa sempre almeno 12 danni (anche le esplosioni senza danno)', () => {
    expect(resolveHit(KINDS.crystal, 'singularity', 0).delta).toBe(-12);
    expect(applyHp(KINDS.crystal, KINDS.crystal.hp, resolveHit(KINDS.crystal, 'singularity', 0))).toBe(0);
  });
  it('i cristalli ignorano i colpi singoli', () => {
    for (const s of ['fireball', 'lightning', 'frost']) expect(resolveHit(KINDS.crystal, s, 40).verdict).toBe('immune');
  });
  it('la paglia prende danno normale da tutto e doppio dal fuoco', () => {
    expect(resolveHit(KINDS.straw, 'lightning', 14)).toEqual({ verdict: 'normal', delta: -14 });
    expect(resolveHit(KINDS.straw, 'fireball', 20).delta).toBe(-40);
  });
});

describe('allenamento: golem delle combo', () => {
  const golems = [
    ['magma', 'combo-steam'],
    ['glacier', 'combo-shatter'],
    ['thorn', 'combo-firestorm'],
  ] as const;
  it('ogni golem cade solo con la sua combo', () => {
    for (const [kind, combo] of golems) {
      const k = KINDS[kind];
      expect(resolveHit(k, combo, 12).verdict).toBe('weak');
      expect(applyHp(k, k.hp, resolveHit(k, combo, 12))).toBe(0);
      for (const other of golems) if (other[1] !== combo) expect(resolveHit(k, other[1], 30).verdict).toBe('immune');
      expect(resolveHit(k, 'singularity', 30).verdict).toBe('immune');
    }
  });
  it('i due ingredienti della combo non sono errori: "preparano" il golem', () => {
    expect(resolveHit(KINDS.magma, 'frost', 9)).toEqual({ verdict: 'prime', delta: 0 });
    expect(resolveHit(KINDS.magma, 'fireball', 20).verdict).toBe('prime');
    expect(resolveHit(KINDS.glacier, 'lightning', 14).verdict).toBe('prime');
    expect(resolveHit(KINDS.magma, 'lightning', 14).verdict).toBe('immune');
  });
});

describe('allenamento: tre percorsi', () => {
  it('magie, ostacoli e rune sono separati e ogni prova ha un id unico', () => {
    expect(COURSES.spells.length).toBeGreaterThan(10);
    expect(COURSES.parkour.length).toBeGreaterThanOrEqual(6);
    expect(COURSES.runes.length).toBeGreaterThanOrEqual(5);
    const ids = LESSONS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('il percorso a ostacoli usa tutti i tipi di porta, con testi per ogni errore', () => {
    const kinds = new Set<string>();
    for (const l of COURSES.parkour) if (l.goal.type === 'course') for (const g of l.goal.gates) kinds.add(g.kind);
    expect([...kinds].sort()).toEqual(['dash', 'jump', 'run', 'slide']);
    for (const k of kinds) expect(t(`train.gate.need.${k}` as I18nKey)).not.toBe(`train.gate.need.${k}`);
    expect(COURSES.parkour.some((l) => l.goal.type === 'dodge')).toBe(true);
  });
  it('le porte di un percorso non sono troppo vicine (serve spazio per prendere la rincorsa)', () => {
    for (const l of COURSES.parkour) {
      if (l.goal.type !== 'course') continue;
      let [px, pz] = l.stand;
      for (const g of l.goal.gates) {
        expect(Math.hypot(g.at[0] - px, g.at[1] - pz)).toBeGreaterThan(5);
        [px, pz] = g.at;
      }
    }
  });
  it('ogni prova delle rune con un incantesimo usa una magia che ha la sua runa', () => {
    for (const l of COURSES.runes) {
      if (!l.rune || !l.spell) continue;
      expect(allSpells.find((s) => s.id === l.spell)?.rune).toBeTruthy();
    }
  });
  it('arco e battito sono nella prova a due mani, con testi', () => {
    const l = COURSES.spells.find((x) => x.id === 'twohands')!;
    expect(l.goal.type === 'gesture' && [...l.goal.ids].sort()).toEqual(['bow', 'clap']);
    for (const k of ['train.gestures.bow', 'train.gestures.bow.how', 'train.gestures.clap', 'train.gestures.clap.how'] as I18nKey[]) expect(t(k)).not.toBe(k);
  });
});

describe('allenamento: percorso', () => {
  it('le prove delle combo usano combo che esistono, con ingredienti che preparano i golem', () => {
    const combos = LESSONS.filter((l) => l.combo);
    expect(combos.map((l) => l.combo)).toEqual(expect.arrayContaining(['combo-steam', 'combo-shatter', 'combo-firestorm']));
    for (const l of combos) {
      const def = allSpells.find((s) => s.id === l.combo);
      expect(def?.combo).toBeTruthy();
      for (const sp of l.spawns) {
        expect(KINDS[sp.kind].weak).toContain(l.combo);
        expect(KINDS[sp.kind].primes).toEqual(expect.arrayContaining([def!.combo!.first, def!.combo!.then]));
      }
    }
  });
  it('la prova dei gesti copre i quattro gesti, ognuno con nome e spiegazione', () => {
    const l = LESSONS.find((x) => x.goal.type === 'gesture')!;
    expect(l.goal.type === 'gesture' && [...l.goal.ids].sort()).toEqual(['pull', 'rise', 'sweep', 'thrust']);
    if (l.goal.type !== 'gesture') return;
    for (const id of l.goal.ids) {
      for (const k of [`train.gestures.${id}`, `train.gestures.${id}.how`] as I18nKey[]) expect(t(k)).not.toBe(k);
      expect(allSpells.some((s) => s.gesture?.id === id)).toBe(true);
    }
  });
  it('la prova delle rune usa solo rune che lanciano una magia, con testi', () => {
    const l = LESSONS.find((x) => x.id === 'runes')!;
    expect(l.goal.type).toBe('gesture');
    if (l.goal.type !== 'gesture') return;
    for (const id of l.goal.ids) {
      expect(allSpells.some((s) => s.rune && `rune-${s.rune}` === id)).toBe(true);
      for (const k of [`train.runes.${id.slice(5)}`, `train.runes.${id.slice(5)}.how`] as I18nKey[]) expect(t(k)).not.toBe(k);
    }
  });
  it('la prova di movimento chiede corsa, scatto e scivolata, spiegati per tastiera, mani e touch', () => {
    const l = LESSONS.find((x) => x.goal.type === 'moves')!;
    if (l.goal.type !== 'moves') throw new Error('manca la prova di movimento');
    expect([...l.goal.ids].sort()).toEqual(['dash', 'slide', 'sprint']);
    for (const id of l.goal.ids) for (const k of [`train.moves.${id}`, `train.moves.${id}.how`, `train.moves.${id}.touch`] as I18nKey[]) expect(t(k)).not.toBe(k);
  });
  it('scudo e parata hanno torrette e un comando spiegato', () => {
    for (const id of ['shield', 'parry']) {
      const l = LESSONS.find((x) => x.id === id)!;
      expect(l.spawns.some((s) => s.kind === 'turret')).toBe(true);
      expect(l.control && t(l.control)).not.toBe(l.control);
    }
    expect(LESSONS.find((x) => x.id === 'parry')!.goal.type).toBe('parry');
  });

  it('ha una prova per ogni incantesimo più la finale, con testi in i18n', () => {
    const spells = COURSES.spells.map((l) => l.spell).filter(Boolean);
    expect(new Set(spells).size).toBe(spells.length);
    expect(spells).toEqual(expect.arrayContaining(['fireball', 'lightning', 'frost', 'wind', 'singularity', 'tornado', 'growth', 'ward', 'time']));
    expect(COURSES.spells.at(-1)!.spell).toBeNull();
    for (const l of LESSONS) for (const k of [l.title, l.goalText, l.tip, l.help]) expect(t(k)).not.toBe(k);
  });
  it('le prove "distruggi" hanno bersagli che si possono distruggere con la magia della prova', () => {
    for (const l of LESSONS) {
      if (l.goal.type !== 'destroy') continue;
      expect(l.spawns.length).toBeGreaterThan(0);
      for (const sp of l.spawns) {
        const kind = KINDS[sp.kind];
        if (l.spell) expect(kind.immune).not.toContain(l.spell);
        else expect(kind.weak.length).toBeGreaterThan(0);
      }
    }
  });
  it('le stelle premiano velocità e precisione', () => {
    expect(stars(200, 0, 10)).toBe(3);
    expect(stars(200, 20, 10)).toBe(2);
    expect(stars(900, 0, 10)).toBe(1);
    // più prove = più tempo concesso
    expect(stars(400, 0, 17)).toBe(3);
  });
});
