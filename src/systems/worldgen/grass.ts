// Prato istanziato su GPU, diviso in blocchi con frustum culling e densità che cala con la distanza.
// Materiale Lambert con patch: riceve le ombre del sole e la luce degli incantesimi, vento a onde,
// fili che si piegano lontano dal giocatore e dagli impatti (grassForces), traslucenza controsole,
// sfumatura base→punta e macchie di colore in spazio mondo. Bruciature condivise con il terreno.
import * as THREE from 'three';
import { LIT_SOFT_CAP } from '../../adapters/render/stylize';
import type { ThemeDefinition } from '../../sdk';
import { Rng } from '../../kernel/rng';
import { SCORCH_GLSL, type ScorchField } from './scorch';
import { shared } from '../../adapters/render/shared';
import { Noise2D } from './noise';
import { resolveLook } from '../../adapters/render/look';
import { MAX_PUSHERS, type GrassForces } from './grassForces';

export const GRASS_CHUNK = 18;

const VERT_HEAD = /* glsl */ `
attribute vec4 aBlade;   // x, y, z, yaw
attribute vec4 aBladeB;  // scala, tinta secca, macchia, rigoglio (precalcolati su CPU)
uniform float uTime;
uniform vec2 uWind;
uniform float uGrassWind;
uniform float uGrassHeight;
uniform vec4 uPush[${MAX_PUSHERS}];
${SCORCH_GLSL}
varying float vGT;
varying float vGTint;
varying float vGBurn;
varying float vGBend;
varying vec3 vGWorld;
varying float vGPatch;
varying float vGLush;
`;

const VERT_NORMAL = /* glsl */ `
  vec3 gBase = aBlade.xyz;
  float gBurn = scorchAt(gBase.xz);
  float gH = aBladeB.x * uGrassHeight * (1.0 - gBurn * 0.85);
  float gT = uv.y;
  float gc = cos(aBlade.w), gs = sin(aBlade.w);
  vec2 gFwd = vec2(-gs, gc);
  float gDist = distance(cameraPosition.xz, gBase.xz);
  // più lontano = meno fili ma più larghi (densità percepita costante)
  float gWide = mix(1.0, 2.2, smoothstep(10.0, 55.0, gDist));
  // vento: onde che viaggiano lungo la direzione del vento + tremolio
  vec2 gWd = normalize(uWind + vec2(1e-4));
  float gWave = sin(dot(gBase.xz, gWd) * 0.32 - uTime * 2.1) * 0.5 + 0.5;
  gWave *= 0.55 + 0.45 * sin(gBase.x * 0.17 + gBase.z * 0.11 + uTime * 0.6);
  float gFl = sin(uTime * 3.7 + gBase.x * 1.3 + gBase.z * 0.7) * 0.08;
  vec2 gBend = uWind * (0.18 + gWave * 0.55 + gFl) * uGrassWind;
  // piega naturale casuale del filo
  gBend += gFwd * (aBladeB.y - 0.3) * 0.25;
  // spinte: giocatore, esplosioni, vortici
  float gPress = 0.0;
  for (int i = 0; i < ${MAX_PUSHERS}; i++) {
    vec4 p = uPush[i];
    if (p.w <= 0.0) continue;
    vec2 d = gBase.xz - p.xy;
    float l = length(d);
    float f = (1.0 - smoothstep(p.z * 0.35, p.z, l)) * p.w;
    gBend += (d / max(l, 0.05)) * f * 1.6;
    gPress += f;
  }
  float gB = length(gBend);
  gBend *= min(1.0, 1.4 / max(gB, 1e-3));
  gB = min(gB, 1.4);
  vec3 gLocal = position;
  float gY = gLocal.y * gH * (1.0 - 0.38 * gB * gB / 1.96 - 0.25 * min(gPress, 1.0));
  // ciuffo ruotato per istanza; da lontano si allarga (radici comprese) per coprire di più
  vec2 gL = vec2(gLocal.x * gc - gLocal.z * gs, gLocal.x * gs + gLocal.z * gc) * gWide;
  vec2 gXZ = gL + gBend * gH * gT * gT;
  vec3 gPos = gBase + vec3(gXZ.x, gY, gXZ.y);
  // normale: quella del filo inclinata verso l'alto (si fonde con il terreno)
  vec3 gNb = vec3(normal.x * gc - normal.z * gs, 0.0, normal.x * gs + normal.z * gc);
  vec3 gN = normalize(gNb * 0.35 + vec3(0.0, 1.0, 0.0) + vec3(gBend.x, 0.0, gBend.y) * 0.3);
  objectNormal = gN;
  vGT = gT; vGTint = aBladeB.y; vGBurn = gBurn; vGBend = gB; vGWorld = gPos;
  vGPatch = aBladeB.z;
  vGLush = aBladeB.w;
`;

const FRAG_HEAD = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uTip;
uniform vec3 uDry;
uniform vec3 uScorchColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform float uTranslucency;
varying float vGT;
varying float vGTint;
varying float vGBurn;
varying float vGBend;
varying vec3 vGWorld;
varying float vGPatch;
varying float vGLush;
`;

const FRAG_COLOR = /* glsl */ `
  {
    float patchN = vGPatch;
    float lush = vGLush;
    vec3 base = mix(uBase, uBase * vec3(0.8, 0.95, 0.75), lush * 0.5);
    vec3 tip = mix(uTip, uDry, smoothstep(0.45, 0.85, patchN) * 0.6 + vGTint * 0.35);
    vec3 c = mix(base, tip, smoothstep(0.05, 1.0, vGT) * 0.82);
    // punte che si accendono quando il filo si piega (onde di vento visibili)
    c *= 1.0 + vGBend * 0.18 * vGT;
    c = mix(c, uScorchColor * 0.8, vGBurn);
    // occlusione alla base
    c *= mix(0.55, 1.0, smoothstep(0.0, 0.6, vGT));
    diffuseColor.rgb = c;
  }
`;

const FRAG_LIGHT = /* glsl */ `
  {
    vec3 vw = normalize(vGWorld - cameraPosition);
    float back = pow(saturate(dot(vw, uSunDir)), 3.0);
    outgoingLight += uSunColor * diffuseColor.rgb * back * vGT * vGT * uTranslucency * 2.2 * (1.0 - vGBurn);
    // compensa la luce ambiente dell'environment map (Lambert non la riceve)
    outgoingLight += diffuseColor.rgb * mix(uGroundAmb, uSkyAmb, 0.4 + 0.6 * vGT) * 0.55;
  }
`;

/** Ciuffo di 5 fili curvi (3 segmenti ciascuno) con radici sfalsate: uv.y = altezza normalizzata. */
function bladeGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  // fili sottili e di altezze diverse: da vicino si leggono come singoli steli, non come "foglie"
  const blades = [
    { ox: 0, oz: 0, yaw: 0, h: 1, w: 0.02 },
    { ox: 0.13, oz: 0.05, yaw: 1.7, h: 0.74, w: 0.019 },
    { ox: -0.09, oz: 0.12, yaw: 3.6, h: 0.86, w: 0.02 },
    { ox: 0.04, oz: -0.14, yaw: 5.1, h: 0.62, w: 0.018 },
    { ox: -0.12, oz: -0.07, yaw: 2.4, h: 0.8, w: 0.019 },
  ];
  const rows = [0, 0.38, 0.72];
  for (const b of blades) {
    const base = pos.length / 3;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const put = (lx: number, t: number) => {
      const lz = t * t * 0.09; // curva in avanti
      pos.push(b.ox + lx * c - lz * s, t * b.h, b.oz + lx * s + lz * c);
      uv.push(lx > 0 ? 1 : lx < 0 ? 0 : 0.5, t * b.h);
      nrm.push(-s, 0.35, c);
    };
    for (const t of rows) {
      const ww = b.w * (1 - t * 0.8);
      put(-ww, t);
      put(ww, t);
    }
    put(0, 1);
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4, base + 4, base + 3, base + 5, base + 4, base + 5, base + 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

interface Chunk {
  mesh: THREE.Mesh;
  geo: THREE.InstancedBufferGeometry;
  cx: number;
  cz: number;
  radius: number;
  total: number;
}

/** Frazione di fili disegnati in un blocco a distanza d (m) dal bordo del blocco. */
export function grassDensityAt(d: number): number {
  return Math.max(0.1, Math.min(1, 1 - (d - 12) / 40));
}

export class Grass {
  /** gruppo con un mesh per blocco */
  readonly mesh = new THREE.Group();
  private material: THREE.MeshLambertMaterial;
  private chunks: Chunk[] = [];
  private blade = bladeGeometry();
  private total = 0;
  private uniforms = {
    uBase: { value: new THREE.Color() },
    uTip: { value: new THREE.Color() },
    uDry: { value: new THREE.Color() },
    uGrassHeight: { value: 1 },
  };

  constructor(
    seed: string | number,
    radius: number,
    density: number,
    quality: number,
    heightAt: (x: number, z: number) => number,
    exclude: (x: number, z: number) => boolean,
    scorch: ScorchField,
    forces: GrassForces,
    receiveShadow: boolean,
  ) {
    const rng = new Rng(`${seed}:grass`);
    // macchie di colore per ciuffo calcolate una volta qui (nello shader costerebbero rumore per vertice)
    const patchNoise = new Noise2D(`${seed}:grass-patch`);
    // ogni istanza è un ciuffo di 5 fili sparsi
    const target = Math.min(220000, Math.round((Math.PI * radius * radius * density * quality) / 0.42));
    // raccolta per blocco: l'ordine di generazione è casuale nello spazio, quindi disegnare i primi N
    // fili di un blocco equivale a diradarlo in modo uniforme
    const bins = new Map<string, { cx: number; cz: number; blade: number[]; b: number[] }>();
    let n = 0;
    for (let tries = 0; n < target && tries < target * 4; tries++) {
      const r = radius * Math.pow(rng.next(), 0.56);
      const a = rng.next() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (exclude(x, z)) continue;
      const yaw = rng.next() * Math.PI;
      const clump = Math.max(0, Math.sin(x * 0.15) * Math.cos(z * 0.12));
      // bordo del prato: fili più bassi che sfumano nel terreno
      const edge = Math.min(1, (radius - r) / 8);
      const scale = (0.3 + rng.next() * 0.28 + clump * 0.3) * (0.35 + 0.65 * edge);
      const tint = rng.next() * rng.next();
      const cx = Math.floor(x / GRASS_CHUNK);
      const cz = Math.floor(z / GRASS_CHUNK);
      const key = `${cx},${cz}`;
      let bin = bins.get(key);
      if (!bin) {
        bin = { cx, cz, blade: [], b: [] };
        bins.set(key, bin);
      }
      bin.blade.push(x, heightAt(x, z) - 0.03, z, yaw);
      const patch = patchNoise.fbm(x * 0.045, z * 0.045, 3) * 0.5 + 0.5;
      const lush = patchNoise.noise(x * 0.21 + 50, z * 0.21) * 0.5 + 0.5;
      bin.b.push(scale, tint, patch, lush);
      n++;
    }
    this.total = n;

    this.material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, scorch.uniforms, this.uniforms, {
        uTime: shared.uTime,
        uWind: shared.uWind,
        uGrassWind: shared.uGrassWind,
        uSunDir: shared.uSunDir,
        uSunColor: shared.uSunColor,
        uSkyAmb: shared.uSkyAmb,
        uGroundAmb: shared.uGroundAmb,
        uTranslucency: shared.uTranslucency,
        uPush: forces.uniform,
      });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${VERT_NORMAL}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = gPos;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}`)
        // niente inversione della normale sul retro: il filo è illuminato come il terreno
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
        .replace('#include <opaque_fragment>', `${FRAG_LIGHT}\n${LIT_SOFT_CAP}\n#include <opaque_fragment>`);
    };
    this.material.customProgramCacheKey = () => 'mm-grass-v6';

    const half = GRASS_CHUNK / 2;
    for (const bin of bins.values()) {
      const count = bin.b.length / 4;
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = this.blade.index;
      geo.setAttribute('position', this.blade.attributes.position!);
      geo.setAttribute('normal', this.blade.attributes.normal!);
      geo.setAttribute('uv', this.blade.attributes.uv!);
      geo.setAttribute('aBlade', new THREE.InstancedBufferAttribute(new Float32Array(bin.blade), 4));
      geo.setAttribute('aBladeB', new THREE.InstancedBufferAttribute(new Float32Array(bin.b), 4));
      geo.instanceCount = count;
      const cx = (bin.cx + 0.5) * GRASS_CHUNK;
      const cz = (bin.cz + 0.5) * GRASS_CHUNK;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 1; i < bin.blade.length; i += 4) {
        minY = Math.min(minY, bin.blade[i]!);
        maxY = Math.max(maxY, bin.blade[i]!);
      }
      const cy = (minY + maxY) / 2 + 0.4;
      const r = Math.hypot(half + 1.5, half + 1.5, (maxY - minY) / 2 + 1.5);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), r);
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(cx - half - 1.5, minY - 0.2, cz - half - 1.5), new THREE.Vector3(cx + half + 1.5, maxY + 2, cz + half + 1.5));
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.receiveShadow = receiveShadow;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.name = 'grass-chunk';
      this.mesh.add(mesh);
      this.chunks.push({ mesh, geo, cx, cz, radius: half * Math.SQRT2, total: count });
    }
    this.mesh.name = 'grass';
  }

  get count(): number {
    return this.total;
  }

  /** Fili effettivamente disegnati nell'ultimo aggiornamento (prima del culling). */
  get drawn(): number {
    let n = 0;
    for (const c of this.chunks) n += c.geo.instanceCount;
    return n;
  }

  setReceiveShadow(v: boolean): void {
    for (const c of this.chunks) c.mesh.receiveShadow = v;
  }

  applyTheme(t: ThemeDefinition): void {
    const u = this.uniforms;
    u.uBase.value.set(t.palette.grassBase);
    u.uTip.value.set(t.palette.grassTip);
    u.uDry.value.set(t.palette.grassDry);
    u.uGrassHeight.value = resolveLook(t).grassHeight;
  }

  /** Densità per distanza dalla camera (nessuna allocazione). */
  update(_dt: number, camera: THREE.Vector3): void {
    for (const c of this.chunks) {
      const d = Math.max(0, Math.hypot(c.cx - camera.x, c.cz - camera.z) - c.radius);
      c.geo.instanceCount = Math.max(1, Math.ceil(c.total * grassDensityAt(d)));
    }
  }

  dispose(): void {
    for (const c of this.chunks) {
      c.geo.deleteAttribute('aBlade');
      c.geo.deleteAttribute('aBladeB');
      c.geo.dispose();
    }
    this.blade.dispose();
    this.material.dispose();
    this.mesh.clear();
    this.chunks = [];
  }
}
