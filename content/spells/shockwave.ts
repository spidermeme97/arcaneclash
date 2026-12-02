// Magia a due mani: Battito. Avvicina di scatto le mani aperte (come un applauso):
// un'onda d'urto intorno a te spinge via tutto, anche i proiettili in arrivo.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'shockwave',
  name: { it: 'Battito', en: 'Thunderclap' },
  description: { it: 'Due mani: un applauso veloce respinge tutto intorno a te.', en: 'Two hands: a quick clap pushes everything away from you.' },
  icon: 'shockwave',
  color: '#fff1c4',
  slot: 14,
  cooldown: 3,
  school: 'air',
  mana: 16,
  cast: { mode: 'instant' },
  aim: { kind: 'self' },
  modes: ['sandbox', 'duel'],
  gesture: { id: 'clap' },
  gestureOnly: true,
  effects: [
    { type: 'forceField', mode: 'push', at: 'origin', radius: (c) => 6 + 4 * c.charge, strength: (c) => 26 + 18 * c.charge, duration: 0.45, vfx: 'wind', vfxRate: 3, sound: 'wind' },
  ],
});
