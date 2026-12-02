// Libera: tutti gli incantesimi, nessun modificatore (come prima delle classi). È la classe predefinita.
import { defineClass } from '../../src/sdk';

export default defineClass({
  id: 'free',
  name: { it: 'Libera', en: 'Free' },
  description: { it: 'Tutti gli incantesimi, nessun bonus né malus.', en: 'Every spell, no bonus and no drawback.' },
  icon: 'star',
  order: 0,
  spells: 'all',
});
