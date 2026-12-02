// Il mondo non deve "fiorire": le superfici illuminate hanno un tetto morbido sotto la soglia del bloom.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stylize, LIT_SOFT_CAP } from '../src/adapters/render/stylize';

function compiled(kind: Parameters<typeof stylize>[1]['kind']): string {
  const m = new THREE.MeshStandardMaterial();
  stylize(m, { kind });
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.physical.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  } as unknown as Parameters<NonNullable<typeof m.onBeforeCompile>>[0];
  m.onBeforeCompile(shader, undefined as never);
  return shader.fragmentShader;
}

/** stessa curva del GLSL: picco → picco compresso */
const cap = (peak: number) => (peak > 0.9 ? 0.9 + (peak - 0.9) / (1 + (peak - 0.9) * 2.5) : peak);

describe('tetto di luminosità del mondo', () => {
  it('la curva resta sotto 1.3 (soglia bloom minima tra i temi) anche con il sole riflesso', () => {
    for (const v of [1, 2, 5, 20, 1000]) expect(cap(v)).toBeLessThan(1.3);
    expect(cap(0.5)).toBe(0.5);
  });

  it.each(['leaves', 'piece', 'terrain', 'rock', 'bark', 'flower'] as const)('%s ha il tetto', (kind) => {
    expect(compiled(kind)).toContain(LIT_SOFT_CAP.trim().slice(0, 40));
  });

  it('il cristallo (magia) non ha il tetto: deve poter brillare', () => {
    expect(compiled('crystal')).not.toContain('mmPeak');
  });
});
