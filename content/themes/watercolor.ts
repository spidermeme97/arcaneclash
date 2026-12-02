// Tema "Acquerello": pastelli chiari, ombre morbidissime e lilla, carta, bordi di pigmento e tratto che trema.
import { defineTheme } from '../../src/sdk';

export default defineTheme({
  id: 'watercolor',
  name: { it: 'Acquerello', en: 'Watercolour' },
  sky: { top: '#8fbfe8', horizon: '#f7ecdc', bottom: '#e8dccb', sunColor: '#fffaf0', sunSize: 0.4, cloudColor: '#ffffff', cloudCover: 0.5, stars: 0, haze: 0.55 },
  sun: { elevation: 48, azimuth: 160, color: '#fff4e2', intensity: 2.4, shadowSoftness: 5, shadowIntensity: 0.55 },
  ambient: { sky: '#e6f0ff', ground: '#d8c6a6', intensity: 1.4, env: 0.8 },
  fog: { color: '#e4d9c7', near: 65, far: 310 },
  palette: {
    grassBase: '#8fb87a',
    grassTip: '#d6e8a8',
    grassDry: '#efe0a8',
    terrainLow: '#a9c98e',
    terrainHigh: '#c7d6a0',
    path: '#e3cfa8',
    rock: '#c4bcb0',
    brick: ['#efe3d2', '#e6d6c0', '#f4ebdf'],
    stone: ['#cfc8bd', '#bfb7ab', '#dbd4c9'],
    wood: '#a98563',
    roof: ['#e08a74', '#d87a66', '#eba08c'],
    bark: '#9a7a5e',
    leaves: ['#9cc98a', '#b5d89a', '#86b977', '#c6e2a2'],
    flowers: ['#ff9aa2', '#ffdac1', '#b5ead7', '#c7ceea', '#fff1a8'],
    scorch: '#6b5a50',
    ice: '#dff4ff',
    robe: ['#7f9fd6', '#f2d48a'],
    skin: '#f6d8c0',
  },
  materials: { roughness: 1, flatShading: false },
  post: {
    exposure: 0.98, bloomStrength: 0.25, bloomRadius: 0.3, bloomThreshold: 2.0, saturation: 0.92, contrast: 0.92, warmth: 0.08, vignette: 0.25, grain: 0.02,
    shadowTint: '#8a86a8', highlightTint: '#8a8478',
    paper: 0.85, edgeDarken: 0.8, posterize: 7, wobble: 0.6,
  },
  vfx: { fire: ['#fff4d6', '#ffb27a', '#f2705e'], frost: '#a8e6ff', arcane: '#c3a6ff', lightning: '#d8efff', nature: '#a8f0a0' },
  look: { wrap: 0.75, mottle: 0.7, rim: 0.15, translucency: 0.4, grassHeight: 0.8, grassWind: 0.8, foliageSway: 0.8, spellLight: 1, motes: 'petals', moteColor: '#ffc4cf' },
});
