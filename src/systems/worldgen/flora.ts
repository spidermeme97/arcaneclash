// Fiori, alberi, cespugli e rocce istanziati. I fiori bruciano e ricrescono; gli alberi possono crescere
// (incantesimo Crescita). Alberi stilizzati: tronco con rami + chioma a grappolo (3 varianti) con
// normali "a nuvola", occlusione per vertice e oscillazione nel vento nello shader.
import * as THREE from 'three';
import type { ThemeDefinition } from '../../sdk';
import { Rng } from '../../kernel/rng';
import type { MaterialLibrary } from '../../adapters/render/materials';
import type { Body, PhysicsAdapter } from '../../adapters/physics/rapier';
import { props, type PropModel } from '../../adapters/render/props';
import { createCanopyGeometry, createFlowerGeometry, createRockGeometry, createTrunkGeometry } from '../../adapters/render/geometry';

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpC = new THREE.Color();
const tmpE = new THREE.Euler();
const WHITE = new THREE.Color(1, 1, 1);

// ───────────────────────────── fiori ─────────────────────────────
interface Flower {
  x: number;
  y: number;
  z: number;
  s: number;
  yaw: number;
  color: number;
  /** 0 = sparito, 1 = pieno; anima verso target */
  grow: number;
  target: number;
}

export class Flowers {
  readonly mesh: THREE.InstancedMesh;
  private items: Flower[] = [];
  private palette: THREE.Color[] = [new THREE.Color('#ffffff')];
  private dirty = true;

  constructor(seed: string | number, count: number, private extra: number, radius: number, private heightAt: (x: number, z: number) => number, exclude: (x: number, z: number) => boolean, materials: MaterialLibrary) {
    this.mesh = new THREE.InstancedMesh(createFlowerGeometry(), materials.get('flower'), count + extra);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'flowers';
    const rng = new Rng(`${seed}:flowers`);
    // fiori a macchie: si raggruppano attorno a centri casuali
    const clusters = Array.from({ length: Math.max(4, Math.round(count / 40)) }, () => {
      const r = radius * Math.sqrt(rng.next());
      const a = rng.next() * Math.PI * 2;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, c: rng.int(0, 9) };
    });
    for (let i = 0; i < count; i++) {
      const cl = rng.pick(clusters);
      const x = cl.x + (rng.next() - 0.5) * 9;
      const z = cl.z + (rng.next() - 0.5) * 9;
      if (exclude(x, z)) continue;
      this.items.push({ x, z, y: heightAt(x, z) + 0.26 + rng.next() * 0.16, s: 0.8 + rng.next() * 0.6, yaw: rng.next() * 6.28, color: rng.chance(0.75) ? cl.c : rng.int(0, 9), grow: 1, target: 1 });
    }
    this.mesh.count = this.items.length;
  }

  applyTheme(t: ThemeDefinition): void {
    this.palette = t.palette.flowers.map((h) => new THREE.Color(h));
    for (let i = 0; i < this.items.length; i++) this.mesh.setColorAt(i, this.palette[this.items[i]!.color % this.palette.length]!);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  scorch(x: number, z: number, r: number): void {
    for (const f of this.items) if (Math.hypot(f.x - x, f.z - z) < r) f.target = 0;
    this.dirty = true;
  }

  regrow(x: number, z: number, r: number, spawn: number, rng: Rng): void {
    for (const f of this.items) if (Math.hypot(f.x - x, f.z - z) < r) f.target = 1;
    for (let i = 0; i < spawn && this.items.length < this.mesh.instanceMatrix.count; i++) {
      const a = rng.next() * Math.PI * 2;
      const d = r * Math.sqrt(rng.next());
      const fx = x + Math.cos(a) * d;
      const fz = z + Math.sin(a) * d;
      const f: Flower = { x: fx, z: fz, y: this.heightAt(fx, fz) + 0.24 + rng.next() * 0.18, s: 0.8 + rng.next() * 0.7, yaw: rng.next() * 6.28, color: rng.int(0, 9), grow: 0, target: 1 };
      this.items.push(f);
      this.mesh.setColorAt(this.items.length - 1, this.palette[f.color % this.palette.length]!);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = this.items.length;
    this.dirty = true;
  }

  update(dt: number): void {
    if (!this.dirty) return;
    let moving = false;
    for (let i = 0; i < this.items.length; i++) {
      const f = this.items[i]!;
      if (f.grow !== f.target) {
        f.grow += Math.sign(f.target - f.grow) * dt * (f.target > f.grow ? 1.2 : 4);
        f.grow = Math.max(0, Math.min(1, f.grow));
        if (Math.abs(f.grow - f.target) > 0.001) moving = true;
        else f.grow = f.target;
      }
      const s = f.s * f.grow;
      tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.yaw);
      tmpM.compose(tmpP.set(f.x, f.y - (1 - f.grow) * 0.3, f.z), tmpQ, tmpS.set(s, s, s));
      this.mesh.setMatrixAt(i, tmpM);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dirty = moving;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

// ───────────────────────────── alberi ─────────────────────────────
const CANOPY_VARIANTS = 3;

interface Tree {
  x: number;
  y: number;
  z: number;
  height: number;
  /** spessore del tronco e dimensione della chioma */
  girth: number;
  crown: number;
  yaw: number;
  variant: number;
  slot: number;
  color: number;
  shade: number;
  grow: number;
  body: Body | null;
}

export class Trees {
  readonly trunks: THREE.InstancedMesh;
  /** una mesh per variante di chioma (o per parte del modello 3D), raccolte in un gruppo */
  readonly canopy = new THREE.Group();
  private canopies: THREE.InstancedMesh[] = [];
  /** con i modelli: per ogni variante, le mesh istanziate delle sue parti */
  private modelParts: Array<Array<{ mesh: THREE.InstancedMesh; foliage: boolean }>> = [];
  private models: PropModel[] = [];
  private trees: Tree[] = [];
  private perVariant: number[] = [];
  private leafPalette: THREE.Color[] = [new THREE.Color('#4a7a3a')];
  private growing = new Set<Tree>();

  constructor(seed: string | number, count: number, private extra: number, minR: number, maxR: number, private heightAt: (x: number, z: number) => number, exclude: (x: number, z: number) => boolean, materials: MaterialLibrary, private physics: PhysicsAdapter) {
    const capacity = count + extra;
    this.models = [...props.family('commontree'), ...props.family('pine'), ...props.family('twistedtree')];
    const all: THREE.InstancedMesh[] = [];
    if (this.models.length) {
      // modelli 3D: il tronco procedurale non serve
      this.trunks = new THREE.InstancedMesh(new THREE.BufferGeometry(), materials.get('bark'), 1);
      for (const m of this.models) {
        const parts = m.parts.map((p) => {
          const mesh = new THREE.InstancedMesh(p.geometry, p.material, capacity);
          this.canopy.add(mesh);
          all.push(mesh);
          return { mesh, foliage: p.foliage };
        });
        this.modelParts.push(parts);
        this.perVariant.push(0);
      }
    } else {
      this.trunks = new THREE.InstancedMesh(createTrunkGeometry(7), materials.get('bark'), capacity);
      all.push(this.trunks);
      for (let v = 0; v < CANOPY_VARIANTS; v++) {
        const m = new THREE.InstancedMesh(createCanopyGeometry(101 + v * 17, 6 + v, 1), materials.get('leaves'), capacity);
        this.canopies.push(m);
        this.perVariant.push(0);
        this.canopy.add(m);
        all.push(m);
      }
    }
    this.canopy.name = 'canopy';
    this.trunks.count = 0;
    for (const m of all) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    const rng = new Rng(`${seed}:trees`);
    let tries = 0;
    while (this.trees.length < count && tries++ < count * 20) {
      const r = minR + (maxR - minR) * Math.sqrt(rng.next());
      const a = rng.next() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (exclude(x, z) || this.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 4)) continue;
      this.add(x, z, rng, 1);
    }
  }

  private get variants(): number {
    return this.models.length || CANOPY_VARIANTS;
  }

  /** Posizioni degli alberi (per l'occlusione sul terreno e i cespugli). */
  positions(): Array<{ x: number; z: number; r: number }> {
    return this.trees.map((t) => ({ x: t.x, z: t.z, r: 1.4 * t.crown }));
  }

  private add(x: number, z: number, rng: Rng, grow: number): Tree | null {
    if (this.trees.length >= this.extra + this.capacityBase()) return null;
    const variant = rng.int(0, this.variants - 1);
    const tree: Tree = {
      x,
      z,
      y: this.heightAt(x, z) - 0.1,
      height: 2.0 + rng.next() * 2.2,
      girth: 0.85 + rng.next() * 0.5,
      crown: 1.0 + rng.next() * 0.55,
      yaw: rng.next() * Math.PI * 2,
      variant,
      slot: this.perVariant[variant]!++,
      color: rng.int(0, 9),
      shade: 0.85 + rng.next() * 0.3,
      grow,
      body: null,
    };
    this.trees.push(tree);
    if (grow >= 1) this.addCollider(tree);
    this.writeTree(this.trees.length - 1);
    return tree;
  }

  private capacityBase(): number {
    const first = this.modelParts[0]?.[0]?.mesh ?? this.canopies[0];
    return (first?.instanceMatrix.count ?? 0) - this.extra;
  }

  private addCollider(t: Tree): void {
    t.body = this.physics.createBody({
      type: 'fixed',
      shape: { kind: 'cylinder', halfHeight: t.height / 2, radius: 0.28 },
      position: { x: t.x, y: t.y + t.height / 2, z: t.z },
      userData: { kind: 'tree' },
    });
  }

  private writeTree(i: number): void {
    const t = this.trees[i]!;
    const g = t.grow;
    tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.yaw);
    if (this.models.length) {
      const model = this.models[t.variant]!;
      // alberi veri: 5–9 m, proporzioni del modello
      const target = (t.height + 3.2) * 1.15;
      const s = (target / model.height) * g;
      tmpM.compose(tmpP.set(t.x, t.y, t.z), tmpQ, tmpS.set(s * (0.9 + t.girth * 0.1), s, s * (0.9 + t.girth * 0.1)));
      // tinta leggera dal tema: le texture restano riconoscibili
      tmpC.copy(this.leafPalette[t.color % this.leafPalette.length]!);
      const mx = Math.max(tmpC.r, tmpC.g, tmpC.b, 1e-3);
      tmpC.multiplyScalar(1 / mx).lerp(WHITE, 0.55).multiplyScalar(t.shade);
      for (const p of this.modelParts[t.variant]!) {
        p.mesh.setMatrixAt(t.slot, tmpM);
        p.mesh.setColorAt(t.slot, p.foliage ? tmpC : WHITE);
        p.mesh.count = this.perVariant[t.variant]!;
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      }
      return;
    }
    tmpM.compose(tmpP.set(t.x, t.y, t.z), tmpQ, tmpS.set(t.girth * g, t.height * g, t.girth * g));
    this.trunks.setMatrixAt(i, tmpM);
    const c = this.canopies[t.variant]!;
    const s = t.crown * g;
    tmpM.compose(tmpP.set(t.x, t.y + t.height * g * 0.72, t.z), tmpQ, tmpS.set(s, s * 0.95, s));
    c.setMatrixAt(t.slot, tmpM);
    tmpC.copy(this.leafPalette[t.color % this.leafPalette.length]!).multiplyScalar(t.shade);
    c.setColorAt(t.slot, tmpC);
    this.trunks.count = this.trees.length;
    c.count = this.perVariant[t.variant]!;
    this.trunks.instanceMatrix.needsUpdate = true;
    c.instanceMatrix.needsUpdate = true;
    if (c.instanceColor) c.instanceColor.needsUpdate = true;
  }

  applyTheme(t: ThemeDefinition): void {
    this.leafPalette = t.palette.leaves.map((h) => new THREE.Color(h));
    for (let i = 0; i < this.trees.length; i++) this.writeTree(i);
  }

  grow(x: number, z: number, rng: Rng): boolean {
    if (this.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) return false;
    const t = this.add(x, z, rng, 0.01);
    if (t) this.growing.add(t);
    return !!t;
  }

  update(dt: number): void {
    for (const t of this.growing) {
      t.grow = Math.min(1, t.grow + dt * 0.7);
      this.writeTree(this.trees.indexOf(t));
      if (t.grow >= 1) {
        this.addCollider(t);
        this.growing.delete(t);
      }
    }
  }

  dispose(): void {
    // le geometrie dei modelli sono condivise dalla libreria: si liberano solo le istanze
    this.trunks.geometry.dispose();
    this.trunks.dispose();
    for (const c of this.canopies) {
      c.geometry.dispose();
      c.dispose();
    }
    for (const v of this.modelParts) for (const p of v) p.mesh.dispose();
    this.canopy.clear();
  }
}

// ───────────────────────────── cespugli ─────────────────────────────
/** Cespugli bassi (chioma senza tronco) attorno agli alberi e alle rocce: niente collisioni. */
export function createBushes(seed: string | number, anchors: Array<{ x: number; z: number; r: number }>, perAnchor: number, heightAt: (x: number, z: number) => number, exclude: (x: number, z: number) => boolean, materials: MaterialLibrary, palette: string[]): THREE.InstancedMesh {
  const rng = new Rng(`${seed}:bushes`);
  const max = Math.max(1, anchors.length * perAnchor);
  const model = unitPart('bush-common-flowers');
  const mesh = new THREE.InstancedMesh(model?.geometry ?? createCanopyGeometry(977, 5, 1), model?.material ?? materials.get('leaves'), max);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'bushes';
  mesh.userData.model = !!model;
  let n = 0;
  for (const a of anchors) {
    for (let k = 0; k < perAnchor && n < max; k++) {
      if (!rng.chance(0.7)) continue;
      const ang = rng.next() * Math.PI * 2;
      const d = a.r * (0.9 + rng.next() * 1.2);
      const x = a.x + Math.cos(ang) * d;
      const z = a.z + Math.sin(ang) * d;
      if (exclude(x, z)) continue;
      const s = (0.32 + rng.next() * 0.3) * (model ? 1.5 : 1);
      tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng.next() * 6.28);
      mesh.setMatrixAt(n, tmpM.compose(tmpP.set(x, heightAt(x, z) - (model ? 0.05 : 0.25 * s), z), tmpQ, tmpS.set(s * 1.3, s, s * 1.3)));
      leafTint(palette[rng.int(0, palette.length - 1)] ?? '#4a7a3a', !!model, tmpC).multiplyScalar(0.8 + rng.next() * 0.25);
      mesh.setColorAt(n, tmpC);
      n++;
    }
  }
  mesh.count = n;
  return mesh;
}

/** Ricolora i cespugli con la palette del tema. */
export function recolorBushes(mesh: THREE.InstancedMesh, seed: string | number, palette: string[]): void {
  const rng = new Rng(`${seed}:bushes-color`);
  const model = mesh.userData.model === true;
  for (let i = 0; i < mesh.count; i++) {
    leafTint(palette[rng.int(0, palette.length - 1)] ?? '#4a7a3a', model, tmpC).multiplyScalar(0.8 + rng.next() * 0.25);
    mesh.setColorAt(i, tmpC);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// ───────────────────────────── modelli ─────────────────────────────
const unitCache = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }>();

/** Prima parte di un modello, scalata a raggio 1 (base a terra, o centrata se `centered`). */
function unitPart(name: string, centered = false): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
  const key = `${name}:${centered}`;
  const hit = unitCache.get(key);
  if (hit) return hit;
  const m = props.get(name);
  const part = m?.parts[0];
  if (!m || !part) return null;
  const g = part.geometry.clone();
  if (centered) g.translate(0, -m.height / 2, 0);
  g.scale(1 / m.radius, 1 / m.radius, 1 / m.radius);
  g.computeBoundingSphere();
  const out = { geometry: g, material: part.material };
  unitCache.set(key, out);
  return out;
}

/** Colore di istanza per il fogliame: pieno per le forme procedurali, tinta leggera sulle texture. */
function leafTint(hex: string, textured: boolean, out: THREE.Color): THREE.Color {
  out.set(hex);
  if (!textured) return out;
  const mx = Math.max(out.r, out.g, out.b, 1e-3);
  return out.multiplyScalar(1 / mx).lerp(WHITE, 0.55);
}

// ─────────────────────────── sottobosco ───────────────────────────
const DECOR: Array<{ name: string; weight: number; size: [number, number]; nearAnchor: boolean }> = [
  { name: 'fern-1', weight: 3, size: [0.7, 1.2], nearAnchor: true },
  { name: 'bush-common-flowers', weight: 1.4, size: [0.8, 1.3], nearAnchor: true },
  { name: 'mushroom-common', weight: 1, size: [0.5, 0.9], nearAnchor: true },
  { name: 'plant-7', weight: 2, size: [0.6, 1.0], nearAnchor: false },
  { name: 'clover-1', weight: 2.5, size: [0.6, 1.0], nearAnchor: false },
  { name: 'flower-3-group', weight: 1.6, size: [0.7, 1.1], nearAnchor: false },
  { name: 'flower-4-group', weight: 1.6, size: [0.7, 1.1], nearAnchor: false },
  { name: 'pebble-round-1', weight: 1.2, size: [0.5, 1.1], nearAnchor: false },
  { name: 'pebble-round-3', weight: 1.2, size: [0.5, 1.1], nearAnchor: false },
];

/**
 * Piante, funghi, fiori e sassi dai modelli 3D: senza collisioni, solo decoro.
 * Metà attorno ad alberi e rocce, metà sparsi nel prato. Vuoto se i modelli non sono caricati.
 */
export function createDecor(seed: string | number, count: number, radius: number, anchors: Array<{ x: number; z: number; r: number }>, heightAt: (x: number, z: number) => number, exclude: (x: number, z: number) => boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = 'decor';
  const kinds = DECOR.filter((d) => props.get(d.name));
  if (!kinds.length || count <= 0) return group;
  const rng = new Rng(`${seed}:decor`);
  const total = kinds.reduce((a, k) => a + k.weight, 0);
  for (const k of kinds) {
    const model = props.get(k.name)!;
    const n = Math.round((count * k.weight) / total);
    const meshes = model.parts.map((p) => {
      const m = new THREE.InstancedMesh(p.geometry, p.material, Math.max(1, n));
      m.castShadow = model.height > 0.4;
      m.receiveShadow = true;
      m.count = 0;
      group.add(m);
      return m;
    });
    let placed = 0;
    for (let tries = 0; placed < n && tries < n * 6; tries++) {
      let x: number;
      let z: number;
      if ((k.nearAnchor || rng.chance(0.4)) && anchors.length) {
        const a = anchors[rng.int(0, anchors.length - 1)]!;
        const ang = rng.next() * Math.PI * 2;
        const d = a.r * (0.5 + rng.next() * 1.4);
        x = a.x + Math.cos(ang) * d;
        z = a.z + Math.sin(ang) * d;
      } else {
        const r = radius * Math.sqrt(rng.next());
        const ang = rng.next() * Math.PI * 2;
        x = Math.cos(ang) * r;
        z = Math.sin(ang) * r;
      }
      if (exclude(x, z)) continue;
      const target = k.size[0] + rng.next() * (k.size[1] - k.size[0]);
      const s = target / Math.max(model.radius * 2, model.height, 1e-3);
      tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng.next() * 6.28);
      tmpM.compose(tmpP.set(x, heightAt(x, z) - 0.03, z), tmpQ, tmpS.setScalar(s));
      for (const m of meshes) m.setMatrixAt(placed, tmpM);
      placed++;
    }
    for (const m of meshes) m.count = placed;
  }
  return group;
}

// ───────────────────────────── rocce ─────────────────────────────
export function createRocks(seed: string | number, count: number, radius: number, heightAt: (x: number, z: number) => number, exclude: (x: number, z: number) => boolean, materials: MaterialLibrary, physics: PhysicsAdapter): THREE.InstancedMesh {
  const rng = new Rng(`${seed}:rocks`);
  const model = unitPart('rock-medium-3', true);
  const mesh = new THREE.InstancedMesh(model?.geometry ?? createRockGeometry(5), model?.material ?? materials.get('rock'), count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'rocks';
  let n = 0;
  for (let i = 0; i < count * 4 && n < count; i++) {
    const r = radius * (0.25 + 0.75 * Math.sqrt(rng.next()));
    const a = rng.next() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (exclude(x, z)) continue;
    const s = 0.3 + rng.next() * rng.next() * 1.6;
    // appoggiate a terra: imbardata libera, poca inclinazione
    tmpQ.setFromEuler(tmpE.set((rng.next() - 0.5) * 0.35, rng.next() * 6.28, (rng.next() - 0.5) * 0.35));
    tmpS.set(s * (0.8 + rng.next() * 0.6), s * (0.55 + rng.next() * 0.4), s * (0.8 + rng.next() * 0.6));
    const y = heightAt(x, z) + tmpS.y * 0.15;
    mesh.setMatrixAt(n, tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS));
    // il colore base viene dal materiale (tema); l'istanza varia solo la luminosità
    mesh.setColorAt(n, tmpC.setScalar(0.8 + rng.next() * 0.25));
    physics.createBody({ type: 'fixed', shape: { kind: 'sphere', radius: Math.min(tmpS.x, tmpS.z) * 0.85 }, position: { x, y, z }, userData: { kind: 'rock' } });
    n++;
  }
  mesh.count = n;
  return mesh;
}

/** Posizioni/raggi delle rocce di un InstancedMesh (per occlusione e cespugli). */
export function instancePositions(mesh: THREE.InstancedMesh, radiusScale = 1): Array<{ x: number; z: number; r: number }> {
  const out: Array<{ x: number; z: number; r: number }> = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, tmpM);
    tmpM.decompose(tmpP, tmpQ, tmpS);
    out.push({ x: tmpP.x, z: tmpP.z, r: Math.max(tmpS.x, tmpS.z) * radiusScale });
  }
  return out;
}

