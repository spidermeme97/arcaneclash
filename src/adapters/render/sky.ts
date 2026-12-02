// Cielo procedurale dipinto: gradiente a tre colori, foschia che si fonde con la nebbia della scena,
// sole o luna, nuvole a strati illuminate dal sole, stelle e via lattea. Zero texture.
// Lo stesso shader alimenta l'environment map (PMREM) del renderer.
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';

const vertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // sempre sul piano lontano
}`;

const fragment = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom; uniform vec3 uFogColor;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunSize; uniform float uMoon;
uniform vec3 uCloudColor; uniform float uCloudCover; uniform float uStars; uniform float uTime; uniform float uHaze;
uniform float uClouds;
varying vec3 vDir;
${NOISE_GLSL}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.5)) : mix(uHorizon, uBottom, pow(clamp(-h, 0.0, 1.0), 0.4));
  vec3 sd3 = normalize(uSunDir);
  float sd = max(dot(d, sd3), 0.0);

  // alone del sole (caldo) o della luna (freddo e stretto)
  float glow = mix(pow(sd, 8.0) * 0.22 + pow(sd, 64.0) * 0.35, pow(sd, 90.0) * 0.2, uMoon);
  col += uSunColor * glow;
  // foschia luminosa verso il sole vicino all'orizzonte
  col = mix(col, uSunColor * 0.9 + uHorizon * 0.4, pow(sd, 4.0) * (1.0 - smoothstep(0.0, 0.3, abs(h))) * 0.2 * (1.0 - uMoon));

  // disco
  float disc = smoothstep(1.0 - uSunSize * 0.0011, 1.0 - uSunSize * 0.0007, sd);
  if (uMoon > 0.5) {
    vec3 t1 = normalize(cross(sd3, vec3(0.0, 1.0, 0.0)));
    vec3 t2 = cross(t1, sd3);
    vec2 mp = vec2(dot(d, t1), dot(d, t2)) * 900.0;
    float crater = mmFbm2(mp * 0.25 + 3.0);
    col += uSunColor * disc * (1.6 + crater * 0.9);
  } else {
    col += uSunColor * disc * 3.0;
  }

  // nuvole a due strati, proiettate su una cupola
  if (h > 0.0 && uClouds > 0.5) {
    vec2 uv = d.xz / (h + 0.18);
    vec2 drift = vec2(uTime * 0.006, uTime * 0.0025);
    float base = mmFbm2(uv * 1.3 + drift);
    float det = mmFbm2(uv * 4.1 - drift * 1.7 + base);
    float c = base * 0.75 + det * 0.35;
    float cover = smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.28, c);
    // spessore → lato in ombra più scuro, bordi illuminati dal sole
    float thick = smoothstep(1.0 - uCloudCover + 0.1, 1.0 - uCloudCover + 0.55, c);
    float toward = pow(sd, 2.0);
    vec3 lit = uCloudColor * (0.95 + 0.25 * toward);
    vec3 shade = mix(uCloudColor * 0.62, uHorizon, 0.25) * (0.85 + 0.15 * (1.0 - uMoon));
    vec3 cc = mix(lit, shade, thick * 0.75);
    cc += uSunColor * (1.0 - thick) * cover * toward * 0.45;
    col = mix(col, cc, cover * smoothstep(0.0, 0.18, h) * 0.92);
  }

  // stelle e via lattea (temi notturni)
  if (uStars > 0.0 && h > 0.0) {
    vec2 sp = d.xz / (h + 0.35) * 260.0;
    vec2 cell = floor(sp);
    float rnd = mmHash12(cell);
    vec2 f = fract(sp) - 0.5;
    float star = step(0.993, rnd) * smoothstep(0.35, 0.0, length(f)) * smoothstep(0.0, 0.25, h);
    float tw = 0.6 + 0.4 * sin(uTime * (1.5 + rnd * 3.0) + rnd * 40.0);
    col += vec3(0.9, 0.95, 1.0) * star * tw * uStars * 1.6;
    float band = exp(-pow(dot(d, normalize(vec3(0.6, 0.25, -0.75))) * 3.2, 2.0));
    float neb = mmFbm2(d.xz / (h + 0.5) * 6.0);
    col += vec3(0.35, 0.4, 0.7) * band * neb * uStars * 0.25 * smoothstep(0.0, 0.3, h);
  }

  // foschia: l'orizzonte coincide con il colore della nebbia della scena (niente fascia visibile)
  // proprio all'orizzonte il cielo è esattamente il colore della nebbia (come le colline lontane)
  float hz = 1.0 - smoothstep(-0.02, mix(0.08, 0.32, uHaze), h);
  float hzAmt = mix(clamp(uHaze * 1.4, 0.0, 1.0), 1.0, 1.0 - smoothstep(0.0, 0.035, h));
  col = mix(col, uFogColor, hz * hzAmt);
  if (h < 0.0) col = uFogColor;

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly uniforms = {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uBottom: { value: new THREE.Color() },
    uFogColor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uSunSize: { value: 0.5 },
    uMoon: { value: 0 },
    uCloudColor: { value: new THREE.Color() },
    uCloudCover: { value: 0.4 },
    uStars: { value: 0 },
    uTime: { value: 0 },
    uHaze: { value: 0.6 },
    uClouds: { value: 1 },
  };

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.material);
    this.mesh.scale.setScalar(900);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  update(dt: number, cameraPos: THREE.Vector3): void {
    this.uniforms.uTime.value += dt;
    this.mesh.position.copy(cameraPos);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
