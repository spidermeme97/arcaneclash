import { defineVow } from '../../src/sdk';

export default defineVow({
  id: 'held-breath',
  name: { it: 'Fiato trattenuto', en: 'Held breath' },
  description: { it: 'Rinunci al Respiro (niente cure). Ogni incantesimo è più forte del 15%.', en: 'You give up Breath (no healing). Every spell is 15% stronger.' },
  icon: 'breath',
  order: 3,
  forbids: ['breath'],
  power: 1.15,
});
