// Catena del Pellegrino: arriva lontano, ma è lenta. Cono stretto: va mirata.
import { defineWeapon } from '../../src/sdk';

export default defineWeapon({
  id: 'pilgrim-chain',
  name: { it: 'Catena del Pellegrino', en: 'Pilgrim’s Chain' },
  description: { it: 'Portata lunga, colpi lenti e stretti.', en: 'Long reach, slow and narrow strikes.' },
  icon: 'pilgrim-chain',
  color: '#b9c2cc',
  order: 2,
  category: 'chain',
  reach: 4.2,
  arc: 18,
  speed: 0.75,
  vigorMult: 1.15,
  light: { damage: 11, knockback: 5, vigor: 9, windup: 0.16, recovery: 0.32 },
  heavy: { damage: 22, knockback: 10, vigor: 17, windup: 0.26, recovery: 0.48 },
  model: 'chain',
  glow: '#dfe8ff',
});
