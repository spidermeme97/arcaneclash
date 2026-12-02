// Tema "Ora d'oro": luce calda radente, ombre lunghe, colori saturi da dipinto.
import { defineTheme } from '../../src/sdk';

export default defineTheme({
  id: 'golden-hour',
  name: { it: "Ora d'oro", en: 'Golden hour' },
  sky: { top: '#4a82d2', horizon: '#ffd3a3', bottom: '#c9b49a', sunColor: '#fff0c8', sunSize: 0.6, cloudColor: '#fff1e2', cloudCover: 0.4, stars: 0, haze: 0.35 },
  sun: { elevation: 24, azimuth: 215, color: '#ffd29a', intensity: 3.4, shadowSoftness: 2.5, shadowIntensity: 0.85 },
  ambient: { sky: '#a9c4ff', ground: '#6b5a3e', intensity: 1.0, env: 0.55 },
  // nebbia più lontana e meno chiara: non deve lattiginare la media distanza né alimentare il bloom
  fog: { color: '#d9c4a8', near: 75, far: 330 },
  palette: {
    grassBase: '#3d6b2a',
    grassTip: '#b5d65e',
    grassDry: '#d9c06a',
    terrainLow: '#5f8a35',
    terrainHigh: '#8fa64a',
    path: '#b89a6b',
    rock: '#9a9286',
    brick: ['#c9b49b', '#b9a48a', '#d6c4aa'],
    stone: ['#a8a196', '#958e83', '#b8b0a3'],
    wood: '#7a5233',
    roof: ['#b5523b', '#a3482f', '#c0644a'],
    bark: '#5e4430',
    leaves: ['#4f8a34', '#6fa33d', '#3f7a2e', '#88b04a'],
    flowers: ['#ff5d5d', '#ffd23f', '#ffffff', '#c58cff', '#ff8fc7', '#ff7b39'],
    scorch: '#2b1d14',
    ice: '#bfe9ff',
    robe: ['#3b4fa0', '#d9b24c'],
    skin: '#f1c7a5',
  },
  materials: { roughness: 0.85, flatShading: false },
  post: {
    // bloom solo su magia ed emissivi: soglia ben sopra la luminanza delle superfici al sole
    exposure: 0.95, bloomStrength: 0.35, bloomRadius: 0.3, bloomThreshold: 1.8, saturation: 1.12, contrast: 1.06, warmth: 0.25, vignette: 0.3, grain: 0.025,
    // ombre fredde, luci calde: il classico look "ora d'oro" dipinto
    shadowTint: '#6f7a98', highlightTint: '#9c8a6e',
  },
  vfx: { fire: ['#fff2b0', '#ff9a3c', '#c2382b'], frost: '#9fe3ff', arcane: '#b48cff', lightning: '#bfe2ff', nature: '#9cff7a' },
  look: { wrap: 0.45, mottle: 0.4, rim: 0.3, translucency: 0.65, grassHeight: 1, grassWind: 1, foliageSway: 1, spellLight: 1, motes: 'pollen', moteColor: '#fff1b8' },
});
