// Magia a due mani: Arco di fulmine. Pizzica con tutte e due le mani insieme, tieni per caricare, apri la mano principale per scoccare.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'arc',
  name: { it: 'Arco di fulmine', en: 'Lightning bow' },
  description: { it: 'Due mani: pizzica con entrambe, tieni per caricare, apri per scoccare.', en: 'Two hands: pinch with both, hold to charge, open to loose.' },
  icon: 'arc',
  color: '#c4e6ff',
  slot: 13,
  cooldown: 2.2,
  school: 'storm',
  mana: 20,
  // a carica piena stordisce per un attimo (durata 0 = niente aura sotto la carica piena)
  auras: [{ id: 'arc-stun', kind: 'stun', duration: (c) => (c.charge >= 0.95 ? 0.6 : 0), value: 0 }],
  cast: { mode: 'charge', maxCharge: 1.2, minCharge: 0.25 },
  aim: { kind: 'ray', maxDistance: 120 },
  modes: ['sandbox', 'duel'],
  gesture: { id: 'bow' },
  gestureOnly: true,
  effects: [
    { type: 'beam', range: 120, force: (c) => 16 + 20 * c.charge, damage: (c) => 14 + 22 * c.charge, knockback: 9, branches: 5, hitRadius: 0.6 },
  ],
});
