// Patch "pittoriche" per i materiali standard di three: luce avvolgente, controluce dal cielo,
// macchie di colore in spazio mondo e, per tipo, dettaglio procedurale (pezzi, rocce) e vento (chiome).
// Tutto via onBeforeCompile: i materiali restano MeshStandardMaterial (ombre, nebbia, luci, env gratis).
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';
import { shared } from './shared';

export type StylizeKind = 'plain' | 'terrain' | 'piece' | 'leaves' | 'bark' | 'rock' | 'flower' | 'crystal';

export interface StylizeOptions {
  kind: StylizeKind;
  /** macchie di colore (moltiplicate per shared.uMottle) */
  mottle?: boolean;
  /** codice extra nel fragment dopo color_fragment (può usare vMmWorld) */
  extraFragHead?: string;
  extraColor?: string;
  extraUniforms?: Record<string, THREE.IUniform>;
}

type Shader = THREE.WebGLProgramParametersWithUniforms;

function inject(src: string, include: string, code: string, where: 'before' | 'after' | 'replace'): string {
  const tag = `#include <${include}>`;
  if (!src.includes(tag)) return src;
  if (where === 'replace') return src.replace(tag, code);
  return src.replace(tag, where === 'before' ? `${code}\n${tag}` : `${tag}\n${code}`);
}

// ───────────────────────────── vertice ─────────────────────────────
const VERT_HEAD = /* glsl */ `
varying vec3 vMmWorld;
varying float vMmMottle;
uniform float uTime;
${NOISE_GLSL}
uniform vec2 uWind;
uniform float uFoliageSway;
`;

const PIECE_VERT_HEAD = /* glsl */ `
attribute vec3 aCorner;
attribute vec3 aAxis;
attribute vec4 aFx;
varying vec3 vMmLocal;
varying vec3 vMmHalf;
varying vec3 vMmAxis;
varying vec4 vMmFx;
`;

/** Bisello a dimensione costante in metri: lo scaling non uniforme dell'istanza non lo stira. */
const PIECE_NORMAL = /* glsl */ `
#ifdef USE_INSTANCING
  vec3 mmSc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#else
  vec3 mmSc = vec3(1.0);
#endif
  mmSc = max(mmSc, vec3(1e-4));
  // normale reale (indipendente dalla scala) pre-moltiplicata: three la divide per la scala dell'istanza
  objectNormal = normal * mmSc;
#ifdef USE_INSTANCING
  vMmNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / mmSc));
#else
  vMmNormalW = normalize(mat3(modelMatrix) * normal);
#endif
`;
const PIECE_BEGIN = /* glsl */ `
  float mmB = min(0.035, 0.22 * min(mmSc.x, min(mmSc.y, mmSc.z)));
  vec3 mmLocal = aCorner * (mmSc * 0.5 - mmB) + aAxis * mmB;
  transformed = mmLocal / mmSc;
  vMmLocal = mmLocal;
  vMmHalf = mmSc * 0.5;
  vMmAxis = normal;
  vMmFx = aFx;
`;

/** Oscillazione nel vento in spazio mondo, riportata nello spazio locale dell'istanza. */
const SWAY_BEGIN = (amp: string, flutter: string, base: string) => /* glsl */ `
  {
  #ifdef USE_INSTANCING
    mat3 mmIM = mat3(modelMatrix) * mat3(instanceMatrix);
    vec3 mmBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #else
    mat3 mmIM = mat3(modelMatrix);
    vec3 mmBase = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #endif
    vec3 mmWp = mmIM * transformed;
    float mmH = max(0.0, mmWp.y + ${base});
    float mmPhase = mmBase.x * 0.37 + mmBase.z * 0.29;
    float mmGust = 0.55 + 0.45 * sin(uTime * 0.45 + mmBase.x * 0.03);
    float mmS = (sin(uTime * 1.3 + mmPhase) * 0.6 + sin(uTime * 2.1 + mmPhase * 1.7) * 0.25 + 0.35) * mmGust;
    vec3 mmOff = vec3(uWind.x, 0.0, uWind.y) * mmS * ${amp} * mmH * mmH * uFoliageSway;
    mmOff += vec3(sin(uTime * 5.0 + mmWp.y * 3.0 + mmPhase), sin(uTime * 4.3 + mmWp.x * 2.0), cos(uTime * 5.7 + mmWp.z * 3.0)) * ${flutter} * mmH * uFoliageSway;
    transformed += inverse(mmIM) * mmOff;
  }
`;

const WORLD_VARYING = /* glsl */ `
  {
    vec4 mmW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mmW = instanceMatrix * mmW;
  #endif
    vMmWorld = (modelMatrix * mmW).xyz;
    // macchie a bassa frequenza calcolate per vertice (risparmio per pixel)
    vMmMottle = mmFbm2(vMmWorld.xz * 0.06 + vMmWorld.y * 0.05);
  }
`;

// ───────────────────────────── frammento ─────────────────────────────
const FRAG_HEAD = /* glsl */ `
varying vec3 vMmWorld;
varying float vMmMottle;
uniform float uTime;
uniform float uWrap;
uniform float uMottle;
uniform float uRim;
uniform float uTranslucency;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
${NOISE_GLSL}
`;

const PIECE_FRAG_HEAD = /* glsl */ `
varying vec3 vMmLocal;
varying vec3 vMmHalf;
varying vec3 vMmAxis;
varying vec4 vMmFx;
float mmRidge(vec2 p) { return 1.0 - abs(mmNoise2(p) * 2.0 - 1.0); }
`;

/** Dettaglio procedurale per tipo di pezzo: 0 mattone, 1 pietra, 2 legno, 3 tegola. */
const PIECE_COLOR = /* glsl */ `
  float mmEmber = 0.0;
  float mmFrost = vMmFx.w;
  {
    vec3 ap = abs(vMmAxis);
    vec3 lp = vMmLocal;
    vec2 uv; vec2 hh;
    if (ap.x > ap.y && ap.x > ap.z) { uv = lp.zy; hh = vMmHalf.zy; }
    else if (ap.y > ap.z) { uv = lp.xz; hh = vMmHalf.xz; }
    else { uv = lp.xy; hh = vMmHalf.xy; }
    vec2 e2 = hh - abs(uv);
    float edge = min(e2.x, e2.y);
    float seed = vMmFx.y * 37.0;
    float kind = vMmFx.x;
    float shade = 1.0;
    vec3 tint = vec3(1.0);
    vec3 wp = lp + seed;
    if (kind < 0.5) {
      // mattone: grana fine, macchie, bordi consumati più scuri (malta)
      float n = mmNoise3(wp * 22.0);
      float b = mmNoise3(wp * 3.0);
      shade = 0.86 + 0.18 * b + 0.1 * (n - 0.5);
      shade *= mix(0.62, 1.0, smoothstep(0.0, 0.045, edge + (n - 0.5) * 0.02));
      float chip = step(0.8, mmNoise3(wp * 9.0)) * (1.0 - smoothstep(0.0, 0.06, edge));
      shade *= 1.0 - chip * 0.25;
    } else if (kind < 1.5) {
      // pietra: chiazze ampie, crepe, licheni sulle facce rivolte in alto
      float b = mmFbm3(wp * 1.6);
      float n = mmNoise3(wp * 14.0);
      shade = 0.78 + 0.38 * b + 0.08 * (n - 0.5);
      float crack = smoothstep(0.93, 0.985, mmRidge(uv * 2.2 + seed));
      shade *= 1.0 - crack * 0.45;
      shade *= mix(0.72, 1.0, smoothstep(0.0, 0.08, edge));
      float up = clamp(normalize(vMmNormalW).y, 0.0, 1.0);
      float moss = smoothstep(0.55, 0.75, mmFbm3(wp * 2.3 + 3.0)) * (0.3 + 0.7 * smoothstep(0.2, 0.9, up));
      tint = mix(vec3(1.0), uMoss / max(0.001, dot(diffuseColor.rgb, vec3(0.333))), moss * 0.55);
    } else if (kind < 2.5) {
      // legno: venature lungo l'asse più lungo
      vec3 h = vMmHalf;
      float along = h.x > h.y && h.x > h.z ? lp.x : (h.y > h.z ? lp.y : lp.z);
      float across = h.x > h.y && h.x > h.z ? lp.y + lp.z : (h.y > h.z ? lp.x + lp.z : lp.x + lp.y);
      float g = sin((across * 38.0 + mmNoise2(vec2(along * 1.5, across * 6.0) + seed) * 5.0)) * 0.5 + 0.5;
      shade = 0.8 + 0.22 * g + 0.1 * (mmNoise2(vec2(along * 9.0, across * 40.0)) - 0.5);
      shade *= mix(0.7, 1.0, smoothstep(0.0, 0.03, edge));
    } else if (kind > 3.5) {
      // vetro: liscio e chiaro, riflesso obliquo, cornice più scura ai bordi
      float streak = smoothstep(0.08, 0.0, abs(fract((lp.x + lp.y) * 1.6 + seed) - 0.5) - 0.32);
      shade = 1.08 + 0.22 * streak;
      shade *= mix(0.72, 1.0, smoothstep(0.0, 0.025, edge));
    } else {
      // tegola: più scura verso il bordo inferiore, muschio a chiazze
      float d = lp.z / max(0.001, vMmHalf.z);
      shade = 0.8 + 0.25 * smoothstep(-1.0, 1.0, d) + 0.12 * (mmNoise3(wp * 10.0) - 0.5);
      shade *= mix(0.6, 1.0, smoothstep(0.0, 0.03, edge));
      float moss = smoothstep(0.62, 0.8, mmFbm3(wp * 3.0 + vMmWorld * 0.4));
      tint = mix(vec3(1.0), uMoss / max(0.001, dot(diffuseColor.rgb, vec3(0.333))), moss * 0.4);
    }
    diffuseColor.rgb *= shade * tint;
    // bruciatura: carbone a chiazze e braci nelle crepe
    float burn = vMmFx.z;
    if (burn > 0.01) {
      float cn = mmFbm3(wp * 4.0 + 7.0);
      float charred = smoothstep(1.0 - burn, 1.15 - burn, cn);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.25, charred * 0.8);
      float crack = smoothstep(0.86, 0.97, mmRidge(uv * 6.0 + seed * 3.0));
      mmEmber = crack * smoothstep(0.35, 0.9, burn) * (0.6 + 0.4 * sin(uTime * 3.0 + seed * 10.0 + cn * 8.0));
    }
    // ghiaccio: più chiaro e luccicante
    if (mmFrost > 0.01) {
      float sp = step(0.985, mmNoise3(lp * 60.0 + floor(uTime * 2.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.95, 1.0), mmFrost * 0.35) + sp * mmFrost * 0.6;
    }
  }
`;

const MOTTLE_COLOR = /* glsl */ `
  {
    float mmM = vMmMottle;
    float mmF = mmNoise2(vMmWorld.xz * 0.9 + vMmWorld.y * 0.7);
    vec3 mmWarm = diffuseColor.rgb * vec3(1.08, 1.02, 0.86);
    vec3 mmCool = diffuseColor.rgb * vec3(0.9, 0.98, 1.06);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(mmCool, mmWarm, mmM), uMottle);
    diffuseColor.rgb *= 1.0 + (mmF - 0.5) * 0.12 * uMottle;
  }
`;

const ROCK_COLOR = /* glsl */ `
  {
    vec3 wn = normalize(vMmNormalW);
    float b = mmFbm3(vMmWorld * 0.9);
    float n = mmNoise3(vMmWorld * 9.0);
    diffuseColor.rgb *= 0.78 + 0.4 * b + 0.1 * (n - 0.5);
    float strata = sin(vMmWorld.y * 9.0 + b * 6.0) * 0.5 + 0.5;
    diffuseColor.rgb *= 0.93 + 0.07 * strata;
    float moss = smoothstep(0.35, 0.8, wn.y) * smoothstep(0.4, 0.65, mmFbm3(vMmWorld * 1.7 + 4.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, uMoss * (0.8 + 0.3 * n), moss * 0.8);
  }
`;

/** Luce avvolgente: il terminatore si ammorbidisce (look dipinto). */
function wrapLights(): string {
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  // tollerante agli spazi: la build di three comprime le righe vuote dei chunk
  const target = /float dotNL = saturate\( dot\( geometryNormal, directLight\.direction \) \);\s*vec3 irradiance = dotNL \* directLight\.color;/;
  return chunk.replace(
    target,
    `float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	float mmWrapNL = saturate( ( dot( geometryNormal, directLight.direction ) + uWrap ) / ( 1.0 + uWrap ) );
	vec3 irradiance = mmWrapNL * mmWrapNL * ( 3.0 - 2.0 * mmWrapNL ) * directLight.color;`,
  );
}

const RIM_LIGHT = /* glsl */ `
  {
    vec3 mmV = normalize(vViewPosition);
    float mmFres = pow(1.0 - saturate(dot(normal, mmV)), 3.0);
    outgoingLight += uSkyAmb * diffuseColor.rgb * mmFres * uRim * 1.5;
  }
`;

const LEAF_LIGHT = /* glsl */ `
  {
    // traslucenza: le chiome si accendono controsole
    vec3 mmVW = normalize(vMmWorld - cameraPosition);
    float mmBack = pow(saturate(dot(mmVW, uSunDir)), 4.0);
    outgoingLight += uSunColor * diffuseColor.rgb * mmBack * uTranslucency * 0.9;
  }
`;

/**
 * Tetto morbido alla luminosità delle superfici del mondo (mantiene la tinta, niente clipping netto).
 * Il massimo tende a ~1.3: sotto la soglia del bloom di tutti i temi. Così il bloom resta alla magia
 * (sfere, scintille, cristallo, braci) e il sole riflesso su muri, tetti e chiome non diventa una "palla".
 */
export const LIT_SOFT_CAP = /* glsl */ `
  {
    float mmPeak = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
    const float mmK = 0.9;
    if (mmPeak > mmK) outgoingLight *= (mmK + (mmPeak - mmK) / (1.0 + (mmPeak - mmK) * 2.5)) / mmPeak;
  }
`;

const PIECE_LIGHT = /* glsl */ `
  outgoingLight += vec3(1.0, 0.42, 0.12) * mmEmber * 3.0;
  if (mmFrost > 0.01) {
    vec3 mmV = normalize(vViewPosition);
    float mmFres = pow(1.0 - saturate(dot(normal, mmV)), 2.0);
    outgoingLight += vec3(0.55, 0.85, 1.0) * mmFres * mmFrost * 0.9;
  }
`;

const CRYSTAL_LIGHT = /* glsl */ `
  {
    vec3 mmV = normalize(vViewPosition);
    float mmFres = pow(1.0 - saturate(dot(normal, mmV)), 2.0);
    float mmPulse = 0.75 + 0.25 * sin(uTime * 3.0) + 0.1 * sin(uTime * 7.3);
    outgoingLight += emissive * (mmFres * 1.4 + 0.35) * mmPulse;
  }
`;

/**
 * Applica la patch al materiale. Gli uniform condivisi sono collegati per riferimento,
 * quindi aggiornare `shared` aggiorna tutti i materiali senza ricompilare.
 */
export function stylize(material: THREE.MeshStandardMaterial, opts: StylizeOptions): void {
  const kind = opts.kind;
  const mottle = opts.mottle ?? (kind === 'terrain' || kind === 'leaves' || kind === 'rock' || kind === 'bark');
  material.onBeforeCompile = (shader: Shader) => {
    const u = shader.uniforms;
    u.uTime = shared.uTime;
    u.uWind = shared.uWind;
    u.uFoliageSway = shared.uFoliageSway;
    u.uWrap = shared.uWrap;
    u.uMottle = shared.uMottle;
    u.uRim = shared.uRim;
    u.uTranslucency = shared.uTranslucency;
    u.uSunDir = shared.uSunDir;
    u.uSunColor = shared.uSunColor;
    u.uSkyAmb = shared.uSkyAmb;
    if (opts.extraUniforms) Object.assign(u, opts.extraUniforms);

    let vs = shader.vertexShader;
    let fs = shader.fragmentShader;
    const needsNW = kind === 'piece' || kind === 'rock';
    vs = inject(vs, 'common', VERT_HEAD + (kind === 'piece' ? PIECE_VERT_HEAD : '') + (needsNW ? 'varying vec3 vMmNormalW;\n' : ''), 'after');
    if (kind === 'piece') {
      vs = inject(vs, 'beginnormal_vertex', PIECE_NORMAL, 'after');
      vs = inject(vs, 'begin_vertex', PIECE_BEGIN, 'after');
    }
    if (kind === 'leaves') vs = inject(vs, 'begin_vertex', SWAY_BEGIN('0.0045', '0.006', '2.5'), 'after');
    if (kind === 'bark') vs = inject(vs, 'begin_vertex', SWAY_BEGIN('0.0045', '0.0', '0.0'), 'after');
    if (kind === 'flower') {
      vs = inject(vs, 'common', 'attribute float aPetal;\nvarying float vMmPetal;\nvarying vec3 vMmVert;\n', 'after');
      vs = inject(vs, 'begin_vertex', SWAY_BEGIN('0.8', '0.02', '0.32') + '\n  vMmPetal = aPetal;\n  vMmVert = color;', 'after');
    }
    vs = inject(vs, 'project_vertex', WORLD_VARYING, 'after');
    if (kind === 'rock') {
      vs = inject(
        vs,
        'project_vertex',
        `
  #ifdef USE_INSTANCING
    vMmNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
  #else
    vMmNormalW = normalize(mat3(modelMatrix) * objectNormal);
  #endif`,
        'after',
      );
    }

    fs = inject(fs, 'common', FRAG_HEAD + (needsNW ? 'uniform vec3 uMoss;\nvarying vec3 vMmNormalW;\n' : '') + (kind === 'piece' ? PIECE_FRAG_HEAD : '') + (opts.extraFragHead ?? ''), 'after');
    fs = inject(fs, 'lights_physical_pars_fragment', wrapLights(), 'replace');
    let color = '';
    if (kind === 'flower') {
      fs = inject(fs, 'common', 'varying float vMmPetal;\nvarying vec3 vMmVert;\n', 'after');
      color += 'if (vMmPetal < 0.5) diffuseColor.rgb = diffuse * vMmVert;\n';
    }
    if (kind === 'piece') color += PIECE_COLOR;
    if (kind === 'rock') color += ROCK_COLOR;
    if (mottle) color += MOTTLE_COLOR;
    color += opts.extraColor ?? '';
    fs = inject(fs, 'color_fragment', color, 'after');
    if (kind === 'piece') fs = inject(fs, 'roughnessmap_fragment', 'roughnessFactor = mix(roughnessFactor, 0.18, mmFrost);', 'after');
    let light = kind === 'crystal' ? CRYSTAL_LIGHT : RIM_LIGHT;
    if (kind === 'leaves' || kind === 'flower') light += LEAF_LIGHT;
    // superfici illuminate: tetto morbido (le braci dei pezzi, aggiunte dopo, possono ancora brillare)
    if (kind !== 'crystal') light += LIT_SOFT_CAP;
    if (kind === 'piece') light += PIECE_LIGHT;
    fs = inject(fs, 'opaque_fragment', light, 'before');
    shader.vertexShader = vs;
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => `mm-stylize-${kind}-${mottle ? 1 : 0}-${opts.extraColor ? opts.extraColor.length : 0}`;
  material.needsUpdate = true;
}
