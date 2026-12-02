// Combo: Vento e poi Palla di fuoco = il vento alimenta il fuoco, un vortice infuocato per qualche secondo.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'combo-firestorm',
  name: { it: 'Tempesta di fuoco', en: 'Firestorm' },
  description: { it: 'Vento, poi fuoco nella raffica.', en: 'Wind, then fire into the gust.' },
  icon: 'combo-firestorm',
  color: '#ff7a3c',
  slot: 11,
  cooldown: 4,
  school: 'fire',
  offGcd: true,
  // la tempesta lascia il bersaglio in fiamme (sostituisce la bruciatura semplice: stesso id)
  auras: [{ id: 'burn', kind: 'dot', duration: 4, value: 3, tickInterval: 1 }],
  cast: { mode: 'instant' },
  aim: { kind: 'point', maxDistance: 140 },
  modes: ['sandbox', 'duel'],
  combo: { first: 'wind', then: 'fireball', windowS: 2.2, radius: 12, delayS: 0.35 },
  effects: [
    { type: 'forceField', mode: 'vortex', at: 'point', radius: 4.5, strength: 22, duration: 2.6, height: 9, vfx: 'vortex-fire', vfxRate: 2.5, sound: 'vortex', burn: 0.8 },
    { type: 'explosion', radius: 3.5, force: 9, upward: 0.9, burn: 0.9, damage: 12, vfx: 'fire-burst', shake: 0.4 },
  ],
});
