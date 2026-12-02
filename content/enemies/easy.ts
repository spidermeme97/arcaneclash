// Nemici facili: apprendisti lenti. Caricano a lungo (li vedi arrivare), mirano male, non anticipano,
// schivano solo per caso e non alzano mai lo scudo. Avanzano dritti e restano fermi a tirare.
import { defineEnemyProfile } from '../../src/sdk';

export default defineEnemyProfile({
  id: 'easy',
  name: { it: 'Facile', en: 'Easy' },
  order: 1,
  count: 2,
  maxAttackers: 1,
  hp: 60,
  moveSpeed: 2.4,
  reactionS: [0.6, 0.9],
  aimErrorDeg: 9,
  lead: 0,
  castIntervalS: [2.3, 2.9],
  windupS: 0.9,
  dodgeChance: 0.15,
  shieldChance: 0,
  parry: false,
  preferredRange: [18, 30],
  strafe: 0,
  retreatBelow: 0,
  power: 0.45,
  spells: [
    { id: 'fireball', weight: 0.7, charge: [0.2, 0.5] },
    { id: 'frost', weight: 0.3, charge: [0.3, 0.6] },
  ],
  combo: null,
  colors: { robe: '#5b6b3a', trim: '#c9b98a' },
});
