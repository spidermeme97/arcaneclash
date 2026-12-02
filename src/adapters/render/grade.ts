// Passo finale unico: tone mapping + sRGB, FXAA, color grading per tema (saturazione, contrasto,
// calore, viraggio ombre/luci), stile acquerello facoltativo (carta, bordi di pigmento, posterizzazione,
// tremolio), vignettatura, flash/danno e infine la grana (dopo l'AA, così non viene impastata).
// Sostituisce OutputPass + GradePass + FXAAPass: un solo passaggio a schermo intero.
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';

export const FinalShader = {
  name: 'FinalShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExposure: { value: 1 },
    uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
    uAA: { value: 1 },
    uSaturation: { value: 1 },
    uContrast: { value: 1 },
    uWarmth: { value: 0 },
    uVignette: { value: 0.3 },
    uGrain: { value: 0.03 },
    uTime: { value: 0 },
    uShadowTint: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uHighlightTint: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uPaper: { value: 0 },
    uEdgeDarken: { value: 0 },
    uPosterize: { value: 0 },
    uWobble: { value: 0 },
    /** desaturazione per lo slow-motion (0..1) */
    uDesaturate: { value: 0 },
    /** flash bianco/colorato delle esplosioni (0..1) */
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 0.9, 0.7) },
    /** tinta rossa quando si subisce danno */
    uHurt: { value: 0 },
    // ── upgrade ──
    /** impact frame (0/1): un paio di fotogrammi a due toni sui colpi decisivi */
    uImpact: { value: 0 },
    uImpactColor: { value: new THREE.Color(1, 0.95, 0.8) },
    /** onde d'urto che deformano lo schermo: xy centro (uv), z raggio (uv verticali), w forza */
    uWaves: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uAspect: { value: 16 / 9 },
    /** dentro un Santuario: la scena vira verso il colore del mago (0..1) */
    uZone: { value: 0 },
    uZoneTint: { value: new THREE.Color(0.7, 0.5, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uAA, uSaturation, uContrast, uWarmth, uVignette, uGrain, uTime, uDesaturate, uFlash, uHurt;
    uniform float uPaper, uEdgeDarken, uPosterize, uWobble;
    uniform vec3 uFlashColor, uShadowTint, uHighlightTint;
    uniform float uImpact, uAspect, uZone;
    uniform vec3 uImpactColor, uZoneTint;
    uniform vec4 uWaves[4];
    varying vec2 vUv;
    uniform float uExposure;
    ${NOISE_GLSL}

    // ACES filmico (approssimazione di S. Hill, come three) + codifica sRGB. Funzioni proprie con nomi
    // propri: three aggiunge già i suoi chunk al prefisso quando il passo disegna sullo schermo.
    vec3 mmRRT(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 mmACES(vec3 c) {
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c *= uExposure / 0.6;
      c = inM * c;
      c = mmRRT(c);
      c = outM * c;
      return clamp(c, 0.0, 1.0);
    }
    vec3 mmSRGB(vec3 c) {
      return mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }
    vec3 tm(vec3 c) { return mmSRGB(mmACES(c)); }
    vec3 tap(vec2 uv) { return tm(texture2D(tDiffuse, uv).rgb); }
    float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

    void main(){
      vec2 uv = vUv;
      if (uWobble > 0.0) {
        float boil = floor(uTime * 6.0);
        vec2 w = vec2(mmNoise2(uv * 9.0 + boil * 0.37), mmNoise2(uv * 9.0 + 31.7 - boil * 0.21)) - 0.5;
        uv += w * uWobble * 0.004;
      }
      // ── onde d'urto: l'immagine si piega su un anello che si allarga ──
      for (int i = 0; i < 4; i++) {
        vec4 wv = uWaves[i];
        if (wv.w <= 0.0) continue;
        vec2 d = uv - wv.xy;
        d.x *= uAspect;
        float r = length(d) + 1e-5;
        float x = (r - wv.z) / max(0.02, wv.z * 0.35);
        float ring = exp(-x * x);
        vec2 dir = d / r;
        dir.x /= uAspect;
        uv -= dir * ring * wv.w * 0.035;
      }
      // ── FXAA (variante compatta a 9 campioni) ──
      vec3 rgbM = tap(uv);
      vec3 col = rgbM;
      float lM = luma(rgbM);
      float range = 0.0;
      if (uAA > 0.5) {
        vec3 rgbNW = tap(uv + vec2(-1.0, -1.0) * uTexel);
        vec3 rgbNE = tap(uv + vec2( 1.0, -1.0) * uTexel);
        vec3 rgbSW = tap(uv + vec2(-1.0,  1.0) * uTexel);
        vec3 rgbSE = tap(uv + vec2( 1.0,  1.0) * uTexel);
        float lNW = luma(rgbNW), lNE = luma(rgbNE), lSW = luma(rgbSW), lSE = luma(rgbSE);
        float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
        float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
        range = lMax - lMin;
        if (range > max(0.0312, lMax * 0.125)) {
          vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
          float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
          float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
          dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * uTexel;
          vec3 rgbA = 0.5 * (tap(uv + dir * (1.0 / 3.0 - 0.5)) + tap(uv + dir * (2.0 / 3.0 - 0.5)));
          vec3 rgbB = rgbA * 0.5 + 0.25 * (tap(uv - dir * 0.5) + tap(uv + dir * 0.5));
          float lB = luma(rgbB);
          col = (lB < lMin || lB > lMax) ? rgbA : rgbB;
        }
      }

      // ── acquerello: bordi di pigmento (campioni larghi) ──
      if (uEdgeDarken > 0.0) {
        vec2 o = uTexel * 2.5;
        float a = luma(tap(uv + vec2(o.x, 0.0))), b = luma(tap(uv - vec2(o.x, 0.0)));
        float c = luma(tap(uv + vec2(0.0, o.y))), d = luma(tap(uv - vec2(0.0, o.y)));
        float edge = smoothstep(0.03, 0.22, abs(a - b) + abs(c - d));
        col *= 1.0 - edge * uEdgeDarken * 0.45;
      }

      // ── color grading ──
      float l = luma(col);
      col = mix(vec3(l), col, uSaturation * (1.0 - uDesaturate * 0.85));
      col = (col - 0.5) * uContrast + 0.5;
      col += vec3(uWarmth, uWarmth * 0.35, -uWarmth) * 0.12;
      // viraggio: grigio medio (#808080) = neutro
      float sh = 1.0 - smoothstep(0.0, 0.55, l);
      float hi = smoothstep(0.45, 1.0, l);
      col += (uShadowTint - 0.5) * sh * 0.5 + (uHighlightTint - 0.5) * hi * 0.5;

      // ── Santuario: luci e ombre virano verso il colore del mago ──
      if (uZone > 0.0) {
        float lz = luma(col);
        vec3 zc = mix(uZoneTint * 0.12, uZoneTint * 1.25, smoothstep(0.05, 0.9, lz));
        col = mix(col, mix(col, zc, 0.6), uZone);
      }

      if (uPosterize > 0.5) {
        vec3 q = floor(col * uPosterize + 0.5) / uPosterize;
        col = mix(col, q, 0.45);
      }
      if (uPaper > 0.0) {
        vec2 px = vUv / uTexel;
        float fib = mmFbm2(px * 0.035) * 0.6 + mmNoise2(px * 0.6) * 0.4;
        float blot = mmFbm2(vUv * vec2(3.0, 2.0) + 4.0);
        col *= 1.0 - uPaper * (0.10 * fib + 0.12 * (blot - 0.5));
        col = mix(col, vec3(0.98, 0.96, 0.9), uPaper * 0.07);
      }

      vec2 dv = vUv - 0.5;
      float vig = smoothstep(0.85, 0.2, length(dv * vec2(1.1, 1.0)));
      col *= mix(1.0, vig, uVignette);
      col = mix(col, vec3(0.6, 0.05, 0.05), uHurt * (1.0 - vig) * 0.8);
      col += uFlashColor * uFlash;
      // impact frame: sagome scure su colore pieno (dopo tutto il resto, ma prima della grana)
      if (uImpact > 0.0) {
        vec3 two = mix(vec3(0.03, 0.02, 0.04), uImpactColor, step(0.42, luma(col)));
        col = mix(col, two, uImpact);
      }
      col += (mmHash12(vUv * 1731.0 + fract(uTime) * 97.0) - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};
