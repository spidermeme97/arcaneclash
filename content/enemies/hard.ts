// Nemici difficili: reagiscono in fretta, mirano dove sarai, schivano cambiando lato, parano al momento
// giusto e contrattaccano, e combinano gelo poi fulmine (il ghiaccio si frantuma). Caricano poco: guardali.
import { defineEnemyProfile } from '../../src/sdk';

export default defineEnemyProfile({
  id: 'hard',
  name: { it: 'Difficile', en: 'Hard' },
  order: 3,
  count: 3,
  maxAttackers: 2,
  hp: 100,
  moveSpeed: 4.2,
  reactionS: [0.12, 0.22],
  aimErrorDeg: 1.2,
  lead: 1,
  castIntervalS: [0.8, 1.1],
  windupS: 0.45,
  dodgeChance: 0.75,
  shieldChance: 0.6,
  parry: true,
  preferredRange: [14, 24],
  strafe: 1,
  retreatBelow: 0.35,
  power: 0.7,
  spells: [
    { id: 'fireball', weight: 0.45, charge: [0.5, 0.9] },
    { id: 'lightning', weight: 0.3, charge: [1, 1] },
    { id: 'frost', weight: 0.25, charge: [0.6, 1] },
  ],
  combo: { first: 'frost', then: 'lightning', gapS: 0.35 },
  colors: { robe: '#5a1f2e', trim: '#e0c46a' },
  domain: true,
  melee: 0.6,
});
