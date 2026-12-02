// La periferia (il prato del sandbox): cosa c'è e dove. L'aspetto lo decide il tema.
import { defineWorld } from '../../src/sdk';

export default defineWorld({
  id: 'meadow',
  name: { it: 'La periferia', en: 'The outskirts' },
  sandbox: {
    order: 1,
    description: {
      it: 'Prati e colline fuori città: fienile, mulino, serra di vetro, castello e animali da inseguire.',
      en: 'Fields and hills outside town: barn, windmill, glasshouse, castle and animals to chase.',
    },
  },
  seed: 'manomagia-meadow-1',
  size: 240,
  terrain: { amplitude: 2.2, frequency: 0.018, octaves: 4, flatRadius: 30 },
  grass: { radius: 62, density: 7 },
  flowers: { count: 900 },
  trees: { count: 64, minRadius: 22, maxRadius: 95 },
  rocks: { count: 40 },
  structures: [
    { builder: 'cottage', at: [-12, -8], rotation: 25, params: { width: 7, depth: 5, courses: 8 } },
    { builder: 'castle', at: [14, -30], rotation: -10, params: { length: 12 } },
    { builder: 'stone-circle', at: [-26, -36], rotation: 0, params: { radius: 7, count: 10 } },
    { builder: 'tower', at: [30, -6], rotation: 0, params: { courses: 14, radius: 2.2 } },
    { builder: 'barn', at: [-34, 4], rotation: 70, params: {} },
    { builder: 'cart', at: [-27, 12], rotation: 30, params: {} },
    { builder: 'windmill', at: [-42, -16], rotation: 60, params: {} },
    { builder: 'greenhouse', at: [24, 22], rotation: -20, params: {} },
    { builder: 'fence', at: [-30, 18], rotation: 10, params: { length: 14 } },
    { builder: 'fence', at: [38, 16], rotation: 80, params: { length: 12 } },
    { builder: 'well', at: [-7, 3], rotation: 0, params: {} },
    { builder: 'crates', at: [10, 3], rotation: 15, params: {} },
    { builder: 'poles', at: [44, -28], rotation: 90, params: { count: 4, spacing: 9 } },
  ],
  anchors: [
    { name: { it: 'Il prato', en: 'Meadow' }, at: [2, 16], lookAt: [0, -14] },
    { name: { it: 'La collina', en: 'The hill' }, at: [26, 12], lookAt: [8, -22] },
    { name: { it: 'Il cerchio', en: 'The circle' }, at: [-8, -22], lookAt: [-26, -36] },
    { name: { it: 'Il castello', en: 'The castle' }, at: [6, -12], lookAt: [14, -30] },
    { name: { it: 'La fattoria', en: 'The farm' }, at: [-18, 14], lookAt: [-36, -2] },
    { name: { it: 'I bufali', en: 'The bison' }, at: [16, 34], lookAt: [34, 32] },
    { name: { it: 'Il gigante', en: 'The giant' }, at: [-2, -38], lookAt: [-4, -56] },
  ],
  // animali da inseguire, nelle zone aperte tra le colline
  creatures: [
    { kind: 'bison', count: 5, at: [34, 32], radius: 10 },
    { kind: 'moon-stag', count: 3, at: [-44, 30], radius: 12 },
    { kind: 'stone-giant', count: 1, at: [-4, -56], radius: 16 },
  ],
  pieceBudget: 3600,
});
