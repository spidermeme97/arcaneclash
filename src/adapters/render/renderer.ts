// Adattatore di rendering (three.js). Tutto ciò che sa di WebGL/three vive sotto adapters/render.
// Per passare a WebGPURenderer basta riscrivere questo file mantenendo la stessa API pubblica.
//
// Catena: RenderPass (HDR half-float) → [GTAO, solo "alta"] → UnrealBloom → FinalPass (tone mapping +
// FXAA + grading + grana) → [SMAA, "media" e "alta": sostituisce l'FXAA del passo finale].
// Risoluzione dinamica solo sui target interni del composer: la tela resta a piena risoluzione e il
// passo finale fa l'upscale, quindi cambiare scala non rialloca il framebuffer della pagina.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import type { ThemeDefinition } from '../../sdk';
import type { QualityPreset } from '../../game/settings';
import { Sky } from './sky';
import { FinalShader } from './grade';
import { resolveLook, type ResolvedLook } from './look';
import { shared } from './shared';
import { DynamicResolution } from './dynres';
import { snapShadowCenter } from './shadowSnap';
import { log } from '../../kernel/log';

export function sunDirection(elevationDeg: number, azimuthDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(elevationDeg);
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  return out.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
}

type FinalUniforms = typeof FinalShader.uniforms;

const SHADOW_EXTENT = 42;
const tmpSnap = new THREE.Vector3();
const tmpWave = new THREE.Vector3();

/** Onda d'urto a schermo (preallocata). */
interface ScreenWave {
  world: THREE.Vector3;
  radius: number;
  strength: number;
  t: number;
  dur: number;
}

export class RenderAdapter {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sky = new Sky();
  readonly hemi = new THREE.HemisphereLight();
  readonly sun = new THREE.DirectionalLight();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private final: ShaderPass;
  private smaa: SMAAPass;
  private gtao: GTAOPass | null = null;
  private finalU: FinalUniforms;
  private quality: QualityPreset;
  private dynres = new DynamicResolution();
  private baseFov = 75;
  private flashValue = 0;
  private hurtValue = 0;
  private impactFrames = 0;
  private zoneValue = 0;
  private zoneTarget = 0;
  private waves: ScreenWave[] = Array.from({ length: 4 }, () => ({ world: new THREE.Vector3(), radius: 0, strength: 0, t: 0, dur: 0 }));
  /** distorsione delle onde d'urto (spenta sul preset basso) */
  private distortionEnabled = true;
  private bloomEnabled = true;
  private themeBloom = 0.5;
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private envDirty = false;
  private needsWarmup = true;
  private look: ResolvedLook | null = null;
  private cssW = 1;
  private cssH = 1;
  private lastStats = { calls: 0, triangles: 0 };
  contextLost = false;

  constructor(private container: HTMLElement, quality: QualityPreset) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.classList.add('game-canvas');

    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 1500);
    this.scene.add(this.camera);
    this.scene.add(this.sky.mesh, this.hemi, this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog(0xffffff, 50, 300);

    // cielo per l'environment map: stessa geometria e stesso materiale (uniform condivisi)
    const envSky = new THREE.Mesh(this.sky.mesh.geometry, this.sky.material);
    envSky.scale.setScalar(50);
    envSky.frustumCulled = false;
    this.envScene.add(envSky);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 2.5;
    const sc = this.sun.shadow.camera;
    sc.left = -SHADOW_EXTENT; sc.right = SHADOW_EXTENT; sc.top = SHADOW_EXTENT; sc.bottom = -SHADOW_EXTENT; sc.near = 1; sc.far = 260;

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 0.85);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader);
    this.finalU = this.final.uniforms as FinalUniforms;
    this.composer.addPass(this.final);
    // SMAA dopo il passo finale (lavora sui colori già in sRGB, come vuole)
    this.smaa = new SMAAPass();
    this.smaa.enabled = false;
    this.composer.addPass(this.smaa);

    this.setQuality(quality);
    window.addEventListener('resize', this.resize);
    // rotazione del telefono e barre del browser che compaiono/spariscono
    window.visualViewport?.addEventListener('resize', this.resize);
    window.addEventListener('orientationchange', this.resize);
    this.resize();

    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      log.warn('render', 'contesto WebGL perso: attendo il ripristino');
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.envDirty = true;
      this.needsWarmup = true;
      log.info('render', 'contesto WebGL ripristinato');
    });
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Preset di qualità corrente (letto da mondo e VFX per le proprie scelte). */
  get qualityPreset(): QualityPreset {
    return this.quality;
  }

  /** Parametri di resa del tema corrente (null prima del primo tema). */
  get currentLook(): ResolvedLook | null {
    return this.look;
  }

  applyTheme(t: ThemeDefinition): void {
    const look = resolveLook(t);
    this.look = look;
    const u = this.sky.uniforms;
    u.uTop.value.set(t.sky.top);
    u.uHorizon.value.set(t.sky.horizon);
    u.uBottom.value.set(t.sky.bottom);
    u.uFogColor.value.set(t.fog.color);
    u.uSunColor.value.set(t.sky.sunColor);
    u.uSunSize.value = t.sky.sunSize;
    u.uCloudColor.value.set(t.sky.cloudColor);
    u.uCloudCover.value = t.sky.cloudCover;
    u.uStars.value = t.sky.stars;
    u.uMoon.value = look.moon ? 1 : 0;
    u.uHaze.value = look.haze;
    sunDirection(t.sun.elevation, t.sun.azimuth, u.uSunDir.value);

    this.sun.color.set(t.sun.color);
    this.sun.intensity = t.sun.intensity;
    this.sun.shadow.radius = look.shadowSoftness;
    this.sun.shadow.intensity = look.shadowIntensity;
    // con l'environment map il cielo dà già luce ambiente: l'emisfero fa solo da riempimento
    this.hemi.color.set(t.ambient.sky);
    this.hemi.groundColor.set(t.ambient.ground);
    this.hemi.intensity = t.ambient.intensity * 0.55;
    this.scene.environmentIntensity = look.env;

    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(t.fog.color);
    fog.near = t.fog.near;
    fog.far = t.fog.far;

    // uniform condivisi dagli shader stilizzati
    shared.uSunDir.value.copy(u.uSunDir.value);
    shared.uSunColor.value.set(t.sun.color).multiplyScalar(t.sun.intensity * 0.35);
    shared.uSkyAmb.value.set(t.ambient.sky).multiplyScalar(t.ambient.intensity * 0.5);
    shared.uGroundAmb.value.set(t.ambient.ground).multiplyScalar(t.ambient.intensity * 0.5);
    shared.uWrap.value = look.wrap;
    shared.uMottle.value = look.mottle;
    shared.uRim.value = look.rim;
    shared.uTranslucency.value = look.translucency;
    shared.uFoliageSway.value = look.foliageSway;
    shared.uGrassWind.value = look.grassWind;

    this.renderer.toneMappingExposure = t.post.exposure;
    this.themeBloom = t.post.bloomStrength;
    this.bloom.strength = this.bloomEnabled ? t.post.bloomStrength : 0;
    this.bloom.radius = t.post.bloomRadius;
    this.bloom.threshold = t.post.bloomThreshold;
    const g = this.finalU;
    g.uSaturation.value = t.post.saturation;
    g.uContrast.value = t.post.contrast;
    g.uWarmth.value = t.post.warmth;
    g.uVignette.value = t.post.vignette;
    g.uGrain.value = t.post.grain;
    g.uShadowTint.value.set(look.shadowTint);
    g.uHighlightTint.value.set(look.highlightTint);
    // i tinte sono "colori di viraggio" in sRGB: li riportiamo nello spazio in cui lavora il grading
    g.uShadowTint.value.convertLinearToSRGB();
    g.uHighlightTint.value.convertLinearToSRGB();
    g.uPaper.value = look.paper;
    g.uEdgeDarken.value = look.edgeDarken;
    g.uPosterize.value = look.posterize;
    g.uWobble.value = look.wobble;

    this.envDirty = true;
    this.needsWarmup = true;
  }

  setQuality(q: QualityPreset): void {
    this.quality = q;
    const size = q.shadows;
    // normalBias ≈ 0.8 texel: niente acne né "peter-panning" a ogni risoluzione della shadow map
    this.sun.shadow.normalBias = ((2 * SHADOW_EXTENT) / size) * 0.8;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.bloomEnabled = q.bloom;
    this.distortionEnabled = q.distortion;
    // antialiasing: SMAA (bordi più puliti) oppure l'FXAA integrato nel passo finale
    this.smaa.enabled = q.smaa;
    this.finalU.uAA.value = q.smaa ? 0 : 1;
    // occlusione ambientale: solo dove c'è margine (preset alto); si crea alla prima richiesta
    if (q.ao && !this.gtao) {
      this.gtao = new GTAOPass(this.scene, this.camera, 512, 512);
      this.gtao.blendIntensity = 0.75;
      this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1, samples: 12 });
      this.composer.insertPass(this.gtao, 1);
    }
    if (this.gtao) this.gtao.enabled = q.ao;
    this.bloom.enabled = q.bloom;
    this.bloom.strength = q.bloom ? this.themeBloom : 0;
    this.dynres.reset();
    this.applyPixelRatio();
  }

  setFov(fov: number): void {
    this.baseFov = fov;
    this.camera.fov = portraitFov(fov, this.camera.aspect);
    this.camera.updateProjectionMatrix();
  }

  /** Precompila tutti i programmi della scena (anche oggetti nascosti nei pool): niente scatti al primo lancio. */
  warmup(): void {
    if (this.contextLost) return;
    const t0 = performance.now();
    this.renderer.compile(this.scene, this.camera);
    log.info('render', `shader precompilati in ${Math.round(performance.now() - t0)} ms (${this.renderer.info.programs?.length ?? 0} programmi)`);
  }

  private basePixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio);
  }

  private applyPixelRatio(): void {
    this.renderer.setPixelRatio(this.basePixelRatio());
    this.resize();
  }

  readonly resize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.cssW = w;
    this.cssH = h;
    this.camera.aspect = w / h;
    // telefono in verticale: si allarga il campo visivo verticale per non vedere il mondo "dal buco della serratura"
    this.camera.fov = portraitFov(this.baseFov, this.camera.aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.resizeComposer();
  };

  /** Solo i target interni: la tela non viene riallocata quando cambia la scala dinamica. */
  private resizeComposer(): void {
    const pr = this.basePixelRatio() * this.dynres.scale;
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.cssW, this.cssH);
    const iw = Math.max(1, Math.floor(this.cssW * pr));
    const ih = Math.max(1, Math.floor(this.cssH * pr));
    this.finalU.uTexel.value.set(1 / iw, 1 / ih);
  }

  /** Ombre centrate sul giocatore, agganciate alla griglia dei texel della shadow map (niente tremolio). */
  followShadow(center: THREE.Vector3): void {
    const dir = this.sky.uniforms.uSunDir.value;
    const texel = (2 * SHADOW_EXTENT) / this.sun.shadow.mapSize.x;
    snapShadowCenter(center, dir, texel, tmpSnap);
    this.sun.position.copy(tmpSnap).addScaledVector(dir, 120);
    this.sun.target.position.copy(tmpSnap);
  }

  flash(amount: number, color?: THREE.ColorRepresentation): void {
    this.flashValue = Math.min(0.6, Math.max(this.flashValue, amount));
    if (color !== undefined) this.finalU.uFlashColor.value.set(color);
  }

  /** Impact frame: `frames` fotogrammi a due toni (il chiamante rispetta "riduci i lampi"). */
  impact(frames: number, color?: THREE.ColorRepresentation): void {
    this.impactFrames = Math.max(this.impactFrames, Math.min(4, Math.round(frames)));
    if (color !== undefined) this.finalU.uImpactColor.value.set(color);
  }

  /** Onda d'urto che deforma lo schermo attorno a un punto del mondo (raggio in metri). */
  distort(at: THREE.Vector3, radius: number, strength = 1, dur = 0.45): void {
    if (!this.distortionEnabled) return;
    // rimpiazza l'onda più vecchia (o una libera)
    let w = this.waves[0]!;
    for (const x of this.waves) if (x.t >= x.dur || x.t / Math.max(x.dur, 1e-3) > w.t / Math.max(w.dur, 1e-3)) w = x;
    w.world.copy(at);
    w.radius = radius;
    w.strength = Math.min(1.5, strength);
    w.t = 0;
    w.dur = dur;
  }

  /** Viraggio verso il colore del Santuario (0 = niente, 1 = pieno), con transizione morbida. */
  setZone(amount: number, color?: THREE.ColorRepresentation): void {
    this.zoneTarget = Math.max(0, Math.min(1, amount));
    if (color !== undefined) this.finalU.uZoneTint.value.set(color);
  }

  private updateWaves(dt: number): void {
    const u = this.finalU.uWaves.value;
    this.finalU.uAspect.value = this.camera.aspect;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i]!;
      const out = u[i]!;
      if (w.t >= w.dur) {
        out.w = 0;
        continue;
      }
      w.t += dt;
      const k = Math.min(1, w.t / w.dur);
      tmpWave.copy(w.world).project(this.camera);
      const dist = this.camera.position.distanceTo(w.world);
      if (tmpWave.z > 1 || dist < 0.5) {
        out.w = 0;
        continue;
      }
      // raggio in metri → frazione dell'altezza dello schermo (le uv verticali vanno da 0 a 1)
      const rUv = (w.radius * (0.25 + 0.75 * k)) / (dist * tanHalf) * 0.5;
      out.set(tmpWave.x * 0.5 + 0.5, tmpWave.y * 0.5 + 0.5, rUv, w.strength * (1 - k) * (1 - k));
    }
  }

  hurt(amount: number): void {
    this.hurtValue = Math.min(1, this.hurtValue + amount);
  }

  setDesaturate(v: number): void {
    this.finalU.uDesaturate.value = v;
  }

  private regenerateEnv(): void {
    this.envDirty = false;
    const prev = this.envTarget;
    this.envTarget = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    this.scene.environment = this.envTarget.texture;
    prev?.dispose();
  }

  render(realDt: number): void {
    if (this.contextLost) return;
    this.renderer.info.reset();
    if (this.envDirty) this.regenerateEnv();
    if (this.needsWarmup) {
      this.needsWarmup = false;
      this.warmup();
    }
    const g = this.finalU;
    g.uTime.value += realDt;
    shared.uTime.value += realDt;
    g.uExposure.value = this.renderer.toneMappingExposure;
    this.flashValue = Math.max(0, this.flashValue - realDt * 6);
    this.hurtValue = Math.max(0, this.hurtValue - realDt * 1.5);
    g.uFlash.value = this.flashValue * 0.35;
    g.uHurt.value = this.hurtValue;
    // impact frame a fotogrammi, non a tempo: anche a 30 fps dura "due disegni"
    g.uImpact.value = this.impactFrames > 0 ? 1 : 0;
    if (this.impactFrames > 0) this.impactFrames--;
    this.zoneValue += (this.zoneTarget - this.zoneValue) * Math.min(1, realDt * 5);
    g.uZone.value = this.zoneValue < 0.002 ? 0 : this.zoneValue;
    this.updateWaves(realDt);
    this.sky.update(realDt, this.camera.position);
    this.composer.render(realDt);
    const info = this.renderer.info.render;
    this.lastStats.calls = info.calls;
    this.lastStats.triangles = info.triangles;
    if (this.dynres.update(realDt)) this.resizeComposer();
  }

  get stats(): { calls: number; triangles: number; resScale: number; frameMs: number } {
    return { calls: this.lastStats.calls, triangles: this.lastStats.triangles, resScale: this.dynres.scale, frameMs: this.dynres.frameMs };
  }

  dispose(): void {
    window.removeEventListener('resize', this.resize);
    window.visualViewport?.removeEventListener('resize', this.resize);
    window.removeEventListener('orientationchange', this.resize);
    this.envTarget?.dispose();
    this.pmrem.dispose();
    this.composer.dispose();
    this.sky.dispose();
    this.renderer.dispose();
  }
}

/**
 * FOV verticale effettivo: oltre il formato 4:3 resta quello scelto; più stretto (telefono in verticale)
 * si allarga per tenere visibile almeno il campo orizzontale di uno schermo 4:3, fino a 100°.
 */
export function portraitFov(fov: number, aspect: number): number {
  const ref = 4 / 3;
  if (!(aspect > 0) || aspect >= ref) return fov;
  const half = (fov * Math.PI) / 360;
  const widened = (Math.atan((Math.tan(half) * ref) / aspect) * 360) / Math.PI;
  return Math.min(100, Math.max(fov, widened));
}
