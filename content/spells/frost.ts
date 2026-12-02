import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'frost',
  name: { it: 'Gelo', en: 'Frost' },
  description: { it: 'Congela ciò che colpisce: i pezzi restano sospesi a mezz’aria.', en: 'Freezes what it hits: pieces hang mid-air.' },
  icon: 'frost',
  color: '#a6e1ff',
  slot: 4,
  cost: 2,
  cooldown: 1,
  school: 'frost',
  mana: 14,
  // ogni colpo raffredda (−18% di velocità a colpo); al terzo il bersaglio resta congelato sul posto.
  // Il ghiaccio si rompe con un colpo diretto forte: la Frantumazione (Gelo poi Fulmine) lo sfrutta.
  auras: [
    {
      id: 'chill',
      kind: 'slow',
      duration: (c) => 2.5 + 1.5 * c.charge,
      value: 0.18,
      maxStacks: 3,
      atMaxStacks: { id: 'frozen', kind: 'root', duration: 1.4, value: 0, breakOnDamage: 12 },
    },
  ],
  cast: { mode: 'charge', maxCharge: 0.8 },
  aim: { kind: 'ray', maxDistance: 100 },
  modes: ['sandbox', 'duel'],
  // gesto di movimento: Spazzata (mano di taglio veloce di lato)
  gesture: { id: 'sweep' },
  effects: [
    {
      type: 'projectile',
      speed: 30,
      size: 0.2,
      trail: 'frost-trail',
      color: 'theme:frost',
      onImpact: [{ type: 'freeze', radius: (c) => 2.5 + 3.5 * c.charge, duration: (c) => 3 + 4 * c.charge, damage: 9 }],
    },
  ],
});
