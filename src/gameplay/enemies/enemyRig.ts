// Aspetto di un mago nemico: riusa il mago stilizzato dell'avversario del duello (createStylizedWizard) con
// i colori del livello, più tre segnali per il giocatore che le impostazioni grafiche non tolgono mai:
//  · la sfera di carica sulla punta del bastone (colore dell'incantesimo, cresce durante la carica);
//  · lo scudo direzionale quando para;
//  · la barra della vita sopra la testa.
import * as THREE from 'three';
import type { MaterialLibrary } from '../../adapters/render/materials';
import { createStylizedWizard, type AvatarModel } from '../modes/duel/remoteAvatar';
import { createAvatar } from '../modes/duel/gltfAvatar';
import { ShieldModel } from '../../systems/player/shieldModel';

// la barra ha una grandezza fissa sullo schermo (sizeAttenuation spento): leggibile anche da lontano
const BAR_W = 0.09;
const BAR_H = 0.012;
const BAR_PAD = 0.005;
const BAR_Y = 2.4;

export interface EnemyRig {
  /** posizione e rotazione nel mondo */
  root: THREE.Group;
  /** perno per la caduta quando viene abbattuto */
  pivot: THREE.Group;
  model: AvatarModel;
  shield: ShieldModel;
  orb: THREE.Mesh;
  orbMat: THREE.MeshBasicMaterial;
  bar: THREE.Group;
  barFill: THREE.Sprite;
  dispose(): void;
}

export function buildEnemyRig(materials: MaterialLibrary, scene: THREE.Scene, robe: string, trim: string, shieldColor: string): EnemyRig {
  const root = new THREE.Group();
  root.name = 'enemy';
  const pivot = new THREE.Group();
  root.add(pivot);
  const model = createAvatar(materials, createStylizedWizard);
  model.setColors(robe, trim);
  pivot.add(model.group);

  // sfera di carica (in scena: segue la punta del bastone)
  const orbGeo = new THREE.IcosahedronGeometry(0.5, 2);
  const orbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const orb = new THREE.Mesh(orbGeo, orbMat);
  orb.visible = false;
  orb.renderOrder = 5;

  // barra della vita (sprite: guardano sempre la camera)
  const bar = new THREE.Group();
  bar.position.y = BAR_Y;
  const bgMat = new THREE.SpriteMaterial({ color: 0x120c0c, transparent: true, opacity: 0.75, depthWrite: false, sizeAttenuation: false });
  const fillMat = new THREE.SpriteMaterial({ color: 0xe0574a, transparent: true, opacity: 0.95, depthWrite: false, sizeAttenuation: false });
  const bg = new THREE.Sprite(bgMat);
  bg.scale.set(BAR_W + BAR_PAD, BAR_H + BAR_PAD, 1);
  bg.renderOrder = 7;
  const barFill = new THREE.Sprite(fillMat);
  barFill.scale.set(BAR_W, BAR_H, 1);
  barFill.renderOrder = 8;
  bar.add(bg, barFill);
  root.add(bar);

  const shield = new ShieldModel(shieldColor, 0.75);
  scene.add(root, orb, shield.mesh);

  return {
    root, pivot, model, shield, orb, orbMat, bar, barFill,
    dispose: () => {
      scene.remove(root, orb, shield.mesh);
      model.dispose();
      shield.dispose();
      orbGeo.dispose();
      orbMat.dispose();
      bgMat.dispose();
      fillMat.dispose();
    },
  };
}

/** Riempimento della barra della vita (0..1): si accorcia da destra, il bordo sinistro resta fermo. */
export function setEnemyBar(rig: EnemyRig, frac: number): void {
  const w = Math.max(0.0001, BAR_W * Math.max(0, Math.min(1, frac)));
  rig.barFill.scale.x = w;
  // centro dello sprite in unità della sua larghezza: il bordo sinistro coincide con quello dello sfondo
  rig.barFill.center.x = BAR_W / 2 / w;
}
