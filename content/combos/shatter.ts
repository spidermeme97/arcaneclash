// Combo: Gelo e poi Fulmine = il ghiaccio si frantuma in schegge.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'combo-shatter',
  name: { it: 'Frantumazione', en: 'Shatter' },
  description: { it: 'Gelo, poi fulmine sul ghiaccio.', en: 'Frost, then lightning on the ice.' },
  icon: 'combo-shatter',
  color: '#bfe8ff',
  slot: 12,
  cooldown: 2.5,
  school: 'storm',
  // le combo sono un premio: niente mana e fuori dalla ricarica globale
  offGcd: true,
  // sul bersaglio congelato colpisce il 60% più forte e rompe il ghiaccio
  bonusVs: { kind: 'root', mult: 1.6, consume: true },
  cast: { mode: 'instant' },
  aim: { kind: 'point', maxDistance: 140 },
  modes: ['sandbox', 'duel'],
  combo: { first: 'frost', then: 'lightning', windowS: 1.8, radius: 5, delayS: 0.05 },
  effects: [
    { type: 'explosion', radius: 4.5, force: 24, upward: 0.4, burn: 0, scorch: false, damage: 20, knockback: 8, vfx: 'lightning-burst', smoke: false, light: 'theme:frost', sound: 'boom', shake: 0.7 },
  ],
});
