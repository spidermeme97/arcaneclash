// A mani nude: il riferimento di bilanciamento. Veloce, economico, portata corta.
import { defineWeapon } from '../../src/sdk';

export default defineWeapon({
  id: 'bare-hands',
  name: { it: 'A mani nude', en: 'Bare hands' },
  description: { it: 'Pugni rapidi e poco costosi.', en: 'Quick, cheap punches.' },
  icon: 'bare-hands',
  color: '#e8c9a0',
  order: 0,
  category: 'fist',
  reach: 2.1,
  arc: 38,
  light: { damage: 8, knockback: 3, vigor: 7, windup: 0.08, recovery: 0.2 },
  heavy: { damage: 16, knockback: 8, vigor: 14, windup: 0.15, recovery: 0.34 },
  model: 'fist',
  glow: '#ffd27a',
});
