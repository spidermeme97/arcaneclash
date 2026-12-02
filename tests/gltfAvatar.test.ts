import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { avatars, CLIPS, locomotionWeights } from '../src/gameplay/modes/duel/gltfAvatar';
import { MaterialLibrary } from '../src/adapters/render/materials';

describe('avatar animato', () => {
  it('pesi di locomozione: sommano a 1 e passano da fermo a corsa', () => {
    const w = { idle: 0, walk: 0, run: 0 };
    for (const v of [0, 1, 2.5, 4, 8]) {
      locomotionWeights(v, w);
      expect(w.idle + w.walk + w.run).toBeCloseTo(1);
    }
    expect(locomotionWeights(0, w).idle).toBe(1);
    expect(locomotionWeights(8, w).run).toBe(1);
  });

  it('il file CC0 contiene le clip usate e crea un avatar che si anima', async () => {
    const b = readFileSync('public/avatars/mage.glb');
    await avatars.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    expect(avatars.ready).toBe(true);
    const a = avatars.create(new MaterialLibrary());
    a.setColors('#3a2a6e', '#d9a84a');
    for (let i = 0; i < 30; i++) a.animate(i / 30, i < 15 ? 0 : 5, i > 20 ? 1 : 0);
    a.flinch(1);
    a.animate(1.1, 0, 0);
    const tip = a.staffTip.getWorldPosition(new THREE.Vector3());
    expect(Number.isFinite(tip.y)).toBe(true);
    const box = new THREE.Box3().setFromObject(a.group);
    expect(box.max.y - box.min.y).toBeGreaterThan(1.5);
    expect(Object.values(CLIPS).length).toBeGreaterThan(3);
    a.dispose();
  });
});
