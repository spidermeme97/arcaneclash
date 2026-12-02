// Soglia: per qualche secondo lo spazio attorno a te si allunga all'infinito; i proiettili rallentano
// sempre di più e si spengono prima di toccarti. Costa tanto mana e lascia una lunga ricarica.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'threshold',
  name: { it: 'Soglia', en: 'Threshold' },
  description: { it: 'Per 3 secondi i proiettili rallentano fino a fermarsi prima di toccarti.', en: 'For 3 seconds projectiles slow to a stop before they reach you.' },
  icon: 'threshold',
  color: '#9fe8ff',
  slot: 11,
  cost: 2,
  cooldown: 12,
  offGcd: true,
  school: 'arcane',
  mana: 30,
  cast: { mode: 'instant' },
  aim: { kind: 'self' },
  modes: ['sandbox', 'duel'],
  effects: [{ type: 'stillField', radius: 4.5, duration: 3, strength: 8, color: '#9fe8ff' }],
});
