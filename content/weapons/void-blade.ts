// Lama del Vuoto: lama sottile che "spegne" le magie. Al contatto toglie un'aura benefica al bersaglio
// (prima gli scudi, poi accelerazioni, cure e rigenerazione).
import { defineWeapon } from '../../src/sdk';

export default defineWeapon({
  id: 'void-blade',
  name: { it: 'Lama del Vuoto', en: 'Void Blade' },
  description: { it: 'Portata buona; al contatto spegne un incanto del bersaglio.', en: 'Good reach; on contact it snuffs out one of the target’s enchantments.' },
  icon: 'void-blade',
  color: '#6b5cff',
  order: 1,
  category: 'blade',
  reach: 2.6,
  arc: 32,
  vigorMult: 1.1,
  light: { damage: 10, knockback: 2, vigor: 8, windup: 0.1, recovery: 0.24 },
  heavy: { damage: 18, knockback: 5, vigor: 15, windup: 0.18, recovery: 0.38 },
  rule: 'nullify',
  model: 'blade',
  glow: '#9d8cff',
});
