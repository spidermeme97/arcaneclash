// Avatar remoto: buffer circolare, interpolazione e modello stilizzato (due braccia, bastone).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RemoteAvatar, createStylizedWizard } from '../src/gameplay/modes/duel/remoteAvatar';
import { MaterialLibrary } from '../src/adapters/render/materials';

describe('RemoteAvatar', () => {
  it('interpola con ritardo e sopporta più pacchetti della capacità', () => {
    const scene = new THREE.Scene();
    const av = new RemoteAvatar(new MaterialLibrary(), scene, '#7a2d2d', '#e0c46a');
    av.teleport(new THREE.Vector3(0, 0, 0), 0);
    for (let i = 0; i < 100; i++) {
      av.push([i * 0.1, 0, 0], 0, 0);
      av.update(1 / 60);
    }
    expect(av.position.x).toBeGreaterThan(8);
    expect(av.position.x).toBeLessThan(10);
    const c = av.center(new THREE.Vector3());
    expect(c.y).toBeCloseTo(0.9);
    const tip = av.staffTip(new THREE.Vector3());
    expect(Number.isFinite(tip.y)).toBe(true);
    av.flinch(1);
    av.update(1 / 60);
    av.dispose(scene);
    expect(scene.children.length).toBe(0);
  });

  it('modello: due braccia, cappello, bastone; anima senza errori', () => {
    const m = createStylizedWizard(new MaterialLibrary());
    let meshes = 0;
    m.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes++;
    });
    expect(meshes).toBeGreaterThan(15);
    m.setColors('#3355aa', '#ddbb55');
    for (let t = 0; t < 2; t += 0.1) m.animate(t, 3, t / 2);
    m.flinch(1);
    m.animate(2.1, 0, 0);
    m.dispose();
  });
});
