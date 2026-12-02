// Grafica del Santuario e del Cerchio Minimo: cupola trasparente col colore del mago (bordo più luminoso,
// fasce che scorrono), anello a terra sempre leggibile, crescita all'attivazione, crollo in schegge
// alla fine o quando perde lo scontro; la bolla del Cerchio Minimo.
// Tutto preallocato (cupole, bolle, schegge in un InstancedMesh): niente allocazioni per frame.
// La cupola e l'anello sono INFORMAZIONE (dove vale il colpo garantito): nessuna impostazione grafica li toglie.
import * as THREE from 'three';
import type { DomainState } from '../../combat/domain';
import { MINIMAL_CIRCLE_RADIUS, MINIMAL_CIRCLE_S } from '../../combat/rules';

const DOMES = 4;
const BUBBLES = 4;
const SHARDS = 192;
const SHARDS_PER_COLLAPSE = 96;
const GROW_S = 0.7;
const SHARD_LIFE_S = 1.6;
const GRAVITY = 9;

const VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  varying float vAng;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-mv.xyz);
    vY = position.y;
    vAng = atan(position.z, position.x);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uBands;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  varying float vAng;
  void main() {
    // dall'interno: una fascia di rune che gira lenta all'orizzonte (il mondo del mago che ti circonda)
    float inner = gl_FrontFacing ? 0.0 : 1.0;
    float cell = fract(vAng * 7.6394 + uTime * 0.05);
    float glyph = step(0.35, cell) * step(cell, 0.65) * step(0.5, fract(vY * 18.0 + floor(vAng * 7.6394) * 0.37));
    float runeBand = inner * glyph * smoothstep(0.05, 0.12, vY) * smoothstep(0.32, 0.22, vY) * 0.55;
    float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
    rim = rim * rim;
    float band = smoothstep(0.86, 1.0, sin(vY * uBands - uTime * 2.4)) * 0.3;
    float a = (0.06 + rim * 0.6 + band + runeBand) * uOpacity;
    gl_FragColor = vec4(uColor * (0.7 + rim * 0.8), a);
  }
`;

function shellMaterial(bands: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#ffffff') },
      uOpacity: { value: 1 },
      uTime: { value: 0 },
      uBands: { value: bands },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

interface Dome {
  group: THREE.Group;
  shell: THREE.Mesh;
  ring: THREE.Mesh;
  shellMat: THREE.ShaderMaterial;
  ringMat: THREE.MeshBasicMaterial;
  owner: string | null;
  color: string;
  age: number;
  /** ancora in uso in questo frame */
  seen: boolean;
}

interface Bubble {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  owner: string | null;
  color: string;
  seen: boolean;
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const c = new THREE.Color();
const ZERO_SCALE = new THREE.Matrix4().makeScale(0, 0, 0);

export class DomainView {
  readonly group = new THREE.Group();
  private domes: Dome[] = [];
  private bubbles: Bubble[] = [];
  private shards: THREE.InstancedMesh;
  /** per scheggia: posizione, velocità, rotazione, velocità di rotazione, vita (Float32Array: niente oggetti) */
  private sPos = new Float32Array(SHARDS * 3);
  private sVel = new Float32Array(SHARDS * 3);
  private sRot = new Float32Array(SHARDS * 3);
  private sSpin = new Float32Array(SHARDS * 3);
  private sLife = new Float32Array(SHARDS);
  private sSize = new Float32Array(SHARDS);
  private nextShard = 0;
  private liveShards = 0;
  /** generatore pseudo-casuale locale (solo grafica) */
  private seed = 12345;
  private time = 0;

  constructor() {
    this.group.name = 'domains';
    const shellGeo = new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const ringGeo = new THREE.RingGeometry(0.96, 1, 128, 1);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < DOMES; i++) {
      const shellMat = shellMaterial(22);
      const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const shell = new THREE.Mesh(shellGeo, shellMat);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.08;
      ring.renderOrder = 5;
      shell.renderOrder = 4;
      const group = new THREE.Group();
      group.add(shell, ring);
      group.visible = false;
      this.group.add(group);
      this.domes.push({ group, shell, ring, shellMat, ringMat, owner: null, color: '', age: 0, seen: false });
    }
    const bubbleGeo = new THREE.SphereGeometry(1, 32, 16);
    for (let i = 0; i < BUBBLES; i++) {
      const mat = shellMaterial(30);
      const mesh = new THREE.Mesh(bubbleGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.bubbles.push({ mesh, mat, owner: null, color: '', seen: false });
    }
    const shardGeo = new THREE.TetrahedronGeometry(1, 0);
    shardGeo.scale(0.5, 1.4, 0.15);
    const shardMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    this.shards = new THREE.InstancedMesh(shardGeo, shardMat, SHARDS);
    this.shards.frustumCulled = false;
    this.shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < SHARDS; i++) {
      this.shards.setMatrixAt(i, ZERO_SCALE);
      this.shards.setColorAt(i, c.set('#ffffff'));
    }
    this.group.add(this.shards);
  }

  private rand(): number {
    // xorshift: deterministico e senza allocazioni (solo per la grafica)
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  /** Il santuario crolla: la cupola sparisce e si rompe in schegge che cadono. */
  collapse(st: DomainState, color: string): void {
    for (const d of this.domes) {
      if (d.owner === st.id) {
        d.owner = null;
        d.group.visible = false;
      }
    }
    c.set(color);
    const r = st.radius;
    for (let k = 0; k < SHARDS_PER_COLLAPSE; k++) {
      const i = this.nextShard;
      this.nextShard = (this.nextShard + 1) % SHARDS;
      // punto a caso sulla semisfera
      const az = this.rand() * Math.PI * 2;
      const el = Math.asin(this.rand());
      const ce = Math.cos(el);
      const nx = Math.cos(az) * ce;
      const ny = Math.sin(el);
      const nz = Math.sin(az) * ce;
      this.sPos[i * 3] = st.cx + nx * r;
      this.sPos[i * 3 + 1] = st.cy + ny * r;
      this.sPos[i * 3 + 2] = st.cz + nz * r;
      const out = 1.5 + this.rand() * 3;
      this.sVel[i * 3] = nx * out;
      this.sVel[i * 3 + 1] = ny * out * 0.5 - this.rand() * 2;
      this.sVel[i * 3 + 2] = nz * out;
      for (let a = 0; a < 3; a++) {
        this.sRot[i * 3 + a] = this.rand() * Math.PI * 2;
        this.sSpin[i * 3 + a] = (this.rand() - 0.5) * 8;
      }
      if (this.sLife[i]! <= 0) this.liveShards++;
      this.sLife[i] = SHARD_LIFE_S * (0.7 + this.rand() * 0.3);
      this.sSize[i] = 0.5 + this.rand() * 0.7;
      this.shards.setColorAt(i, c);
    }
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
  }

  /**
   * Aggiorna cupole e bolle dagli stati. `colorOf` dà il colore del mago (stringa CSS).
   * Chiamata una volta per frame.
   */
  update(dt: number, states: readonly DomainState[], colorOf: (id: string) => string, shareOf: (st: DomainState) => number): void {
    this.time += dt;
    for (const d of this.domes) d.seen = false;
    for (const b of this.bubbles) b.seen = false;
    for (const st of states) {
      if (st.phase === 'active') this.syncDome(st, dt, colorOf, shareOf);
      if (st.circleTimer > 0) this.syncBubble(st, colorOf);
    }
    for (const d of this.domes) {
      if (!d.seen && d.owner !== null) {
        d.owner = null;
        d.group.visible = false;
      }
    }
    for (const b of this.bubbles) {
      if (!b.seen && b.owner !== null) {
        b.owner = null;
        b.mesh.visible = false;
      }
    }
    this.updateShards(dt);
  }

  private syncDome(st: DomainState, dt: number, colorOf: (id: string) => string, shareOf: (st: DomainState) => number): void {
    let d: Dome | null = null;
    for (const x of this.domes) if (x.owner === st.id) d = x;
    if (!d) {
      for (const x of this.domes) if (x.owner === null) d = x;
      if (!d) return;
      d.owner = st.id;
      d.age = 0;
      d.group.visible = true;
    }
    d.seen = true;
    const color = colorOf(st.id);
    if (color !== d.color) {
      d.color = color;
      (d.shellMat.uniforms['uColor']!.value as THREE.Color).set(color);
      d.ringMat.color.set(color);
    }
    d.age += dt;
    // crescita con un piccolo rimbalzo
    const k = Math.min(1, d.age / GROW_S);
    const grow = 1 - Math.pow(1 - k, 3) + Math.sin(k * Math.PI) * 0.06;
    const r = st.radius * Math.max(0.03, grow);
    d.group.position.set(st.cx, st.cy, st.cz);
    d.shell.scale.setScalar(r);
    d.ring.scale.set(st.radius, 1, st.radius);
    // ultimi 1,5 s: la cupola sfarfalla (sta per crollare); in uno scontro pulsa secondo la fune
    let op = 1;
    if (st.timer < 1.5) op = 0.55 + 0.45 * Math.abs(Math.sin(this.time * 14));
    if (st.clash) op = 0.4 + 0.9 * shareOf(st) * (0.75 + 0.25 * Math.sin(this.time * 22));
    d.shellMat.uniforms['uOpacity']!.value = op;
    d.shellMat.uniforms['uTime']!.value = this.time;
    d.ringMat.opacity = 0.5 + 0.3 * op;
  }

  private syncBubble(st: DomainState, colorOf: (id: string) => string): void {
    let b: Bubble | null = null;
    for (const x of this.bubbles) if (x.owner === st.id) b = x;
    if (!b) {
      for (const x of this.bubbles) if (x.owner === null) b = x;
      if (!b) return;
      b.owner = st.id;
      b.mesh.visible = true;
    }
    b.seen = true;
    const color = colorOf(st.id);
    if (color !== b.color) {
      b.color = color;
      (b.mat.uniforms['uColor']!.value as THREE.Color).set(color);
    }
    // si accende in fretta, si spegne negli ultimi 0,5 s
    const born = Math.min(1, (MINIMAL_CIRCLE_S - st.circleTimer) / 0.2);
    const fade = Math.min(1, st.circleTimer / 0.5);
    b.mesh.position.set(st.circleX, st.circleY, st.circleZ);
    b.mesh.scale.setScalar(MINIMAL_CIRCLE_RADIUS * (0.6 + 0.4 * born));
    b.mat.uniforms['uOpacity']!.value = 0.9 * fade;
    b.mat.uniforms['uTime']!.value = this.time;
  }

  private updateShards(dt: number): void {
    if (this.liveShards <= 0) return;
    for (let i = 0; i < SHARDS; i++) {
      const life = this.sLife[i]!;
      if (life <= 0) continue;
      const left = life - dt;
      this.sLife[i] = left;
      if (left <= 0) {
        this.liveShards--;
        this.shards.setMatrixAt(i, ZERO_SCALE);
        continue;
      }
      const j = i * 3;
      this.sVel[j + 1] = this.sVel[j + 1]! - GRAVITY * dt;
      for (let a = 0; a < 3; a++) {
        this.sPos[j + a] = this.sPos[j + a]! + this.sVel[j + a]! * dt;
        this.sRot[j + a] = this.sRot[j + a]! + this.sSpin[j + a]! * dt;
      }
      const k = Math.min(1, left / 0.5) * this.sSize[i]!;
      p.set(this.sPos[j]!, this.sPos[j + 1]!, this.sPos[j + 2]!);
      q.setFromEuler(e.set(this.sRot[j]!, this.sRot[j + 1]!, this.sRot[j + 2]!));
      s.setScalar(k);
      this.shards.setMatrixAt(i, m4.compose(p, q, s));
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    for (const d of this.domes) {
      d.owner = null;
      d.group.visible = false;
    }
    for (const b of this.bubbles) {
      b.owner = null;
      b.mesh.visible = false;
    }
    for (let i = 0; i < SHARDS; i++) {
      this.sLife[i] = 0;
      this.shards.setMatrixAt(i, ZERO_SCALE);
    }
    this.liveShards = 0;
    this.shards.instanceMatrix.needsUpdate = true;
  }
}
