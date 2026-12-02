// Effetti "solidi" a pool: sfere luminose, bolle, nuclei oscuri, onde d'urto, fulmini a nastro,
// schegge di ghiaccio, luci temporanee e particelle d'atmosfera. Tutto preallocato all'avvio (così il
// precompilatore degli shader li vede) e riusato: nessuna allocazione per frame.
import * as THREE from 'three';
import { NOISE_GLSL } from '../../adapters/render/glsl';
import { shared } from '../../adapters/render/shared';
import type { MoteKind } from '../../adapters/render/look';

export interface OrbHandle {
  readonly object: THREE.Object3D;
  setPosition(p: THREE.Vector3): void;
  setScale(s: number): void;
  setOpacity(o: number): void;
  dispose(): void;
}

const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

// ───────────────────────────── luci ─────────────────────────────
interface LightOwner {
  lightIndex: number;
}

interface LightSlot {
  light: THREE.PointLight;
  /** 0 libera · 1 lampo · 2 segue un oggetto */
  mode: 0 | 1 | 2;
  t: number;
  dur: number;
  peak: number;
  flicker: number;
  follow: THREE.Object3D | null;
  owner: LightOwner | null;
}

/**
 * Poche PointLight sempre presenti (cambiarne il numero ricompilerebbe gli shader): i lampi delle
 * esplosioni hanno la precedenza, le sfere in volo (palle di fuoco) prendono una luce se libera.
 */
export class LightPool {
  /** intensità massima di un lampo (candele, con decadimento 1.6) */
  static readonly MAX_FLASH = 120;
  readonly slots: LightSlot[] = [];
  scale = 1;
  reduce = false;

  constructor(group: THREE.Group, count: number) {
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 20, 1.6);
      light.castShadow = false;
      group.add(light);
      this.slots.push({ light, mode: 0, t: 0, dur: 0, peak: 0, flicker: 0, follow: null, owner: null });
    }
  }

  private release(s: LightSlot): void {
    if (s.owner) s.owner.lightIndex = -1;
    s.owner = null;
    s.follow = null;
    s.mode = 0;
    s.light.intensity = 0;
  }

  flash(at: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, distance: number, dur: number, flicker = 0.25): void {
    let slot: LightSlot | null = null;
    let best = -1;
    for (const s of this.slots) {
      // libera > lampo quasi finito > luce di una sfera
      const score = s.mode === 0 ? 3 : s.mode === 1 ? 1 + s.t / Math.max(1e-3, s.dur) : 0.5;
      if (score > best) {
        best = score;
        slot = s;
      }
    }
    if (!slot) return;
    if (slot.mode === 2) this.release(slot);
    slot.mode = 1;
    slot.light.position.copy(at);
    slot.light.color.set(color);
    slot.light.distance = distance;
    // tetto: anche con spellLight alto (notte) un lampo non deve accecare
    slot.peak = Math.min(intensity * this.scale, LightPool.MAX_FLASH) * (this.reduce ? 0.3 : 1);
    slot.t = 0;
    slot.dur = Math.min(dur, 0.45);
    slot.flicker = flicker;
  }

  /** Luce che segue un oggetto; ritorna l'indice o -1 se non ce ne sono di libere. */
  attach(owner: LightOwner, follow: THREE.Object3D, color: THREE.ColorRepresentation, intensity: number, distance: number): number {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.mode !== 0) continue;
      s.mode = 2;
      s.follow = follow;
      s.owner = owner;
      s.light.color.set(color);
      s.light.distance = distance;
      s.peak = intensity;
      s.t = 0;
      owner.lightIndex = i;
      return i;
    }
    return -1;
  }

  detach(index: number): void {
    const s = this.slots[index];
    if (s && s.mode === 2) this.release(s);
  }

  setFollowIntensity(index: number, k: number): void {
    const s = this.slots[index];
    if (s && s.mode === 2) s.light.intensity = Math.min(s.peak * this.scale, 16) * k * (this.reduce ? 0.5 : 1);
  }

  update(dt: number, time: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.mode === 1) {
        s.t += dt;
        const k = Math.min(1, s.t / s.dur);
        const fl = 1 - s.flicker + s.flicker * (0.5 + 0.5 * Math.sin(time * 37 + i * 11) * Math.sin(time * 23 + i));
        s.light.intensity = s.peak * (1 - k) * (1 - k) * fl;
        if (k >= 1) this.release(s);
      } else if (s.mode === 2 && s.follow) {
        s.light.position.copy(s.follow.position);
      }
    }
  }

  clear(): void {
    for (const s of this.slots) this.release(s);
  }
}

// ───────────────────────────── materiali condivisi ─────────────────────────────
const BILLBOARD_VERT = /* glsl */ `
varying vec2 vQ;
void main() {
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float sc = length(modelMatrix[0].xyz);
  mv.xy += position.xy * sc;
  gl_Position = projectionMatrix * mv;
  vQ = position.xy;
}`;

const HALO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uSeed;
varying vec2 vQ;
${NOISE_GLSL}
void main() {
  float r = length(vQ);
  float ang = atan(vQ.y, vQ.x);
  float n = mmFbm2(vec2(ang * 1.6 + uSeed, r * 3.0 - uTime * 2.4));
  float glow = exp(-r * r * 5.0) * 0.9 + exp(-r * r * 22.0) * 1.2;
  float flame = smoothstep(0.75, 0.2, r + (n - 0.5) * 0.45) * 0.55;
  float a = (glow + flame) * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * a, 0.0);
}`;

const CORE_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vP = position;
  gl_Position = projectionMatrix * mv;
}`;

const CORE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uSeed;
uniform float uOpacity;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
${NOISE_GLSL}
void main() {
  float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float swirl = mmFbm3(vP * 2.5 + vec3(uSeed, uTime * 1.7, -uTime * 1.1));
  vec3 hot = mix(uColor * 2.0, vec3(4.0, 3.8, 3.4), smoothstep(0.55, 0.0, fres) * (0.6 + 0.4 * swirl));
  vec3 col = mix(hot, uColor * 3.0, fres * 0.7) * (0.8 + 0.5 * swirl);
  gl_FragColor = vec4(col * uOpacity, 1.0);
}`;

const BUBBLE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec3 vN;
varying vec3 vV;
varying vec3 vP;
${NOISE_GLSL}
void main() {
  float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  vec3 p = normalize(vP);
  // celle esagonali approssimate + increspature che scorrono
  vec2 uv = vec2(atan(p.z, p.x) * 3.0, p.y * 6.0);
  vec2 cell = abs(fract(uv * vec2(1.0, 1.15) + vec2(floor(uv.y * 1.15) * 0.5, 0.0)) - 0.5);
  float grid = smoothstep(0.42, 0.5, max(cell.x, cell.y));
  float ripple = smoothstep(0.85, 1.0, sin(p.y * 18.0 - uTime * 3.0 + mmNoise3(p * 3.0) * 4.0));
  float a = (pow(fres, 2.5) * 1.3 + 0.06 + grid * 0.18 * (0.5 + fres) + ripple * 0.12) * uOpacity;
  gl_FragColor = vec4(uColor * a * 1.6, 0.0);
}`;

const DISC_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vQ;
${NOISE_GLSL}
void main() {
  float r = length(vQ);
  float ang = atan(vQ.y, vQ.x);
  float spiral = mmFbm2(vec2(ang * 2.0 + r * 6.0 - uTime * 4.0, r * 4.0));
  float ring = smoothstep(0.32, 0.42, r) * smoothstep(1.0, 0.5, r);
  float rim = exp(-pow((r - 0.36) / 0.035, 2.0)) * 1.8;
  float a = (ring * (0.35 + spiral * 0.9) + rim) * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * a * 2.0, 0.0);
}`;

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uProgress;
uniform float uTime;
varying vec2 vUv2;
${NOISE_GLSL}
void main() {
  vec2 p = vUv2;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float n = mmNoise2(vec2(ang * 6.0, uTime * 3.0));
  float band = exp(-pow((r - 0.86 - (n - 0.5) * 0.06) / (0.05 + uProgress * 0.1), 2.0));
  float fill = smoothstep(0.9, 0.0, r) * 0.25 * (1.0 - uProgress);
  float a = (band + fill) * uOpacity * smoothstep(1.0, 0.92, r);
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * a * 2.0, 0.0);
}`;

function additiveMaterial(vertex: string, fragment: string, uniforms: Record<string, THREE.IUniform>, side: THREE.Side = THREE.FrontSide): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side,
  });
}

// ───────────────────────────── sfere luminose ─────────────────────────────
type SlotKind = 'orb' | 'bubble' | 'dark';

export class GlowSlot implements OrbHandle, LightOwner {
  readonly object = new THREE.Group();
  active = false;
  lightIndex = -1;
  private core: THREE.Mesh;
  private halo: THREE.Mesh | null;
  private coreU: { uColor: { value: THREE.Color }; uOpacity: { value: number }; uTime: { value: number }; uSeed: { value: number } };
  private haloU: { uColor: { value: THREE.Color }; uOpacity: { value: number }; uTime: { value: number }; uSeed: { value: number } } | null;
  private baseOpacity = 1;

  constructor(
    readonly kind: SlotKind,
    sphere: THREE.BufferGeometry,
    quad: THREE.BufferGeometry,
    private owner: { release(s: GlowSlot): void; lights: LightPool },
  ) {
    this.coreU = { uColor: { value: new THREE.Color() }, uOpacity: { value: 1 }, uTime: shared.uTime, uSeed: { value: Math.random() * 10 } };
    if (kind === 'orb') {
      const coreMat = new THREE.ShaderMaterial({ uniforms: this.coreU, vertexShader: CORE_VERT, fragmentShader: CORE_FRAG });
      this.core = new THREE.Mesh(sphere, coreMat);
      this.haloU = { uColor: { value: new THREE.Color() }, uOpacity: { value: 1 }, uTime: shared.uTime, uSeed: { value: Math.random() * 10 } };
      this.halo = new THREE.Mesh(quad, additiveMaterial(BILLBOARD_VERT, HALO_FRAG, this.haloU));
      this.halo.renderOrder = 11;
      this.object.add(this.core, this.halo);
    } else if (kind === 'bubble') {
      this.core = new THREE.Mesh(sphere, additiveMaterial(CORE_VERT, BUBBLE_FRAG, this.coreU, THREE.DoubleSide));
      this.core.renderOrder = 11;
      this.halo = null;
      this.haloU = null;
      this.object.add(this.core);
    } else {
      this.core = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: 0x000000 }));
      this.haloU = { uColor: { value: new THREE.Color() }, uOpacity: { value: 1 }, uTime: shared.uTime, uSeed: { value: 0 } };
      this.halo = new THREE.Mesh(quad, additiveMaterial(BILLBOARD_VERT, DISC_FRAG, this.haloU));
      this.halo.renderOrder = 11;
      this.object.add(this.core, this.halo);
    }
    for (const m of [this.core, this.halo]) if (m) m.frustumCulled = false;
    this.object.visible = false;
  }

  activate(color: THREE.ColorRepresentation, radius: number, glow: number, opacity: number): void {
    this.active = true;
    this.object.visible = true;
    this.baseOpacity = opacity;
    this.coreU.uColor.value.set(color);
    this.coreU.uOpacity.value = opacity;
    if (this.haloU && this.halo) {
      this.haloU.uColor.value.set(color);
      this.haloU.uOpacity.value = 1;
      this.halo.scale.setScalar(this.kind === 'dark' ? 2.8 : glow);
    }
    this.object.scale.setScalar(Math.max(0.0001, radius));
  }

  setPosition(p: THREE.Vector3): void {
    this.object.position.copy(p);
  }

  setScale(s: number): void {
    this.object.scale.setScalar(Math.max(0.0001, s));
  }

  setOpacity(o: number): void {
    if (this.kind === 'orb') {
      this.core.visible = o > 0.05;
      if (this.haloU) this.haloU.uOpacity.value = o;
      if (this.lightIndex >= 0) this.owner.lights.setFollowIntensity(this.lightIndex, o);
    } else if (this.kind === 'bubble') {
      this.coreU.uOpacity.value = this.baseOpacity * o;
    } else if (this.haloU) {
      this.haloU.uOpacity.value = o;
    }
  }

  dispose(): void {
    if (!this.active) return;
    this.active = false;
    this.object.visible = false;
    if (this.lightIndex >= 0) this.owner.lights.detach(this.lightIndex);
    this.lightIndex = -1;
    this.owner.release(this);
  }

  destroy(): void {
    for (const m of [this.core, this.halo]) if (m) (m.material as THREE.Material).dispose();
  }
}

export class GlowPool {
  private free: Record<SlotKind, GlowSlot[]> = { orb: [], bubble: [], dark: [] };
  private all: GlowSlot[] = [];
  private sphere = new THREE.IcosahedronGeometry(1, 3);
  private quad = new THREE.PlaneGeometry(2, 2);

  constructor(private group: THREE.Group, readonly lights: LightPool, sizes: Record<SlotKind, number>) {
    for (const kind of ['orb', 'bubble', 'dark'] as const) for (let i = 0; i < sizes[kind]; i++) this.free[kind].push(this.make(kind));
  }

  private make(kind: SlotKind): GlowSlot {
    const s = new GlowSlot(kind, this.sphere, this.quad, this);
    this.all.push(s);
    this.group.add(s.object);
    return s;
  }

  get(kind: SlotKind): GlowSlot {
    // pool esaurito: se ne crea uno nuovo (raro, resta nel pool)
    return this.free[kind].pop() ?? this.make(kind);
  }

  release(s: GlowSlot): void {
    this.free[s.kind].push(s);
  }

  clear(): void {
    for (const s of this.all) s.dispose();
  }

  get activeCount(): number {
    let n = 0;
    for (const s of this.all) if (s.active) n++;
    return n;
  }
}

// ───────────────────────────── onde d'urto ─────────────────────────────
interface RingSlot {
  mesh: THREE.Mesh;
  u: { uColor: { value: THREE.Color }; uOpacity: { value: number }; uProgress: { value: number }; uTime: { value: number } };
  t: number;
  dur: number;
  radius: number;
}

export class ShockwavePool {
  private slots: RingSlot[] = [];
  private geo = new THREE.PlaneGeometry(2, 2);

  constructor(group: THREE.Group, count: number) {
    const vert = /* glsl */ `varying vec2 vUv2; void main(){ vUv2 = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    for (let i = 0; i < count; i++) {
      const u = { uColor: { value: new THREE.Color() }, uOpacity: { value: 0 }, uProgress: { value: 0 }, uTime: shared.uTime };
      const mesh = new THREE.Mesh(this.geo, additiveMaterial(vert, RING_FRAG, u, THREE.DoubleSide));
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 9;
      mesh.frustumCulled = false;
      group.add(mesh);
      this.slots.push({ mesh, u, t: 0, dur: 0, radius: 1 });
    }
  }

  spawn(at: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, dur: number): void {
    let slot = this.slots[0]!;
    let best = -1;
    for (const s of this.slots) {
      const score = s.dur <= 0 ? 2 : s.t / s.dur;
      if (score > best) {
        best = score;
        slot = s;
      }
    }
    slot.t = 0;
    slot.dur = dur;
    slot.radius = radius;
    slot.u.uColor.value.set(color);
    slot.mesh.position.copy(at);
    slot.mesh.position.y += 0.15;
    slot.mesh.visible = true;
  }

  update(dt: number): void {
    for (const s of this.slots) {
      if (s.dur <= 0) continue;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      s.mesh.scale.setScalar(0.5 + s.radius * (1 - (1 - k) * (1 - k)));
      s.u.uOpacity.value = 0.9 * (1 - k);
      s.u.uProgress.value = k;
      if (k >= 1) {
        s.dur = 0;
        s.mesh.visible = false;
      }
    }
  }

  clear(): void {
    for (const s of this.slots) {
      s.dur = 0;
      s.mesh.visible = false;
    }
  }
}

// ───────────────────────────── fulmini a nastro ─────────────────────────────
const BOLT_VERT = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute vec3 aSide; // lato ±1, estremo 0/1, larghezza
varying float vX;
void main() {
  vec3 P = mix(aA, aB, aSide.y);
  vec3 d = aB - aA;
  vec3 toCam = cameraPosition - P;
  vec3 side = normalize(cross(d, toCam) + vec3(1e-5));
  P += side * aSide.x * aSide.z;
  vX = aSide.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}`;
const BOLT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vX;
void main() {
  float x = vX;
  float core = exp(-x * x * 40.0) * 3.5;
  float glow = exp(-x * x * 3.5) * 0.9;
  vec3 col = uColor * glow + vec3(1.0, 1.0, 1.0) * core;
  gl_FragColor = vec4(col * uOpacity, 0.0);
}`;

const BOLT_MAX_SEG = 96;

interface BoltSlot {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  a: Float32Array;
  b: Float32Array;
  side: Float32Array;
  u: { uColor: { value: THREE.Color }; uOpacity: { value: number } };
  t: number;
  dur: number;
  seg: number;
}

export class BoltPool {
  private slots: BoltSlot[] = [];
  private path = new Float32Array(65 * 3);
  private branch = new Float32Array(9 * 3);

  constructor(group: THREE.Group, count: number) {
    for (let i = 0; i < count; i++) {
      const geo = new THREE.BufferGeometry();
      const a = new Float32Array(BOLT_MAX_SEG * 4 * 3);
      const b = new Float32Array(BOLT_MAX_SEG * 4 * 3);
      const side = new Float32Array(BOLT_MAX_SEG * 4 * 3);
      const idx = new Uint16Array(BOLT_MAX_SEG * 6);
      for (let s = 0; s < BOLT_MAX_SEG; s++) {
        const v = s * 4;
        idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], s * 6);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_MAX_SEG * 4 * 3), 3));
      geo.setAttribute('aA', new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aB', new THREE.BufferAttribute(b, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aSide', new THREE.BufferAttribute(side, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.setDrawRange(0, 0);
      const u = { uColor: { value: new THREE.Color() }, uOpacity: { value: 0 } };
      const mesh = new THREE.Mesh(geo, additiveMaterial(BOLT_VERT, BOLT_FRAG, u, THREE.DoubleSide));
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 12;
      group.add(mesh);
      this.slots.push({ mesh, geo, a, b, side, u, t: 0, dur: 0, seg: 0 });
    }
  }

  private jag(out: Float32Array, ax: number, ay: number, az: number, bx: number, by: number, bz: number, segs: number, jitter: number): void {
    for (let i = 0; i <= segs; i++) {
      const k = i / segs;
      const j = i > 0 && i < segs ? jitter * Math.sin(k * Math.PI) : 0;
      out[i * 3] = ax + (bx - ax) * k + (Math.random() - 0.5) * j;
      out[i * 3 + 1] = ay + (by - ay) * k + (Math.random() - 0.5) * j;
      out[i * 3 + 2] = az + (bz - az) * k + (Math.random() - 0.5) * j;
    }
  }

  private emit(s: BoltSlot, pts: Float32Array, n: number, w0: number, w1: number): void {
    for (let i = 0; i < n && s.seg < BOLT_MAX_SEG; i++) {
      const w = w0 + (w1 - w0) * (i / Math.max(1, n - 1));
      const o = s.seg * 12;
      for (let c = 0; c < 4; c++) {
        const p = o + c * 3;
        s.a[p] = pts[i * 3]!;
        s.a[p + 1] = pts[i * 3 + 1]!;
        s.a[p + 2] = pts[i * 3 + 2]!;
        s.b[p] = pts[(i + 1) * 3]!;
        s.b[p + 1] = pts[(i + 1) * 3 + 1]!;
        s.b[p + 2] = pts[(i + 1) * 3 + 2]!;
        s.side[p] = c % 2 === 0 ? -1 : 1;
        s.side[p + 1] = c < 2 ? 0 : 1;
        s.side[p + 2] = w;
      }
      s.seg++;
    }
  }

  spawn(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, branches: number): void {
    let s = this.slots[0]!;
    let best = -1;
    for (const c of this.slots) {
      const score = c.dur <= 0 ? 2 : c.t / c.dur;
      if (score > best) {
        best = score;
        s = c;
      }
    }
    s.seg = 0;
    const len = from.distanceTo(to);
    const segs = Math.min(64, Math.max(6, Math.round(len * 1.5)));
    this.jag(this.path, from.x, from.y, from.z, to.x, to.y, to.z, segs, Math.min(2.5, len * 0.08));
    this.emit(s, this.path, segs, 0.16, 0.28);
    for (let k = 0; k < branches; k++) {
      const i = Math.floor(segs * (0.3 + Math.random() * 0.5));
      const sx = this.path[i * 3]!;
      const sy = this.path[i * 3 + 1]!;
      const sz = this.path[i * 3 + 2]!;
      this.jag(this.branch, sx, sy, sz, sx + (Math.random() - 0.5) * 4, sy - Math.random() * 3, sz + (Math.random() - 0.5) * 4, 8, 0.8);
      this.emit(s, this.branch, 8, 0.1, 0.03);
    }
    for (const name of ['aA', 'aB', 'aSide'] as const) {
      const attr = s.geo.attributes[name] as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, s.seg * 12);
      attr.needsUpdate = true;
    }
    s.geo.setDrawRange(0, s.seg * 6);
    s.u.uColor.value.set(color);
    s.t = 0;
    s.dur = 0.3;
    s.mesh.visible = true;
  }

  update(dt: number): void {
    for (const s of this.slots) {
      if (s.dur <= 0) continue;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      // sfarfallio: il fulmine "riaccende" un paio di volte
      s.u.uOpacity.value = (1 - k) * (Math.random() > 0.3 ? 1 : 0.35);
      if (k >= 1) {
        s.dur = 0;
        s.mesh.visible = false;
      }
    }
  }

  clear(): void {
    for (const s of this.slots) {
      s.dur = 0;
      s.mesh.visible = false;
    }
  }
}

// ───────────────────────────── schegge di ghiaccio ─────────────────────────────
interface Shard {
  x: number;
  y: number;
  z: number;
  q: THREE.Quaternion;
  s: number;
  t: number;
  life: number;
}

/** Cristalli solidi che spuntano dal punto d'impatto del gelo (MeshPhysicalMaterial con clearcoat). */
export class IceShards {
  readonly mesh: THREE.InstancedMesh;
  private shards: Shard[] = [];
  private cursor = 0;

  constructor(group: THREE.Group, capacity: number) {
    const geo = new THREE.OctahedronGeometry(1, 0);
    geo.scale(0.22, 1, 0.22);
    geo.translate(0, 0.6, 0);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe9ff,
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      emissive: 0x3a8fc0,
      emissiveIntensity: 0.35,
      flatShading: true,
      envMapIntensity: 1.6,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = capacity;
    this.mesh.castShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = 'ice-shards';
    for (let i = 0; i < capacity; i++) {
      this.shards.push({ x: 0, y: 0, z: 0, q: new THREE.Quaternion(), s: 0, t: 0, life: 0 });
      this.mesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
    }
    group.add(this.mesh);
  }

  setColor(c: THREE.ColorRepresentation): void {
    (this.mesh.material as THREE.MeshPhysicalMaterial).color.set(c);
  }

  spawn(at: THREE.Vector3, count: number, radius: number): void {
    for (let k = 0; k < count; k++) {
      const sh = this.shards[this.cursor]!;
      this.cursor = (this.cursor + 1) % this.shards.length;
      const a = Math.random() * Math.PI * 2;
      const d = radius * (0.2 + Math.random() * 0.8);
      sh.x = at.x + Math.cos(a) * d;
      sh.y = at.y - 0.15;
      sh.z = at.z + Math.sin(a) * d;
      // inclinati verso l'esterno
      tmpV.set(Math.cos(a) * (0.3 + Math.random() * 0.5), 1, Math.sin(a) * (0.3 + Math.random() * 0.5)).normalize();
      sh.q.setFromUnitVectors(UP, tmpV);
      sh.s = 0.5 + Math.random() * 0.9;
      sh.t = 0;
      sh.life = 2.2 + Math.random() * 1.2;
    }
  }

  update(dt: number): void {
    let dirty = false;
    let alive = 0;
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i]!;
      if (sh.life <= 0) continue;
      sh.t += dt;
      dirty = true;
      if (sh.t >= sh.life) {
        sh.life = 0;
        this.mesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
        continue;
      }
      alive++;
      const grow = Math.min(1, sh.t / 0.12);
      const shrink = Math.min(1, (sh.life - sh.t) / 0.4);
      const k = sh.s * grow * grow * (3 - 2 * grow) * shrink;
      tmpS.set(k, k * (0.9 + 0.1 * grow), k);
      this.mesh.setMatrixAt(i, tmpM.compose(tmpV.set(sh.x, sh.y, sh.z), sh.q, tmpS));
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
    // nessuna draw call quando non ci sono schegge (il precompilatore le vede comunque)
    this.mesh.visible = alive > 0;
  }

  clear(): void {
    for (let i = 0; i < this.shards.length; i++) {
      this.shards[i]!.life = 0;
      this.mesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  get active(): number {
    let n = 0;
    for (const s of this.shards) if (s.life > 0) n++;
    return n;
  }
}

// ───────────────────────────── particelle d'atmosfera ─────────────────────────────
const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed; // posizione nella scatola (0..1), fase
uniform float uTime;
uniform vec3 uBox;
uniform float uKind;
uniform vec2 uWind;
varying vec2 vQ;
varying float vA;
void main() {
  float ph = aSeed.w * 6.2831;
  vec3 drift = vec3(sin(uTime * 0.3 + ph) * 0.8, sin(uTime * 0.5 + ph * 1.7) * 0.5, cos(uTime * 0.27 + ph) * 0.8);
  vec3 wind = vec3(uWind.x, 0.0, uWind.y) * uTime * (uKind > 1.5 ? 1.2 : 0.35);
  if (uKind > 1.5) wind.y -= uTime * 0.35; // petali che cadono
  vec3 p = aSeed.xyz * uBox + drift + wind;
  vec3 origin = cameraPosition - uBox * vec3(0.5, 0.3, 0.5);
  p = origin + mod(p - origin, uBox);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float size = uKind > 1.5 ? 0.09 : (uKind > 0.5 ? 0.12 : 0.035);
  float rot = ph + uTime * (uKind > 1.5 ? 1.5 : 0.0);
  vec2 q = vec2(cos(rot) * position.x - sin(rot) * position.y, sin(rot) * position.x + cos(rot) * position.y);
  mv.xy += q * size;
  gl_Position = projectionMatrix * mv;
  vQ = position.xy;
  float dist = -mv.z;
  vA = smoothstep(0.5, 2.0, dist) * (1.0 - smoothstep(uBox.x * 0.35, uBox.x * 0.5, dist));
  if (uKind > 0.5 && uKind < 1.5) vA *= smoothstep(0.2, 1.0, sin(uTime * (0.8 + aSeed.w) + ph * 3.0) * 0.5 + 0.5);
}`;

const MOTE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uKind;
varying vec2 vQ;
varying float vA;
void main() {
  float r = length(vQ);
  float a;
  if (uKind > 1.5) {
    a = 1.0 - smoothstep(0.7, 0.85, length(vec2(vQ.x * 1.8, vQ.y)));
  } else {
    a = exp(-r * r * 5.0);
  }
  a *= vA;
  if (a < 0.003) discard;
  float add = uKind > 0.5 && uKind < 1.5 ? 1.0 : 0.0;
  vec3 c = uColor * (add > 0.5 ? 3.0 : 1.0);
  gl_FragColor = vec4(c * a, a * (1.0 - add) * 0.85);
}`;

export class Motes {
  readonly mesh: THREE.Mesh;
  private u = {
    uTime: shared.uTime,
    uWind: shared.uWind,
    uBox: { value: new THREE.Vector3(36, 8, 36) },
    uKind: { value: 0 },
    uColor: { value: new THREE.Color('#fff3c4') },
  };

  constructor(group: THREE.Group, count: number) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = count;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.name = 'motes';
    group.add(this.mesh);
  }

  setKind(kind: MoteKind, color: string): void {
    this.mesh.visible = kind !== 'none';
    this.u.uKind.value = kind === 'fireflies' ? 1 : kind === 'petals' ? 2 : 0;
    this.u.uColor.value.set(color);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

