// VFX senza GPU: preset, rampe, pool di particelle compattato, pool di sfere/luci, API compatibile.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PRESETS, SHAPES, lifeAlpha, presetShape, sampleRamp } from '../src/systems/vfx/presets';
import { ParticlePool } from '../src/systems/vfx/particles';
import { VfxSystem, VFX_LIGHTS } from '../src/systems/vfx/vfx';
import { LightPool } from '../src/systems/vfx/effects';
import { grassForces } from '../src/systems/worldgen/grassForces';

describe('preset', () => {
  it('ogni preset ha forma valida e colori/rampe nel formato giusto', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      expect(SHAPES, id).toContain(presetShape(p));
      for (const c of [...p.colors, ...(p.ramp ?? [])]) expect(c, id).toMatch(/^(#[0-9a-fA-F]{6}|theme:[a-z]+\d*)$/);
      expect(p.life[0]).toBeLessThanOrEqual(p.life[1]);
      if (p.ramp) expect(p.ramp.length).toBeLessThanOrEqual(6);
    }
  });

  it('rampa: estremi e interpolazione', () => {
    const stops = new Float32Array([1, 1, 1, 1, 0, 0, 0, 0, 0]);
    const out = { r: 0, g: 0, b: 0 };
    sampleRamp(stops, 0, 3, 0, out);
    expect(out).toEqual({ r: 1, g: 1, b: 1 });
    sampleRamp(stops, 0, 3, 0.25, out);
    expect(out.r).toBeCloseTo(1);
    expect(out.g).toBeCloseTo(0.5);
    sampleRamp(stops, 0, 3, 1, out);
    expect(out.r).toBeLessThan(0.01);
    // con offset (tabella di rampe)
    const table = new Float32Array([9, 9, 9, ...stops]);
    sampleRamp(table, 3, 3, 0, out);
    expect(out.r).toBe(1);
  });

  it('opacità sulla vita: compare e svanisce', () => {
    expect(lifeAlpha(0)).toBeGreaterThan(0);
    expect(lifeAlpha(0.3)).toBe(1);
    expect(lifeAlpha(0.95)).toBeLessThan(0.2);
    expect(lifeAlpha(1)).toBe(0);
  });
});

describe('pool di particelle', () => {
  it('compatta le vive all\'inizio dei buffer e le fa morire', () => {
    const pool = new ParticlePool(500);
    const style = { ramp: -1, colors: new Float32Array([1, 0.5, 0]), colorCount: 1, tint: false };
    pool.spawn(PRESETS['fire-burst']!, new THREE.Vector3(1, 2, 3), null, style, 1, 1);
    pool.update(0.016);
    const n = pool.alive;
    expect(n).toBe(PRESETS['fire-burst']!.count);
    const geo = pool.mesh.geometry as THREE.InstancedBufferGeometry;
    expect(geo.instanceCount).toBe(n);
    const P = (geo.attributes.aPos as THREE.InstancedBufferAttribute).array as Float32Array;
    for (let i = 0; i < n * 4; i++) expect(Number.isFinite(P[i])).toBe(true);
    for (let i = 0; i < 200; i++) pool.update(0.016);
    expect(pool.alive).toBe(0);
  });

  it('non supera la capacità (ring buffer)', () => {
    const pool = new ParticlePool(50);
    const style = { ramp: -1, colors: new Float32Array(3), colorCount: 0, tint: false };
    for (let i = 0; i < 10; i++) pool.spawn(PRESETS.sparks!, new THREE.Vector3(), null, style, 1, 1);
    pool.update(0.01);
    expect(pool.alive).toBeLessThanOrEqual(50);
  });

  it('orbite: il centro si sposta con il vortice', () => {
    const pool = new ParticlePool(100);
    const style = { ramp: -1, colors: new Float32Array(3), colorCount: 0, tint: false };
    pool.spawn(PRESETS.vortex!, new THREE.Vector3(0, 0, 0), null, style, 1, 1);
    pool.moveOrbitCenters(new THREE.Vector3(0, 0, 0), new THREE.Vector3(20, 0, 0), 3);
    pool.update(0.016);
    const P = ((pool.mesh.geometry as THREE.InstancedBufferGeometry).attributes.aPos as THREE.InstancedBufferAttribute).array as Float32Array;
    expect(P[0]!).toBeGreaterThan(15);
  });
});

describe('VfxSystem', () => {
  const cam = new THREE.PerspectiveCamera();

  it('numero di luci fisso (niente ricompilazioni) e ridotto', () => {
    const vfx = new VfxSystem(cam, 1000);
    let lights = 0;
    vfx.group.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight) lights++;
    });
    expect(lights).toBe(VFX_LIGHTS);
    expect(VFX_LIGHTS).toBeLessThanOrEqual(3);
  });

  it('burst con colore dell\'incantesimo e preset sconosciuto', () => {
    const vfx = new VfxSystem(cam, 1000);
    vfx.burst('cast-flash', new THREE.Vector3(), { color: '#ff0000' });
    vfx.burst('non-esiste', new THREE.Vector3());
    vfx.update(0.016, 720);
    expect(vfx.particleCount).toBeGreaterThan(0);
  });

  it('le sfere vengono dal pool e vi tornano', () => {
    const vfx = new VfxSystem(cam, 100);
    const a = vfx.orb('#ff8800', 0.3);
    a.setPosition(new THREE.Vector3(1, 1, 1));
    a.setScale(0.5);
    a.setOpacity(0.5);
    a.dispose();
    const b = vfx.orb('#00ff00', 0.2);
    expect(b).toBe(a);
    b.dispose();
    b.dispose(); // doppio dispose innocuo
    const bubble = vfx.bubble('#88aaff', 3, 0.2);
    const core = vfx.darkCore('#aa66ff', 0.3);
    expect(bubble.object.visible && core.object.visible).toBe(true);
    vfx.clear();
    expect(bubble.object.visible || core.object.visible).toBe(false);
  });

  it('onde d\'urto, fulmini, lampi e gelo non lanciano e piegano l\'erba', () => {
    const vfx = new VfxSystem(cam, 500);
    grassForces.clear();
    vfx.shockwave(new THREE.Vector3(), 4, '#ffaa00');
    vfx.bolt(new THREE.Vector3(0, 10, 0), new THREE.Vector3(5, 0, 2), '#bfe2ff', 3);
    for (let i = 0; i < 10; i++) vfx.flashLight(new THREE.Vector3(i, 0, 0), '#ffffff', 50, 10, 0.3);
    vfx.burst('frost-burst', new THREE.Vector3(), { count: 1.5 });
    grassForces.update(0.016);
    expect(grassForces.active).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) vfx.update(1 / 60);
    expect(vfx.particleCount).toBe(0);
  });

  it('color() memorizza le chiavi esadecimali', () => {
    const vfx = new VfxSystem(cam, 10);
    expect(vfx.color('#123456')).toBe(vfx.color('#123456'));
  });
});

describe('luci dei lampi', () => {
  it('intensità con tetto, durata breve, ridotta con reduceFlashes', () => {
    const pool = new LightPool(new THREE.Group(), 3);
    pool.scale = 3;
    pool.flash(new THREE.Vector3(), '#ffffff', 500, 20, 2);
    pool.update(0.0001, 0);
    const peak = Math.max(...pool.slots.map((s) => s.light.intensity));
    expect(peak).toBeLessThanOrEqual(LightPool.MAX_FLASH);
    for (let i = 0; i < 30; i++) pool.update(1 / 60, i / 60);
    expect(pool.slots.every((s) => s.light.intensity === 0)).toBe(true);
    pool.reduce = true;
    pool.flash(new THREE.Vector3(), '#ffffff', 500, 20, 0.3);
    pool.update(0.0001, 0);
    expect(Math.max(...pool.slots.map((s) => s.light.intensity))).toBeLessThanOrEqual(LightPool.MAX_FLASH * 0.3 + 1e-6);
  });

  it('i temi tengono il bloom sopra le superfici illuminate', async () => {
    const themes = import.meta.glob('../content/themes/*.ts', { eager: true, import: 'default' }) as Record<string, { id: string; post: { bloomThreshold: number; bloomStrength: number; exposure: number } }>;
    for (const t of Object.values(themes)) {
      expect(t.post.bloomThreshold, t.id).toBeGreaterThanOrEqual(1.3);
      expect(t.post.bloomStrength, t.id).toBeLessThanOrEqual(0.5);
      if (t.id !== 'arcane-night') expect(t.post.exposure, t.id).toBeLessThanOrEqual(1);
    }
  });
});

describe('scie a nastro', () => {
  it('crescono, svaniscono dopo il rilascio e liberano lo slot', async () => {
    const { TrailPool } = await import('../src/systems/vfx/trails');
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 2, 10);
    const pool = new TrailPool(cam, 2, 8);
    const a = pool.trail('#ff8a3c', 0.3);
    const p = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      a.push(p.set(i * 0.5, 1, 0));
      pool.update(1 / 60);
    }
    expect(pool.activeCount).toBe(1);
    a.release();
    for (let i = 0; i < 30; i++) pool.update(1 / 60);
    expect(pool.activeCount).toBe(0);
  });
  it('pool pieno: maniglia muta, nessun errore', async () => {
    const { TrailPool } = await import('../src/systems/vfx/trails');
    const pool = new TrailPool(new THREE.PerspectiveCamera(), 1, 4);
    pool.trail('#fff', 0.1);
    const b = pool.trail('#fff', 0.1);
    expect(() => b.push(new THREE.Vector3())).not.toThrow();
  });
});

describe('telegrafi a terra', () => {
  it('compaiono con set() e spariscono da soli se non aggiornati', async () => {
    const { GroundMarks } = await import('../src/systems/vfx/decals');
    const m = new GroundMarks(2);
    const h = m.acquire();
    h.set(0, 0, 0, 1.5, '#ff0000', 0.5);
    m.update(0.016);
    expect(m.visibleCount).toBe(1);
    for (let i = 0; i < 20; i++) m.update(0.016);
    expect(m.visibleCount).toBe(0);
    h.release();
    m.acquire();
    m.acquire();
    expect(() => m.acquire().set(0, 0, 0, 1, '#fff', 1)).not.toThrow();
  });
});
