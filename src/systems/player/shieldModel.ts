// Scudo magico: un disco di energia con trama esagonale, bordo luminoso (fresnel) e increspature
// quando incassa un colpo. Usato in prima persona (mano libera), sul mago in terza persona e sull'avversario.
// Shader leggero, additivo, nessuna texture. Zero allocazioni per frame.
import * as THREE from 'three';

const vert = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uAlpha;
uniform float uHit;       // 0..1 increspatura dell'ultimo colpo
uniform vec2 uHitPos;     // dove è arrivato il colpo (coordinate del disco −1..1)
uniform float uStamina;   // 0..1: lo scudo si "sfilaccia" quando è quasi esaurito
uniform float uPerfect;   // 0..1 lampo della parata perfetta
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;

// distanza dal bordo della cella esagonale più vicina
float hexEdge(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - hC.xy * s, p - (hC.zw + 0.5) * s);
  vec2 g = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
  vec2 a = abs(g);
  return 0.5 - max(dot(a, s * 0.5), a.x);
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float rim = smoothstep(0.78, 1.0, r);
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  float edge = hexEdge(vUv * 5.5 + vec2(0.0, uTime * 0.15));
  float grid = 1.0 - smoothstep(0.0, 0.06, edge);
  // increspatura che parte dal punto colpito
  float d = length(vUv - uHitPos);
  float wave = uHit * smoothstep(0.18, 0.0, abs(d - (1.0 - uHit) * 1.4)) ;
  // scudo stanco: celle che sfarfallano
  float tired = 1.0 - uStamina;
  float cell = hash(floor(vUv * 5.5 + vec2(0.0, uTime * 0.15)));
  float flicker = mix(1.0, step(tired * 0.9, fract(cell + uTime * 2.3)), tired);
  float a = (0.10 + grid * 0.35 * flicker + rim * 0.9 + fres * 0.35 + wave * 1.4 + uPerfect * 0.8) * uAlpha;
  vec3 col = uColor * (0.7 + rim * 1.6 + wave * 2.5) + vec3(1.0) * (uPerfect * 0.9 + wave * 0.4);
  gl_FragColor = vec4(col * a, a);
}
`;

export class ShieldModel {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private alpha = 0;
  private target = 0;
  private hit = 0;
  private perfect = 0;
  private time = 0;
  private size = 1;
  private sizeTarget = 1;

  constructor(color: THREE.ColorRepresentation = '#8fd3ff', radius = 0.55) {
    // calotta leggermente bombata; il fronte (lato convesso) guarda +Z, come Object3D.lookAt
    const geo = new THREE.SphereGeometry(radius * 1.6, 32, 12, 0, Math.PI * 2, 0, 0.36);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, -radius * 1.6 * Math.cos(0.36));
    // uv planari per lo shader (x, y del disco in −1..1 → 0..1)
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const rr = radius * 1.6 * Math.sin(0.36);
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / rr / 2 + 0.5, pos.getY(i) / rr / 2 + 0.5);
    uv.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uTime: { value: 0 },
        uAlpha: { value: 0 },
        uHit: { value: 0 },
        uHitPos: { value: new THREE.Vector2() },
        uStamina: { value: 1 },
        uPerfect: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = 6;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  setColor(c: THREE.ColorRepresentation): void {
    (this.mat.uniforms.uColor!.value as THREE.Color).set(c);
  }

  /** Alzato/abbassato: la comparsa è animata. */
  setRaised(on: boolean): void {
    this.target = on ? 1 : 0;
  }

  /** Moltiplicatore di grandezza (scudo largo a due mani), con transizione morbida. */
  setSize(m: number): void {
    this.sizeTarget = m;
  }

  setStamina(v: number): void {
    this.mat.uniforms.uStamina!.value = v;
  }

  /** Colpo incassato; (x, y) nel disco −1..1 (0,0 = centro). */
  flashHit(x = 0, y = 0, perfect = false): void {
    this.hit = 1;
    (this.mat.uniforms.uHitPos!.value as THREE.Vector2).set(x, y);
    if (perfect) this.perfect = 1;
  }

  update(dt: number): void {
    this.time += dt;
    this.alpha += (this.target - this.alpha) * Math.min(1, dt * (this.target > this.alpha ? 22 : 10));
    this.hit = Math.max(0, this.hit - dt * 2.2);
    this.perfect = Math.max(0, this.perfect - dt * 3);
    const u = this.mat.uniforms;
    u.uTime!.value = this.time;
    u.uAlpha!.value = this.alpha;
    u.uHit!.value = this.hit;
    u.uPerfect!.value = this.perfect;
    this.mesh.visible = this.alpha > 0.01;
    // comparsa "a scatto": il disco si espande
    this.size += (this.sizeTarget - this.size) * Math.min(1, dt * 12);
    const s = (0.6 + 0.4 * Math.min(1, this.alpha * 1.3)) * this.size;
    this.mesh.scale.setScalar(s);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
