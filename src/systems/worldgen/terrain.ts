// Terreno procedurale: rumore fBm, conca ai bordi, zone spianate per le strutture, sentieri tra i punti
// di vista. Colori per vertice dal tema; bruciature iniettate nello shader standard.
import * as THREE from 'three';
import type { ThemeDefinition, WorldDefinition } from '../../sdk';
import { Noise2D, smoothstep } from './noise';
import { SCORCH_GLSL, type ScorchField } from './scorch';
import { stylize } from '../../adapters/render/stylize';

export interface FlatZone {
  x: number;
  z: number;
  radius: number;
}

export class Terrain {
  readonly mesh: THREE.Mesh;
  readonly heights: Float32Array;
  private readonly seg: number;
  private readonly size: number;
  private variation: Float32Array;
  private pathness: Float32Array;
  /** occlusione ambientale per vertice (1 = libero): sotto alberi, rocce e attorno alle strutture */
  private ao: Float32Array;
  /** quanto il vertice sta dentro al prato (il terreno sotto l'erba prende il colore dell'erba) */
  private meadow: Float32Array;
  private minH = Infinity;
  private maxH = -Infinity;

  constructor(
    def: WorldDefinition,
    zones: FlatZone[],
    paths: Array<Array<[number, number]>>,
    material: THREE.MeshStandardMaterial,
    scorch: ScorchField,
    grassRadius = 0,
  ) {
    const noise = new Noise2D(`${def.seed}:terrain`);
    const detail = new Noise2D(`${def.seed}:detail`);
    this.size = def.size;
    this.seg = Math.min(160, Math.round(def.size / 1.6));
    const geo = new THREE.PlaneGeometry(def.size, def.size, this.seg, this.seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const n = pos.count;
    this.heights = new Float32Array(n);
    this.variation = new Float32Array(n);
    this.pathness = new Float32Array(n);
    this.ao = new Float32Array(n).fill(1);
    this.meadow = new Float32Array(n);
    const half = def.size / 2;
    const t = def.terrain;

    for (let i = 0; i < n; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      let h = noise.fbm(x * t.frequency, z * t.frequency, t.octaves) * t.amplitude;
      const r = Math.hypot(x, z);
      // conca: colline più alte ai bordi chiudono la vista
      h += smoothstep(half * 0.5, half * 0.95, r) * t.amplitude * 5;
      // centro spianato
      h *= smoothstep(t.flatRadius * 0.6, t.flatRadius * 1.4, r) * 0.85 + 0.15;
      for (const zn of zones) {
        const d = Math.hypot(x - zn.x, z - zn.z);
        h = THREE.MathUtils.lerp(h, 0, 1 - smoothstep(zn.radius, zn.radius + 6, d));
      }
      this.heights[i] = h;
      pos.setY(i, h);
      this.variation[i] = detail.fbm(x * 0.08, z * 0.08, 3) * 0.5 + 0.5;
      this.pathness[i] = pathAmount(x, z, paths);
      if (def.paved) this.pathness[i] = Math.max(this.pathness[i]!, 1 - smoothstep(def.paved.radius - 4, def.paved.radius + 3, r + Math.sin(x * 0.4 + z * 0.3) * 1.5));
      this.meadow[i] = grassRadius > 0 ? 1 - smoothstep(grassRadius - 6, grassRadius + 4, r) : 0;
      for (const zn of zones) {
        // anello scuro dove i muri toccano terra
        const d = Math.hypot(x - zn.x, z - zn.z);
        this.ao[i] = Math.min(this.ao[i]!, 0.82 + 0.18 * smoothstep(zn.radius * 0.35, zn.radius * 0.8, d));
      }
      this.minH = Math.min(this.minH, h);
      this.maxH = Math.max(this.maxH, h);
    }
    geo.computeVertexNormals();
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));

    stylize(material, {
      kind: 'terrain',
      extraUniforms: scorch.uniforms,
      extraFragHead: `uniform vec3 uScorchColor;\n${SCORCH_GLSL}`,
      extraColor: /* glsl */ `
        {
          // pennellate: variazione ad alta frequenza allungata nel verso del vento
          float strokes = mmNoise2(vec2(vMmWorld.x * 0.9 + vMmWorld.z * 0.3, vMmWorld.z * 2.6));
          diffuseColor.rgb *= 0.93 + 0.14 * strokes;
          float sc = scorchAt(vMmWorld.xz);
          float grain = mmHash12(floor(vMmWorld.xz * 3.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uScorchColor * (0.7 + 0.5 * grain), sc * 0.92);
        }`,
    });

    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';
  }

  applyTheme(t: ThemeDefinition): void {
    const col = this.mesh.geometry.attributes.color as THREE.BufferAttribute;
    const low = new THREE.Color(t.palette.terrainLow);
    const high = new THREE.Color(t.palette.terrainHigh);
    const dry = new THREE.Color(t.palette.grassDry);
    const path = new THREE.Color(t.palette.path);
    // sotto il prato il terreno prende il colore della base dei fili (un po' in ombra): i vuoti tra i ciuffi spariscono
    const grass = new THREE.Color(t.palette.grassBase).lerp(new THREE.Color(t.palette.grassTip), 0.22).multiplyScalar(0.78);
    const c = new THREE.Color();
    const range = Math.max(1, this.maxH - this.minH);
    for (let i = 0; i < col.count; i++) {
      const h = (this.heights[i]! - this.minH) / range;
      c.copy(low).lerp(high, smoothstep(0.15, 0.9, h));
      c.lerp(dry, this.variation[i]! * 0.35);
      c.lerp(grass, this.meadow[i]! * 0.95);
      c.lerp(path, this.pathness[i]!);
      const ao = this.ao[i]!;
      col.setXYZ(i, c.r * ao, c.g * ao, c.b * ao);
    }
    col.needsUpdate = true;
  }

  /** Scurisce il terreno attorno a un punto (ombra di contatto morbida sotto alberi e rocce). */
  addOcclusion(x: number, z: number, r: number, strength: number): void {
    const half = this.size / 2;
    const w = this.seg + 1;
    const step = this.size / this.seg;
    const ix0 = Math.max(0, Math.floor((x - r + half) / step));
    const ix1 = Math.min(this.seg, Math.ceil((x + r + half) / step));
    const iz0 = Math.max(0, Math.floor((z - r + half) / step));
    const iz1 = Math.min(this.seg, Math.ceil((z + r + half) / step));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const px = -half + ix * step;
      const pz = -half + iz * step;
      const d = Math.hypot(px - x, pz - z) / r;
      if (d >= 1) continue;
      const k = iz * w + ix;
      this.ao[k] = Math.min(this.ao[k]!, 1 - strength * (1 - d * d));
    }
  }

  /** Altezza interpolata (bilineare) in un punto del mondo. */
  heightAt(x: number, z: number): number {
    const half = this.size / 2;
    const gx = ((x + half) / this.size) * this.seg;
    const gz = ((z + half) / this.size) * this.seg;
    const ix = Math.max(0, Math.min(this.seg - 1, Math.floor(gx)));
    const iz = Math.max(0, Math.min(this.seg - 1, Math.floor(gz)));
    const fx = Math.max(0, Math.min(1, gx - ix));
    const fz = Math.max(0, Math.min(1, gz - iz));
    const w = this.seg + 1;
    const h00 = this.heights[iz * w + ix]!;
    const h10 = this.heights[iz * w + ix + 1]!;
    const h01 = this.heights[(iz + 1) * w + ix]!;
    const h11 = this.heights[(iz + 1) * w + ix + 1]!;
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(h00, h10, fx), THREE.MathUtils.lerp(h01, h11, fx), fz);
  }

  colliderData(): { vertices: Float32Array; indices: Uint32Array } {
    const geo = this.mesh.geometry;
    const vertices = Float32Array.from((geo.attributes.position as THREE.BufferAttribute).array as Float32Array);
    const indices = Uint32Array.from(geo.index!.array as ArrayLike<number>);
    return { vertices, indices };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

function pathAmount(x: number, z: number, lines: Array<Array<[number, number]>>): number {
  let best = Infinity;
  for (const pts of lines) for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return (1 - smoothstep(0.5, 1.6, best + Math.sin(x * 0.7) * 0.25)) * 0.85;
}
