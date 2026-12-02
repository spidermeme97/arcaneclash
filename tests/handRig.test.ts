import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HandRig, loadHandAssets, palmSide, rigReady } from '../src/systems/player/handRig';
import { POSES, synthHand } from './helpers/synthHand';

const mat = new THREE.MeshStandardMaterial();

/** 21 punti come li prepara ProceduralHand (x e y capovolte, scala 1.9) */
function points(pose: keyof typeof POSES): THREE.Vector3[] {
  const { world } = synthHand(POSES[pose]!);
  return Array.from({ length: 21 }, (_, i) => new THREE.Vector3(-world[i * 3]! * 1.9, -world[i * 3 + 1]! * 1.9, world[i * 3 + 2]! * 1.9));
}

describe('mani riggate', () => {
  beforeAll(async () => {
    await loadHandAssets();
  });

  it('i modelli si caricano e hanno lo scheletro completo', () => {
    expect(rigReady('hand-left')).toBe(true);
    expect(rigReady('hand-right')).toBe(true);
    expect(rigReady('glove-left')).toBe(true);
    const l = new HandRig('hand-left', mat);
    const r = new HandRig('hand-right', mat);
    expect(l.meshes.length).toBeGreaterThan(0);
    // mani speculari: il palmo sta dalla parte opposta rispetto alla stessa base
    expect(l.palmSign).toBe(-r.palmSign);
    expect(l.length).toBeGreaterThan(0.03);
  });

  it('pose: polso sul landmark 0 e falangi allineate ai landmark', () => {
    // il verso del palmo è una proprietà della mano: si legge dal pugno e vale per tutte le pose
    const side = Math.sign(palmSide(points('fist')));
    expect(side).not.toBe(0);
    for (const pose of ['open', 'fist', 'point'] as const) {
      const p = points(pose);
      const parent = new THREE.Group();
      // il modello con lo stesso verso del palmo dei punti
      const kinds = ['hand-left', 'hand-right'] as const;
      const rig = kinds.map((k) => new HandRig(k, mat)).find((h) => h.palmSign === side)!;
      parent.add(rig.root);
      rig.pose(p);
      const bones: THREE.Bone[] = [];
      rig.root.traverse((o) => {
        if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
      });
      const pos = (n: string) => bones.find((b) => b.name.replace(/_[LR]$/, '') === n)!.getWorldPosition(new THREE.Vector3());
      expect(pos('Wrist').distanceTo(p[0]!)).toBeLessThan(1e-3);
      // direzione indice intermedio → distale
      const d = pos('Index_Distal').sub(pos('Index_Intermediate')).normalize();
      const t = p[7]!.clone().sub(p[6]!).normalize();
      expect(d.dot(t)).toBeGreaterThan(0.99);
    }
  });

  it('curl chiude le dita verso il palmo', () => {
    const rig = new HandRig('hand-left', mat);
    const g = new THREE.Group();
    g.add(rig.root);
    rig.orient(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), 1);
    const tip = () => {
      let b: THREE.Object3D | undefined;
      rig.root.traverse((o) => {
        if (o.name.startsWith('Middle_Tip')) b = o;
      });
      return b!.getWorldPosition(new THREE.Vector3());
    };
    const open = tip();
    rig.curl(1);
    const closed = tip();
    // nocche in avanti (-z): chiusa, la punta del medio torna indietro sotto il palmo
    expect(closed.z).toBeGreaterThan(open.z + 0.05);
    expect(closed.y).toBeLessThan(0);
  });
});
