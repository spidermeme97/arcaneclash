// Frammenti GLSL condivisi: rumore procedurale (niente texture) usato da terreno, pezzi, chiome e cielo.

export const NOISE_GLSL = /* glsl */ `
float mmHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float mmHash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float mmNoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mmHash12(i), mmHash12(i + vec2(1.0, 0.0)), u.x),
             mix(mmHash12(i + vec2(0.0, 1.0)), mmHash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float mmNoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mmHash13(i), b = mmHash13(i + vec3(1,0,0)), c = mmHash13(i + vec3(0,1,0)), d = mmHash13(i + vec3(1,1,0));
  float e = mmHash13(i + vec3(0,0,1)), f1 = mmHash13(i + vec3(1,0,1)), g = mmHash13(i + vec3(0,1,1)), h = mmHash13(i + vec3(1,1,1));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, f1, u.x), mix(g, h, u.x), u.y), u.z);
}
float mmFbm2(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * mmNoise2(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
float mmFbm3(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * mmNoise3(p); p = p * 2.07 + 11.3; a *= 0.5; }
  return s;
}
`;
