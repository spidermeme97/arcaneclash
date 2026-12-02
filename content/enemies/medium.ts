// Nemici intermedi: girano attorno, schivano i proiettili visti circa una volta su due, alzano lo scudo
// qualche volta (mai mentre caricano), mirano discretamente con un po' di anticipo, si ritirano se feriti.
import { defineEnemyProfile } from '../../src/sdk';

export default defineEnemyProfile({
  id: 'medium',
  name: { it: 'Intermedio', en: 'Intermediate' },
  order: 2,
  count: 2,
  maxAttackers: 1,
  hp: 80,
  moveSpeed: 3.3,
  reactionS: [0.3, 0.45],
  aimErrorDeg: 4,
  lead: 0.4,
  castIntervalS: [1.3, 1.7],
  windupS: 0.65,
  dodgeChance: 0.5,
  shieldChance: 0.4,
  parry: false,
  preferredRange: [16, 26],
  strafe: 0.6,
  retreatBelow: 0.3,
  power: 0.6,
  spells: [
    { id: 'fireball', weight: 0.5, charge: [0.35, 0.7] },
    { id: 'lightning', weight: 0.25, charge: [1, 1] },
    { id: 'frost', weight: 0.25, charge: [0.4, 0.8] },
  ],
  combo: null,
  melee: 0.35,
  colors: { robe: '#2d4a7a', trim: '#d8c27a' },
});
