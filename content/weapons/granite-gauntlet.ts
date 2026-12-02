// Guanto Granitico: pugni pesanti e costosi; il colpo pesante rompe gli scudi e passa lo Scudo a bolla.
import { defineWeapon } from '../../src/sdk';

export default defineWeapon({
  id: 'granite-gauntlet',
  name: { it: 'Guanto Granitico', en: 'Granite Gauntlet' },
  description: { it: 'Colpi lenti e pesanti; il pesante rompe gli scudi.', en: 'Slow, heavy blows; the heavy one breaks shields.' },
  icon: 'granite-gauntlet',
  color: '#8a7f72',
  order: 3,
  category: 'blunt',
  reach: 1.9,
  arc: 40,
  speed: 0.85,
  vigorMult: 1.3,
  light: { damage: 11, knockback: 5, vigor: 8, windup: 0.11, recovery: 0.26 },
  heavy: { damage: 28, knockback: 13, vigor: 16, windup: 0.22, recovery: 0.46 },
  rule: 'breakShield',
  model: 'gauntlet',
  glow: '#ffb070',
});
