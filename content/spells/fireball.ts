// Palla di fuoco: tieni per caricare, rilascia per lanciare. Più carica = esplosione più grande.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'fireball',
  name: { it: 'Palla di fuoco', en: 'Fireball' },
  description: { it: 'Tieni premuto per caricare, rilascia per lanciare.', en: 'Hold to charge, release to throw.' },
  icon: 'fireball',
  color: '#ff8a3c',
  slot: 1,
  cost: 2,
  cooldown: 0.6,
  school: 'fire',
  mana: 12,
  // brucia per 3 secondi: più carichi, più brucia
  auras: [{ id: 'burn', kind: 'dot', duration: 3, value: (c) => 1 + 2 * c.charge, tickInterval: 1 }],
  // serve una carica minima (~0,2 s): il colpo "a tocco" non domina più il duello
  cast: { mode: 'charge', maxCharge: 1.2, minCharge: 0.15 },
  aim: { kind: 'ray', maxDistance: 140 },
  modes: ['sandbox', 'duel'],
  // runa: disegna un triangolo con la punta in alto con l'indice
  rune: 'triangle',
  effects: [
    {
      type: 'projectile',
      speed: (c) => 24 + 14 * c.charge,
      gravity: 1.5,
      size: (c) => 0.18 + 0.25 * c.charge,
      trail: 'fire-trail',
      onImpact: [
        {
          type: 'explosion',
          radius: (c) => 2.2 + 4.5 * c.charge,
          force: (c) => 7 + 11 * c.charge,
          upward: 0.35,
          damage: (c) => 10 + 26 * c.charge,
          shake: (c) => 0.3 + 0.5 * c.charge,
        },
      ],
    },
  ],
});
