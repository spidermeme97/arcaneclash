// Erba "che si tocca", densità per distanza, blocchi dell'erba.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GrassForces, MAX_PUSHERS } from '../src/systems/worldgen/grassForces';
import { Grass, grassDensityAt, GRASS_CHUNK } from '../src/systems/worldgen/grass';
import { ScorchField } from '../src/systems/worldgen/scorch';

describe('spinte sull\'erba', () => {
  it('inviluppo: sale in fretta, scende a zero alla fine', () => {
    expect(GrassForces.envelope(0, 1)).toBe(0);
    expect(GrassForces.envelope(0.08, 1)).toBeCloseTo(1, 5);
    expect(GrassForces.envelope(0.5, 1)).toBeGreaterThan(0);
    expect(GrassForces.envelope(0.5, 1)).toBeLessThan(1);
    expect(GrassForces.envelope(1, 1)).toBe(0);
  });

  it('slot 0 = giocatore, impulsi negli altri, si esauriscono', () => {
    const f = new GrassForces();
    f.setPlayer(2, 3, 1);
    f.impulse(10, 10, 4, 2, 0.5);
    f.update(0.05);
    const u = f.uniform.value;
    expect(u.length).toBe(MAX_PUSHERS);
    expect(u[0]!.x).toBe(2);
    expect(u[0]!.w).toBe(1);
    expect(u.some((v, i) => i > 0 && v.w > 0)).toBe(true);
    for (let i = 0; i < 20; i++) f.update(0.05);
    expect(u.slice(1).every((v) => v.w === 0)).toBe(true);
    expect(f.active).toBe(1);
  });

  it('un impulso vicino riusa lo stesso slot (vortice che si muove)', () => {
    const f = new GrassForces();
    for (let i = 0; i < 30; i++) f.impulse(i * 0.1, 0, 6, 1, 0.5);
    expect(f.active).toBe(1);
    for (let i = 0; i < 30; i++) f.impulse(i * 20, 0, 2, 1, 0.5);
    expect(f.active).toBeLessThanOrEqual(MAX_PUSHERS - 1);
  });

  it('clear azzera tutto', () => {
    const f = new GrassForces();
    f.impulse(0, 0, 3, 1, 1);
    f.update(0.1);
    f.clear();
    expect(f.uniform.value.every((v) => v.w === 0)).toBe(true);
  });
});

describe('prato a blocchi', () => {
  it('la densità cala con la distanza ma non sparisce', () => {
    expect(grassDensityAt(0)).toBe(1);
    expect(grassDensityAt(30)).toBeLessThan(1);
    expect(grassDensityAt(30)).toBeGreaterThan(grassDensityAt(60));
    expect(grassDensityAt(500)).toBeGreaterThan(0);
  });

  it('i fili sono divisi in blocchi con bounding sphere per il culling', () => {
    const forces = new GrassForces();
    const g = new Grass('test', 30, 3, 1, () => 0, (x) => x > 25, new ScorchField(), forces, true);
    expect(g.count).toBeGreaterThan(1000);
    const chunks = g.mesh.children as THREE.Mesh[];
    expect(chunks.length).toBeGreaterThan(4);
    let total = 0;
    for (const c of chunks) {
      const geo = c.geometry as THREE.InstancedBufferGeometry;
      expect(c.frustumCulled).toBe(true);
      expect(geo.boundingSphere!.radius).toBeLessThan(GRASS_CHUNK * 1.2);
      total += geo.instanceCount;
    }
    expect(total).toBe(g.count);
    // lontano dalla camera si disegna meno
    g.update(0.016, new THREE.Vector3(500, 0, 500));
    expect(g.drawn).toBeLessThan(g.count * 0.5);
    g.update(0.016, new THREE.Vector3(0, 0, 0));
    expect(g.drawn).toBeGreaterThan(g.count * 0.5);
    g.dispose();
  });
});
