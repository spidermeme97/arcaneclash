// Test del rendering senza GPU: risoluzione dinamica, aggancio delle ombre, tema risolto, geometrie e
// patch degli shader (verifica che ogni iniezione trovi il suo punto d'aggancio in three).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DynamicResolution, DYNRES_LEVELS } from '../src/adapters/render/dynres';
import { snapShadowCenter } from '../src/adapters/render/shadowSnap';
import { resolveLook } from '../src/adapters/render/look';
import { createBevelBoxGeometry, createCanopyGeometry, createFlowerGeometry, createRockGeometry, createTrunkGeometry } from '../src/adapters/render/geometry';
import { stylize, type StylizeKind } from '../src/adapters/render/stylize';
import { FinalShader } from '../src/adapters/render/grade';
import { MaterialLibrary } from '../src/adapters/render/materials';
import { themeSchema, type ThemeDefinition } from '../src/sdk';

const themes = import.meta.glob('../content/themes/*.ts', { eager: true, import: 'default' });

function run(d: DynamicResolution, dt: number, seconds: number): number {
  let changes = 0;
  for (let t = 0; t < seconds; t += dt) if (d.update(dt)) changes++;
  return changes;
}

describe('risoluzione dinamica', () => {
  it('a 60 Hz stabili resta al 100%', () => {
    const d = new DynamicResolution();
    expect(run(d, 1 / 60, 20)).toBe(0);
    expect(d.scale).toBe(1);
  });

  it('scende sotto carico e risale con vsync a 60 Hz', () => {
    const d = new DynamicResolution();
    run(d, 1 / 35, 4);
    expect(d.scale).toBeLessThan(1);
    // il frame torna a 16.7 ms (vsync): deve poter risalire (prima era impossibile con soglia 1/70)
    run(d, 1 / 60, 30);
    expect(d.scale).toBe(1);
  });

  it('rispetta l\'intervallo minimo tra due cambi', () => {
    const d = new DynamicResolution({ cooldown: 3 });
    const changes = run(d, 1 / 20, 4);
    expect(changes).toBeLessThanOrEqual(1);
    expect(DYNRES_LEVELS).toContain(d.scale);
  });

  it('ignora uno scatto isolato', () => {
    const d = new DynamicResolution();
    run(d, 1 / 60, 3);
    d.update(0.5);
    run(d, 1 / 60, 2);
    expect(d.scale).toBe(1);
  });
});

describe('ombre agganciate ai texel', () => {
  const dir = new THREE.Vector3(0.4, 0.7, 0.3).normalize();
  const ax = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
  const ay = new THREE.Vector3().crossVectors(dir, ax);

  it('il centro agganciato cade sulla griglia dei texel nello spazio luce', () => {
    const texel = 84 / 2048;
    const out = new THREE.Vector3();
    for (let i = 0; i < 50; i++) {
      const c = new THREE.Vector3(Math.random() * 100 - 50, Math.random() * 5, Math.random() * 100 - 50);
      snapShadowCenter(c, dir, texel, out);
      const kx = out.dot(ax) / texel;
      const ky = out.dot(ay) / texel;
      expect(Math.abs(kx - Math.round(kx))).toBeLessThan(1e-3);
      expect(Math.abs(ky - Math.round(ky))).toBeLessThan(1e-3);
      expect(out.distanceTo(c)).toBeLessThan(texel);
    }
  });

  it('piccoli spostamenti lungo la luce non cambiano la griglia', () => {
    const texel = 0.05;
    const a = snapShadowCenter(new THREE.Vector3(3, 0, 4), dir, texel, new THREE.Vector3());
    const b = snapShadowCenter(new THREE.Vector3(3, 0, 4).addScaledVector(dir, 2), dir, texel, new THREE.Vector3());
    expect(a.dot(ax)).toBeCloseTo(b.dot(ax), 4);
  });
});

describe('temi e parametri di resa', () => {
  it.each(Object.entries(themes))('%s: valido e risolto con valori sensati', (_p, raw) => {
    const t = themeSchema.parse(raw) as ThemeDefinition;
    const l = resolveLook(t);
    expect(l.spellLight).toBeGreaterThan(0);
    expect(l.shadowIntensity).toBeGreaterThanOrEqual(0);
    expect(l.shadowIntensity).toBeLessThanOrEqual(1);
    expect(['none', 'pollen', 'fireflies', 'petals']).toContain(l.motes);
  });

  it('i campi nuovi sono facoltativi (un tema minimo resta valido)', () => {
    const base = themeSchema.parse(Object.values(themes)[0]) as ThemeDefinition;
    const { look: _look, ...rest } = base;
    const minimal = { ...rest, sky: { ...base.sky, moon: undefined, haze: undefined }, post: { ...base.post, paper: undefined } };
    const parsed = themeSchema.safeParse(minimal);
    expect(parsed.success).toBe(true);
    const l = resolveLook(parsed.data as ThemeDefinition);
    expect(l.paper).toBe(0);
    expect(l.motes).toBe('pollen');
  });

  it('la notte è davvero buia e gli incantesimi fanno più luce', () => {
    const night = Object.values(themes).map((t) => themeSchema.parse(t) as ThemeDefinition).find((t) => t.id === 'arcane-night');
    expect(night).toBeDefined();
    expect(night!.sun.intensity).toBeLessThan(1);
    expect(night!.ambient.intensity).toBeLessThan(0.8);
    expect(resolveLook(night!).spellLight).toBeGreaterThan(1.5);
  });
});

describe('geometrie procedurali', () => {
  it('cubo smussato: 44 triangoli, normali unitarie, posizioni coerenti con corner/axis', () => {
    const g = createBevelBoxGeometry(0.04);
    expect(g.index!.count / 3).toBe(44);
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const c = g.attributes.aCorner as THREE.BufferAttribute;
    const a = g.attributes.aAxis as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
      for (const k of ['X', 'Y', 'Z'] as const) {
        const expected = c[`get${k}`](i) * (0.5 - 0.04) + a[`get${k}`](i) * 0.04;
        expect(p[`get${k}`](i)).toBeCloseTo(expected, 5);
      }
    }
    // tutti i triangoli rivolti verso l'esterno
    const idx = g.index!;
    const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let t = 0; t < idx.count; t += 3) {
      v0.fromBufferAttribute(p, idx.getX(t));
      v1.fromBufferAttribute(p, idx.getX(t + 1));
      v2.fromBufferAttribute(p, idx.getX(t + 2));
      nn.subVectors(v1, v0).cross(v2.clone().sub(v0));
      const centroid = v0.clone().add(v1).add(v2).divideScalar(3);
      expect(nn.dot(centroid)).toBeGreaterThan(0);
    }
  });

  it('chiome, tronchi, rocce e fiori hanno colori per vertice e sono deterministici', () => {
    for (const g of [createCanopyGeometry(1), createTrunkGeometry(2), createRockGeometry(3), createFlowerGeometry()]) {
      expect(g.attributes.color).toBeDefined();
      expect(g.attributes.position!.count).toBeGreaterThan(10);
      expect(g.boundingSphere).not.toBeNull();
    }
    const a = createCanopyGeometry(7).attributes.position as THREE.BufferAttribute;
    const b = createCanopyGeometry(7).attributes.position as THREE.BufferAttribute;
    expect(Array.from(a.array as Float32Array).slice(0, 30)).toEqual(Array.from(b.array as Float32Array).slice(0, 30));
    expect(createFlowerGeometry().attributes.aPetal).toBeDefined();
    // una chioma resta leggera (budget poligoni)
    expect(createCanopyGeometry(1, 8, 1).attributes.position!.count / 3).toBeLessThan(800);
  });
});

/** Simula la compilazione: applica onBeforeCompile ai sorgenti di three e risolve gli include. */
function patched(material: THREE.Material, lib: 'physical' | 'standard'): { vs: string; fs: string } {
  const src = THREE.ShaderLib[lib];
  const shader = { uniforms: THREE.UniformsUtils.clone(src.uniforms), vertexShader: src.vertexShader, fragmentShader: src.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return { vs: shader.vertexShader, fs: shader.fragmentShader };
}

describe('patch stilizzate degli shader', () => {
  const kinds: StylizeKind[] = ['plain', 'terrain', 'piece', 'leaves', 'bark', 'rock', 'flower', 'crystal'];

  it.each(kinds)('%s: tutte le iniezioni trovano il punto d\'aggancio', (kind) => {
    const m = new THREE.MeshStandardMaterial();
    stylize(m, { kind, extraUniforms: { uMoss: { value: new THREE.Color() } } });
    const { vs, fs } = patched(m, 'physical');
    expect(vs).toContain('varying vec3 vMmWorld;');
    expect(vs).toContain('vMmWorld = (modelMatrix * mmW).xyz;');
    expect(fs).toContain('varying vec3 vMmWorld;');
    // luce avvolgente: il chunk fisico è stato sostituito e contiene il termine wrap
    expect(fs).not.toContain('#include <lights_physical_pars_fragment>');
    expect(fs).toContain('mmWrapNL');
    if (kind === 'piece') {
      expect(vs).toContain('attribute vec4 aFx;');
      expect(vs).toContain('transformed = mmLocal / mmSc;');
      expect(fs).toContain('roughnessFactor = mix(roughnessFactor, 0.18, mmFrost);');
    }
    if (kind === 'leaves' || kind === 'bark' || kind === 'flower') expect(vs).toContain('inverse(mmIM)');
    if (kind === 'crystal') expect(fs).toContain('mmPulse');
    // ogni variabile mm dichiarata una sola volta nell'intestazione
    expect(fs.split('varying vec3 vMmWorld;').length - 1).toBe(1);
    expect(vs.split('varying vec3 vMmWorld;').length - 1).toBe(1);
  });

  it('chiavi di cache dei programmi distinte per tipo', () => {
    const keys = kinds.map((kind) => {
      const m = new THREE.MeshStandardMaterial();
      stylize(m, { kind });
      return m.customProgramCacheKey();
    });
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('la libreria materiali usa MeshPhysical solo per il cristallo', () => {
    const lib = new MaterialLibrary();
    let physical = 0;
    for (const m of lib.all()) if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) physical++;
    expect(physical).toBe(1);
    expect((lib.get('crystal') as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial).toBe(true);
    expect((lib.get('crystal') as THREE.MeshPhysicalMaterial).transmission).toBe(0);
  });
});

describe('passo finale', () => {
  it('non include i chunk di tone mapping di three (evita ridefinizioni)', () => {
    expect(FinalShader.fragmentShader).not.toContain('#include <tonemapping_pars_fragment>');
    expect(FinalShader.fragmentShader).not.toContain('toneMappingExposure');
    // la grana viene dopo l'antialiasing
    const fs = FinalShader.fragmentShader;
    expect(fs.indexOf('uGrain')).toBeGreaterThan(-1);
    expect(fs.lastIndexOf('* uGrain')).toBeGreaterThan(fs.indexOf('FXAA'));
  });
});
