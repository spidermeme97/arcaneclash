import { defineVow } from '../../src/sdk';

export default defineVow({
  id: 'broken-wall',
  name: { it: 'Muro spezzato', en: 'Broken wall' },
  description: { it: 'Rinunci allo scudo. Ogni incantesimo è più forte del 30%.', en: 'You give up your shield. Every spell is 30% stronger.' },
  icon: 'reflect',
  order: 1,
  forbids: ['shield'],
  power: 1.3,
});
