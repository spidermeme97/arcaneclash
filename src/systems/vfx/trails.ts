// Scie a nastro per i proiettili: un unico BufferGeometry con N nastri da M punti, rivolti alla camera,
// additivi, che si assottigliano e svaniscono verso la coda. Una draw call per tutte le scie.
// Tutto preallocato: push() scrive in un buffer circolare, update() ricostruisce i vertici in place.
import * as THREE from 'three';

/** Maniglia di una scia: si aggiunge un punto a ogni passo del proiettile, poi si rilascia. */
export interface TrailHandle {
  push(p: THREE.Vector3): void;
  /** la scia smette di crescere e svanisce da sola */
  release(): void;
}

const NOOP: TrailHandle = { push: () => {}, release: () => {} };

/** vita di un punto della scia (s): oltre, la coda sparisce */
const POINT_LIFE = 0.22;
/** distanza minima (m) tra due punti registrati */
const MIN_STEP = 0.08;

interface Slot extends TrailHandle {
  index: number;
  active: boolean;
  released: boolean;
  /** buffer circolare: posizioni xyz e istante di nascita */
  px: Float32Array;
  t: Float32Array;
  head: number;
  count: number;
  width: number;
  color: THREE.Color;
}

const vert = /* glsl */ `
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
varying float vSide;
attribute float aSide;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vSide = aSide;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
varying float vSide;
void main() {
  // bordo morbido: pieno al centro del nastro, trasparente ai lati
  float edge = 1.0 - abs(vSide);
  float a = vAlpha * smoothstep(0.0, 0.8, edge);
  if (a < 0.003) discard;
  // nucleo più chiaro
  vec3 c = mix(vColor, vec3(1.0), smoothstep(0.55, 1.0, edge) * 0.55);
  gl_FragColor = vec4(c * a, a);
}`;

export class TrailPool {
  readonly mesh: THREE.Mesh;
  private slots: Slot[] = [];
  private pos: Float32Array;
  private alpha: Float32Array;
  private col: Float32Array;
  private geo = new THREE.BufferGeometry();
  private time = 0;
  private dirty = false;
  // temporanei
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private tan = new THREE.Vector3();
  private side = new THREE.Vector3();
  private toCam = new THREE.Vector3();

  constructor(private camera: THREE.Camera, readonly trails = 24, readonly points = 24) {
    const verts = trails * points * 2;
    this.pos = new Float32Array(verts * 3);
    this.alpha = new Float32Array(verts);
    this.col = new Float32Array(verts * 3);
    const sideAttr = new Float32Array(verts);
    for (let i = 0; i < verts; i++) sideAttr[i] = i % 2 === 0 ? -1 : 1;
    const idx: number[] = [];
    for (let s = 0; s < trails; s++) {
      for (let i = 0; i < points - 1; i++) {
        const v = (s * points + i) * 2;
        idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    this.geo.setIndex(idx);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(sideAttr, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    for (let i = 0; i < trails; i++) {
      const slot: Slot = {
        index: i,
        active: false,
        released: false,
        px: new Float32Array(points * 3),
        t: new Float32Array(points),
        head: 0,
        count: 0,
        width: 0.2,
        color: new THREE.Color(),
        push: (p) => this.pushPoint(slot, p),
        release: () => {
          slot.released = true;
        },
      };
      this.slots.push(slot);
    }
  }

  /** Scia nuova (o una maniglia muta se il pool è pieno: niente scia, niente errore). */
  trail(color: THREE.ColorRepresentation, width: number): TrailHandle {
    const s = this.slots.find((x) => !x.active);
    if (!s) return NOOP;
    s.active = true;
    s.released = false;
    s.head = 0;
    s.count = 0;
    s.width = width;
    s.color.set(color);
    return s;
  }

  private pushPoint(s: Slot, p: THREE.Vector3): void {
    if (!s.active || s.released) return;
    const n = this.points;
    if (s.count > 0) {
      const last = ((s.head - 1 + n) % n) * 3;
      const dx = p.x - s.px[last]!, dy = p.y - s.px[last + 1]!, dz = p.z - s.px[last + 2]!;
      if (dx * dx + dy * dy + dz * dz < MIN_STEP * MIN_STEP) return;
    }
    const o = s.head * 3;
    s.px[o] = p.x;
    s.px[o + 1] = p.y;
    s.px[o + 2] = p.z;
    s.t[s.head] = this.time;
    s.head = (s.head + 1) % n;
    s.count = Math.min(n, s.count + 1);
  }

  update(dt: number): void {
    this.time += dt;
    const n = this.points;
    let any = false;
    for (const s of this.slots) {
      const base = s.index * n * 2;
      if (!s.active) continue;
      any = true;
      // scarta i punti vecchi dalla coda
      while (s.count > 0) {
        const tail = (s.head - s.count + n) % n;
        if (this.time - s.t[tail]! <= POINT_LIFE) break;
        s.count--;
      }
      if (s.count === 0 && s.released) {
        s.active = false;
        for (let v = 0; v < n * 2; v++) this.alpha[base + v] = 0;
        continue;
      }
      // dal punto più vecchio (i = 0) al più recente
      for (let i = 0; i < n; i++) {
        const v0 = base + i * 2;
        if (i >= s.count) {
          // vertici inutili: collassati sull'ultimo punto, invisibili
          this.alpha[v0] = 0;
          this.alpha[v0 + 1] = 0;
          continue;
        }
        const k = (s.head - s.count + i + n) % n;
        const kPrev = (s.head - s.count + Math.max(0, i - 1) + n) % n;
        const kNext = (s.head - s.count + Math.min(s.count - 1, i + 1) + n) % n;
        this.a.set(s.px[kPrev * 3]!, s.px[kPrev * 3 + 1]!, s.px[kPrev * 3 + 2]!);
        this.b.set(s.px[kNext * 3]!, s.px[kNext * 3 + 1]!, s.px[kNext * 3 + 2]!);
        this.tan.subVectors(this.b, this.a);
        const px = s.px[k * 3]!, py = s.px[k * 3 + 1]!, pz = s.px[k * 3 + 2]!;
        this.toCam.set(this.camera.position.x - px, this.camera.position.y - py, this.camera.position.z - pz);
        this.side.crossVectors(this.tan, this.toCam);
        const len = this.side.length();
        if (len > 1e-6) this.side.multiplyScalar(1 / len);
        else this.side.set(0, 1, 0);
        // spessore: sottile in coda, pieno in testa; svanisce con l'età
        const along = s.count > 1 ? i / (s.count - 1) : 1;
        const age = Math.min(1, (this.time - s.t[k]!) / POINT_LIFE);
        const w = s.width * (0.15 + 0.85 * along);
        const al = along * (1 - age) * (s.released ? 0.8 : 1);
        for (let e = 0; e < 2; e++) {
          const sign = e === 0 ? -1 : 1;
          const vi = v0 + e;
          this.pos[vi * 3] = px + this.side.x * w * sign;
          this.pos[vi * 3 + 1] = py + this.side.y * w * sign;
          this.pos[vi * 3 + 2] = pz + this.side.z * w * sign;
          this.alpha[vi] = al;
          this.col[vi * 3] = s.color.r;
          this.col[vi * 3 + 1] = s.color.g;
          this.col[vi * 3 + 2] = s.color.b;
        }
      }
    }
    if (any || this.dirty) {
      this.dirty = any;
      (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  clear(): void {
    for (const s of this.slots) {
      s.active = false;
      s.count = 0;
    }
    this.alpha.fill(0);
    this.dirty = true;
  }

  /** scie attive (per i test e il pannello debug) */
  get activeCount(): number {
    let c = 0;
    for (const s of this.slots) if (s.active) c++;
    return c;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
