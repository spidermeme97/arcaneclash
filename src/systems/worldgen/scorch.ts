// Campo di bruciature sul terreno: cerchi (x, z, raggio, intensità) condivisi da terreno ed erba via uniform.
// Niente texture: la "maschera" è calcolata nello shader.
import * as THREE from 'three';

export const MAX_SCORCH = 48;

export class ScorchField {
  readonly uniforms = {
    uScorch: { value: Array.from({ length: MAX_SCORCH }, () => new THREE.Vector4()) },
    uScorchCount: { value: 0 },
    uScorchColor: { value: new THREE.Color('#2a1f18') },
  };
  private circles: Array<{ x: number; z: number; r: number; a: number }> = [];

  add(x: number, z: number, r: number, amount: number): void {
    // unisce con un cerchio vicino per non esaurire gli slot
    const near = this.circles.find((c) => Math.hypot(c.x - x, c.z - z) < Math.max(c.r, r) * 0.45);
    if (near) {
      near.r = Math.max(near.r, r);
      near.a = Math.min(1, near.a + amount);
    } else {
      this.circles.push({ x, z, r, a: Math.min(1, amount) });
      if (this.circles.length > MAX_SCORCH) this.circles.shift();
    }
    this.upload();
  }

  /** Riduce la bruciatura nei cerchi che intersecano l'area. */
  heal(x: number, z: number, r: number, amount: number): void {
    for (const c of this.circles) {
      if (Math.hypot(c.x - x, c.z - z) < c.r + r) c.a -= amount;
    }
    this.circles = this.circles.filter((c) => c.a > 0.02);
    this.upload();
  }

  sample(x: number, z: number): number {
    let s = 0;
    for (const c of this.circles) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < c.r) s = Math.max(s, c.a * (1 - Math.max(0, (d - c.r * 0.7) / (c.r * 0.3))));
    }
    return s;
  }

  clear(): void {
    this.circles = [];
    this.upload();
  }

  private upload(): void {
    const u = this.uniforms;
    this.circles.forEach((c, i) => u.uScorch.value[i]!.set(c.x, c.z, c.r, c.a));
    u.uScorchCount.value = this.circles.length;
  }
}

/** Funzione GLSL condivisa (terreno ed erba). */
export const SCORCH_GLSL = /* glsl */ `
uniform vec4 uScorch[${MAX_SCORCH}];
uniform int uScorchCount;
float scorchAt(vec2 p) {
  float s = 0.0;
  for (int i = 0; i < ${MAX_SCORCH}; i++) {
    if (i >= uScorchCount) break;
    vec4 c = uScorch[i];
    float d = length(p - c.xy);
    s = max(s, c.w * (1.0 - smoothstep(c.z * 0.7, c.z, d)));
  }
  return s;
}`;
