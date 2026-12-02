// Telegrafi a terra: anelli piatti che si riempiono (a spicchio) per dire "sta caricando qui" o "qui
// colpirà". Sono INFORMAZIONE su cui il giocatore reagisce: nessuna impostazione grafica li toglie.
// Pool preallocato; ogni maniglia va aggiornata ogni frame con set(), se smette sparisce da sola.
import * as THREE from 'three';

export interface MarkHandle {
  /** posizione a terra, raggio (m), colore, riempimento 0..1 (spicchio), intensità 0..1 */
  set(x: number, y: number, z: number, radius: number, color: THREE.ColorRepresentation, fill: number, strength?: number): void;
  release(): void;
}

const NOOP: MarkHandle = { set: () => {}, release: () => {} };
/** senza set() per questo tempo (s) il segno svanisce */
const HOLD_S = 0.12;

const vert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uFill;
uniform float uAlpha;
uniform float uTime;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  // bordo netto + anello interno tratteggiato che gira
  float rim = smoothstep(0.9, 0.95, r) * (1.0 - smoothstep(0.97, 1.0, r));
  float ang = atan(vUv.y, vUv.x);
  float a01 = fract(ang / 6.2831853 + 0.25);
  float dash = step(0.5, fract(a01 * 24.0 - uTime * 0.6)) * smoothstep(0.78, 0.8, r) * (1.0 - smoothstep(0.83, 0.85, r));
  // spicchio pieno che cresce con il riempimento
  float wedge = step(a01, uFill) * (1.0 - smoothstep(0.86, 0.9, r)) * 0.22;
  float core = (1.0 - smoothstep(0.0, 0.08, r)) * 0.5;
  float a = (rim * 0.9 + dash * 0.5 + wedge + core) * uAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor * a, a);
}`;

interface Slot extends MarkHandle {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  used: boolean;
  /** secondi dall'ultimo set() */
  idle: number;
}

export class GroundMarks {
  readonly group = new THREE.Group();
  private slots: Slot[] = [];
  private time = 0;

  constructor(capacity = 12) {
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < capacity; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        uniforms: { uColor: { value: new THREE.Color() }, uFill: { value: 0 }, uAlpha: { value: 0 }, uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const slot: Slot = {
        mesh,
        mat,
        used: false,
        idle: Infinity,
        set: (x, y, z, radius, color, fill, strength = 1) => {
          if (!slot.used) return;
          slot.idle = 0;
          mesh.position.set(x, y + 0.04, z);
          mesh.scale.setScalar(Math.max(0.05, radius));
          (mat.uniforms['uColor']!.value as THREE.Color).set(color);
          mat.uniforms['uFill']!.value = Math.max(0, Math.min(1, fill));
          mat.uniforms['uAlpha']!.value = Math.max(0, Math.min(1, strength));
          mesh.visible = true;
        },
        release: () => {
          slot.used = false;
          slot.idle = Infinity;
          mesh.visible = false;
        },
      };
      this.slots.push(slot);
    }
  }

  /** Una maniglia libera (o una muta se il pool è pieno). */
  acquire(): MarkHandle {
    const s = this.slots.find((x) => !x.used);
    if (!s) return NOOP;
    s.used = true;
    s.idle = Infinity;
    return s;
  }

  update(dt: number): void {
    this.time += dt;
    for (const s of this.slots) {
      if (!s.mesh.visible) continue;
      s.idle += dt;
      s.mat.uniforms['uTime']!.value = this.time;
      if (s.idle > HOLD_S) s.mesh.visible = false;
    }
  }

  /** segni visibili ora (per i test) */
  get visibleCount(): number {
    let c = 0;
    for (const s of this.slots) if (s.mesh.visible) c++;
    return c;
  }

  clear(): void {
    for (const s of this.slots) s.mesh.visible = false;
  }
}
