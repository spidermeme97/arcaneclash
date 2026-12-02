// Particelle su CPU disegnate come quad istanziati rivolti alla camera, in un'unica draw call:
// alpha premoltiplicato (additive e normale insieme), forme procedurali nello shader, rampe di colore
// e dimensione sulla vita. Pool preallocato, zero allocazioni a regime: ogni frame le particelle vive
// vengono compattate all'inizio dei buffer e si caricano solo quelle.
import * as THREE from 'three';
import { NOISE_GLSL } from '../../adapters/render/glsl';
import { shared } from '../../adapters/render/shared';
import { lifeAlpha, presetShape, sampleRamp, SHAPES, type ParticlePreset } from './presets';

const MAX_RAMP = 6;

const vert = /* glsl */ `
attribute vec4 aPos;   // xyz, dimensione
attribute vec4 aCol;   // rgb, alpha
attribute vec4 aVel;   // velocità xyz, allungamento
attribute vec4 aMisc;  // forma, seme, t vita, additivo
uniform float uTime;
varying vec4 vCol;
varying vec4 vMisc;
varying vec2 vQ;
void main() {
  vec4 mv = modelViewMatrix * vec4(aPos.xyz, 1.0);
  vec2 q = position.xy;
  float size = aPos.w;
  vec2 vd = (modelViewMatrix * vec4(aVel.xyz, 0.0)).xy;
  float sp = length(vd);
  if (aVel.w > 0.0 && sp > 0.05) {
    vec2 dir = vd / sp;
    vec2 perp = vec2(-dir.y, dir.x);
    q = perp * q.x + dir * q.y * (1.0 + sp * aVel.w * 4.0);
  } else {
    float spin = -aVel.w * 10.0;
    float rot = aMisc.y * 6.2831 + uTime * spin * (aMisc.y > 0.5 ? 1.0 : -1.0);
    float c = cos(rot), s = sin(rot);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  }
  mv.xy += q * size * 0.5;
  gl_Position = projectionMatrix * mv;
  vCol = aCol;
  // le particelle attaccate alla camera non devono coprire lo schermo
  vCol.a *= smoothstep(0.15, 0.9, -mv.z);
  vMisc = aMisc;
  vQ = position.xy;
}`;

const frag = /* glsl */ `
uniform float uTime;
varying vec4 vCol;
varying vec4 vMisc;
varying vec2 vQ;
${NOISE_GLSL}
void main() {
  vec2 p = vQ;
  float r = length(p);
  float shape = vMisc.x;
  float seed = vMisc.y * 50.0;
  float t = vMisc.z;
  float a = 0.0;
  vec3 col = vCol.rgb;
  if (shape < 0.5) {
    // glow morbido con nucleo
    a = exp(-r * r * 4.0);
    col *= 1.0 + exp(-r * r * 24.0) * 1.5;
  } else if (shape < 1.5) {
    // fiamma: goccia turbolenta che sale
    vec2 fp = vec2(p.x * (1.25 + p.y * 0.35), p.y + 0.15);
    float n = mmNoise2(fp * 2.6 + vec2(seed, -uTime * 3.5)) - 0.5;
    float f = 1.0 - length(vec2(fp.x, fp.y * 0.8)) + n * 0.55;
    a = smoothstep(0.0, 0.55, f);
    col *= 1.0 + smoothstep(0.35, 0.9, f) * 1.4;
  } else if (shape < 2.5) {
    // sbuffo di fumo: bordo a rumore, lato alto più chiaro
    float n = mmFbm2(p * 1.6 + seed + vec2(0.0, t * 1.5));
    a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.7);
    col *= 0.78 + 0.32 * clamp(p.y * 0.5 + 0.5, 0.0, 1.0) + (n - 0.5) * 0.2;
  } else if (shape < 3.5) {
    // scintilla allungata
    a = exp(-p.x * p.x * 9.0) * smoothstep(1.0, 0.2, abs(p.y));
    col *= 1.0 + exp(-p.x * p.x * 40.0) * 1.5;
  } else if (shape < 4.5) {
    // fiocco/scheggia di ghiaccio a 6 raggi
    float ang = atan(p.y, p.x);
    float arms = pow(abs(cos(ang * 3.0)), 10.0);
    float star = 1.0 - smoothstep(0.0, 0.12 + 0.85 * arms, r);
    a = max(star, exp(-r * r * 10.0) * 0.8);
    col *= 1.0 + exp(-r * r * 30.0);
  } else if (shape < 5.5) {
    // foglia: ellisse a punta con nervatura
    vec2 lp = vec2(p.x * 2.1, p.y);
    float d = length(lp) + abs(p.y) * 0.25;
    a = 1.0 - smoothstep(0.8, 0.9, d);
    col *= 0.85 + 0.25 * smoothstep(0.0, 0.08, abs(p.x)) - 0.12 * p.y;
  } else if (shape < 6.5) {
    // stella arcana a 4 punte
    float sx = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 2.2);
    float sy = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 2.2);
    a = clamp(max(sx, sy) + exp(-r * r * 9.0) * 0.6, 0.0, 1.0);
    col *= 1.0 + exp(-r * r * 30.0) * 1.5;
  } else {
    // brace che pulsa
    a = exp(-r * r * 6.0) * (0.6 + 0.4 * sin(uTime * 12.0 + seed));
  }
  a *= vCol.a;
  if (a < 0.004) discard;
  float add = vMisc.w;
  // alpha premoltiplicato: additive → alpha 0 (somma pura), normale → copre
  gl_FragColor = vec4(col * a, a * (1.0 - add));
}`;

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const rgb = { r: 0, g: 0, b: 0 };

/** Dati di emissione già risolti (colori come float) per uno spawn. */
export interface SpawnStyle {
  /** indice della rampa nella tabella (-1 = colore fisso) */
  ramp: number;
  /** colori fissi candidati (rgb consecutivi) se ramp = -1 */
  colors: Float32Array;
  colorCount: number;
  /** colore che sostituisce la rampa (incantesimo colorato); usato se tint = true */
  tint: boolean;
}

export class ParticlePool {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private n: number;
  private cursor = 0;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private size0: Float32Array;
  private sizeEnd: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private col: Float32Array;
  private opacity: Float32Array;
  private glow: Float32Array;
  private shape: Float32Array;
  private seed: Float32Array;
  private additive: Float32Array;
  private stretch: Float32Array;
  private ramp: Int16Array;
  private orbit: Uint8Array;
  private oc: Float32Array;
  private oa: Float32Array;
  /** tabella delle rampe: MAX_RAMP tappe rgb per voce */
  private rampTable: Float32Array;
  private rampStops: Uint8Array;
  private rampCount = 0;
  private geo: THREE.InstancedBufferGeometry;
  private aPos: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private aMisc: THREE.InstancedBufferAttribute;
  private attrs: THREE.InstancedBufferAttribute[];
  alive = 0;

  constructor(capacity: number, maxRamps = 64) {
    const n = (this.n = capacity);
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n);
    this.size0 = new Float32Array(n);
    this.sizeEnd = new Float32Array(n);
    this.grav = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.col = new Float32Array(n * 3);
    this.opacity = new Float32Array(n);
    this.glow = new Float32Array(n);
    this.shape = new Float32Array(n);
    this.seed = new Float32Array(n);
    this.additive = new Float32Array(n);
    this.stretch = new Float32Array(n);
    this.ramp = new Int16Array(n);
    this.orbit = new Uint8Array(n);
    this.oc = new Float32Array(n * 3);
    this.oa = new Float32Array(n * 6);
    this.rampTable = new Float32Array(maxRamps * MAX_RAMP * 3);
    this.rampStops = new Uint8Array(maxRamps);

    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = () => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aPos = mk();
    this.aCol = mk();
    this.aVel = mk();
    this.aMisc = mk();
    this.geo.setAttribute('aPos', this.aPos);
    this.geo.setAttribute('aCol', this.aCol);
    this.geo.setAttribute('aVel', this.aVel);
    this.geo.setAttribute('aMisc', this.aMisc);
    this.attrs = [this.aPos, this.aCol, this.aVel, this.aMisc];
    this.geo.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime },
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.name = 'particles';
  }

  get capacity(): number {
    return this.n;
  }

  /** Registra (o aggiorna) una rampa di colori; ritorna il suo indice. */
  setRamp(index: number, colors: ReadonlyArray<THREE.Color>): number {
    const stops = Math.min(MAX_RAMP, colors.length);
    const o = index * MAX_RAMP * 3;
    for (let k = 0; k < stops; k++) {
      const c = colors[k]!;
      this.rampTable[o + k * 3] = c.r;
      this.rampTable[o + k * 3 + 1] = c.g;
      this.rampTable[o + k * 3 + 2] = c.b;
    }
    this.rampStops[index] = stops;
    this.rampCount = Math.max(this.rampCount, index + 1);
    return index;
  }

  spawn(p: ParticlePreset, origin: THREE.Vector3, dir: THREE.Vector3 | null, style: SpawnStyle, countScale: number, speedScale: number): void {
    const count = Math.max(1, Math.round(p.count * countScale));
    const shapeIdx = SHAPES.indexOf(presetShape(p));
    const additive = p.blend === 'additive' ? 1 : 0;
    const glow = p.glow ?? (additive ? 2 : 1);
    const opacity = p.opacity ?? (additive ? 1 : 0.6);
    const stretch = p.stretch ?? 0;
    const spin = p.spin ?? 0;
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.n;
      const i3 = i * 3;
      let dx: number, dy: number, dz: number;
      if (p.spread === 'cone' && dir) {
        const a = (p.coneAngle ?? 0.3) * Math.sqrt(Math.random());
        const th = Math.random() * Math.PI * 2;
        const perp1 = tmpA.set(dir.y, -dir.x, 0);
        if (perp1.lengthSq() < 1e-4) perp1.set(0, dir.z, -dir.y);
        perp1.normalize();
        const perp2 = tmpB.crossVectors(dir, perp1).normalize();
        const s = Math.sin(a);
        dx = dir.x * Math.cos(a) + (perp1.x * Math.cos(th) + perp2.x * Math.sin(th)) * s;
        dy = dir.y * Math.cos(a) + (perp1.y * Math.cos(th) + perp2.y * Math.sin(th)) * s;
        dz = dir.z * Math.cos(a) + (perp1.z * Math.cos(th) + perp2.z * Math.sin(th)) * s;
      } else {
        const u = Math.random() * 2 - 1;
        const th = Math.random() * Math.PI * 2;
        const r = Math.sqrt(1 - u * u);
        dx = r * Math.cos(th);
        dy = p.spread === 'up' ? Math.abs(u) * 0.8 + 0.2 : u;
        dz = r * Math.sin(th);
      }
      const sp = (p.speed[0] + Math.random() * (p.speed[1] - p.speed[0])) * speedScale;
      const rad = (p.radius ?? 0) * Math.random();
      this.pos[i3] = origin.x + dx * rad;
      this.pos[i3 + 1] = origin.y + dy * rad;
      this.pos[i3 + 2] = origin.z + dz * rad;
      this.vel[i3] = dx * sp;
      this.vel[i3 + 1] = dy * sp;
      this.vel[i3 + 2] = dz * sp;
      if (style.colorCount > 0) {
        const c = Math.floor(Math.random() * style.colorCount) * 3;
        this.col[i3] = style.colors[c]!;
        this.col[i3 + 1] = style.colors[c + 1]!;
        this.col[i3 + 2] = style.colors[c + 2]!;
      } else {
        this.col[i3] = this.col[i3 + 1] = this.col[i3 + 2] = 1;
      }
      this.ramp[i] = style.tint ? -2 : style.ramp;
      const life = p.life[0] + Math.random() * (p.life[1] - p.life[0]);
      this.life[i] = life;
      this.maxLife[i] = life;
      this.size0[i] = p.size[0] + Math.random() * (p.size[1] - p.size[0]);
      this.sizeEnd[i] = p.sizeEnd;
      this.grav[i] = p.gravity;
      this.drag[i] = p.drag;
      this.opacity[i] = opacity;
      this.glow[i] = glow;
      this.shape[i] = shapeIdx;
      this.seed[i] = Math.random();
      this.additive[i] = additive;
      // allungamento > 0; rotazione codificata come valore negativo (spin)
      this.stretch[i] = stretch > 0 ? stretch : -spin * 0.1;
      this.orbit[i] = p.behavior === 'orbit' ? 1 : 0;
      if (p.orbit) {
        const o = p.orbit;
        this.oc[i3] = origin.x;
        this.oc[i3 + 1] = origin.y;
        this.oc[i3 + 2] = origin.z;
        const i6 = i * 6;
        this.oa[i6] = Math.random() * Math.PI * 2;
        this.oa[i6 + 1] = o.radial < 0 ? (p.radius ?? 3) * (0.5 + Math.random() * 0.5) : 0.3 + Math.random() * 0.6;
        this.oa[i6 + 2] = o.angular[0] + Math.random() * (o.angular[1] - o.angular[0]);
        this.oa[i6 + 3] = o.radial;
        this.oa[i6 + 4] = o.rise[0] + Math.random() * (o.rise[1] - o.rise[0]);
        this.oa[i6 + 5] = 0;
      }
    }
  }

  /** Sposta il centro delle particelle in orbita vicine (per vortici che si muovono). */
  moveOrbitCenters(from: THREE.Vector3, to: THREE.Vector3, radius: number): void {
    for (let i = 0; i < this.n; i++) {
      if (!this.orbit[i] || this.life[i]! <= 0) continue;
      const i3 = i * 3;
      if (Math.abs(this.oc[i3]! - from.x) + Math.abs(this.oc[i3 + 2]! - from.z) > radius) continue;
      this.oc[i3] = to.x;
      this.oc[i3 + 1] = to.y;
      this.oc[i3 + 2] = to.z;
    }
  }

  update(dt: number): void {
    const P = this.aPos.array as Float32Array;
    const C = this.aCol.array as Float32Array;
    const V = this.aVel.array as Float32Array;
    const M = this.aMisc.array as Float32Array;
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i] = this.life[i]! - dt;
      const l = this.life[i]!;
      if (l <= 0) continue;
      const t = 1 - l / this.maxLife[i]!;
      const i3 = i * 3;
      let vx = this.vel[i3]!;
      let vy = this.vel[i3 + 1]!;
      let vz = this.vel[i3 + 2]!;
      if (this.orbit[i]) {
        const i6 = i * 6;
        const px = this.pos[i3]!;
        const py = this.pos[i3 + 1]!;
        const pz = this.pos[i3 + 2]!;
        this.oa[i6] = this.oa[i6]! + this.oa[i6 + 2]! * dt;
        this.oa[i6 + 1] = Math.max(0.05, this.oa[i6 + 1]! + this.oa[i6 + 3]! * dt);
        this.oa[i6 + 5] = this.oa[i6 + 5]! + this.oa[i6 + 4]! * dt;
        const r = this.oa[i6 + 1]! * (1 + this.oa[i6 + 5]! * 0.12);
        this.pos[i3] = this.oc[i3]! + Math.cos(this.oa[i6]!) * r;
        this.pos[i3 + 1] = this.oc[i3 + 1]! + this.oa[i6 + 5]!;
        this.pos[i3 + 2] = this.oc[i3 + 2]! + Math.sin(this.oa[i6]!) * r;
        const inv = 1 / Math.max(dt, 1e-4);
        vx = (this.pos[i3]! - px) * inv;
        vy = (this.pos[i3 + 1]! - py) * inv;
        vz = (this.pos[i3 + 2]! - pz) * inv;
      } else {
        const dr = Math.max(0, 1 - this.drag[i]! * dt);
        vx *= dr;
        vy = vy * dr - this.grav[i]! * dt;
        vz *= dr;
        this.vel[i3] = vx;
        this.vel[i3 + 1] = vy;
        this.vel[i3 + 2] = vz;
        this.pos[i3] = this.pos[i3]! + vx * dt;
        this.pos[i3 + 1] = this.pos[i3 + 1]! + vy * dt;
        this.pos[i3 + 2] = this.pos[i3 + 2]! + vz * dt;
      }
      // colore: rampa sulla vita, colore fisso o tinta dell'incantesimo (bianco → colore)
      const ramp = this.ramp[i]!;
      if (ramp >= 0) {
        sampleRamp(this.rampTable, ramp * MAX_RAMP * 3, this.rampStops[ramp]!, t, rgb);
      } else {
        const k = ramp === -2 ? Math.min(1, t * 4) : 1;
        rgb.r = 1 + (this.col[i3]! - 1) * k;
        rgb.g = 1 + (this.col[i3 + 1]! - 1) * k;
        rgb.b = 1 + (this.col[i3 + 2]! - 1) * k;
      }
      const g = this.glow[i]!;
      const o = w * 4;
      P[o] = this.pos[i3]!;
      P[o + 1] = this.pos[i3 + 1]!;
      P[o + 2] = this.pos[i3 + 2]!;
      P[o + 3] = this.size0[i]! * (1 + (this.sizeEnd[i]! - 1) * t);
      C[o] = rgb.r * g;
      C[o + 1] = rgb.g * g;
      C[o + 2] = rgb.b * g;
      C[o + 3] = lifeAlpha(t) * this.opacity[i]!;
      V[o] = vx;
      V[o + 1] = vy;
      V[o + 2] = vz;
      V[o + 3] = this.stretch[i]!;
      M[o] = this.shape[i]!;
      M[o + 1] = this.seed[i]!;
      M[o + 2] = t;
      M[o + 3] = this.additive[i]!;
      w++;
    }
    this.alive = w;
    this.geo.instanceCount = w;
    this.mesh.visible = w > 0;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      if (w > 0) {
        a.addUpdateRange(0, w * 4);
        a.needsUpdate = true;
      }
    }
  }

  clear(): void {
    this.life.fill(0);
    this.alive = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}
