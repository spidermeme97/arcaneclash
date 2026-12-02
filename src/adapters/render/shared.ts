// Uniform condivisi da tutti gli shader stilizzati (tempo, vento, sole, parametri del tema).
// Sono oggetti { value } condivisi per riferimento: aggiornarli qui aggiorna ogni materiale.
import * as THREE from 'three';

export const shared = {
  uTime: { value: 0 },
  /** direzione e forza del vento (xz) */
  uWind: { value: new THREE.Vector2(0.8, 0.45) },
  /** direzione verso il sole (normalizzata) */
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  /** colori dell'emisfero (cielo/terra) già moltiplicati per l'intensità */
  uSkyAmb: { value: new THREE.Color(0.5, 0.6, 0.8) },
  uGroundAmb: { value: new THREE.Color(0.3, 0.25, 0.2) },
  uWrap: { value: 0.4 },
  uMottle: { value: 0.35 },
  uRim: { value: 0.25 },
  uTranslucency: { value: 0.5 },
  uFoliageSway: { value: 1 },
  uGrassWind: { value: 1 },
};

export type SharedUniforms = typeof shared;
