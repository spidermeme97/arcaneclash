// Parola Vincolante: un ordine detto ad alta voce blocca l'avversario davanti a te.
// Il prezzo è la tua voce: perdi un po' di vita a ogni ordine.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'bind',
  name: { it: 'Parola Vincolante', en: 'Binding Word' },
  description: { it: 'Blocca sul posto l’avversario davanti a te per 1 secondo. Ti costa un po’ di vita.', en: 'Roots the opponent in front of you for 1 second. Costs you some health.' },
  icon: 'bind',
  color: '#f5e17a',
  slot: 16,
  cost: 2,
  cooldown: 7,
  school: 'arcane',
  mana: 14,
  auras: [{ id: 'bound', kind: 'root', duration: 1, value: 0 }],
  cast: { mode: 'instant' },
  aim: { kind: 'ray', maxDistance: 16 },
  modes: ['sandbox', 'duel'],
  effects: [
    { type: 'beam', range: 16, force: 4, radius: 1, damage: 3, knockback: 0, branches: 0, hitRadius: 0.8, color: '#f5e17a' },
    { type: 'recoil', damage: 5 },
  ],
});
