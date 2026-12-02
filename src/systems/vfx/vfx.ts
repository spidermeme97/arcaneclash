// Effetti visivi: particelle istanziate con forme procedurali e rampe di colore (una draw call),
// sfere luminose, bolle, nuclei oscuri, onde d'urto, fulmini a nastro, schegge di ghiaccio, luci
// temporanee e particelle d'atmosfera. Tutto da pool preallocati: zero allocazioni a regime.
// API pubblica invariata rispetto alla versione precedente (burst, orb, bubble, darkCore, shockwave,
// bolt, flashLight, moveVortex, color, update, clear).
import * as THREE from 'three';
import type { ThemeDefinition } from '../../sdk';
import { resolveLook } from '../../adapters/render/look';
import { grassForces } from '../worldgen/grassForces';
import { PRESETS, type ParticlePreset } from './presets';
import { ParticlePool, type SpawnStyle } from './particles';
import { BoltPool, GlowPool, IceShards, LightPool, Motes, ShockwavePool, type OrbHandle } from './effects';
import { TrailPool, type TrailHandle } from './trails';
import { GroundMarks, type MarkHandle } from './decals';

export type { OrbHandle } from './effects';
export type { TrailHandle } from './trails';
export type { MarkHandle } from './decals';

/** Numero fisso di luci puntiformi: cambiarlo a runtime ricompilerebbe tutti gli shader. */
export const VFX_LIGHTS = 3;

export class VfxSystem {
  readonly group = new THREE.Group();
  private particles: ParticlePool;
  private lights: LightPool;
  private glows: GlowPool;
  private shocks: ShockwavePool;
  private bolts: BoltPool;
  private shards: IceShards;
  private motes: Motes;
  private trails: TrailPool;
  /** telegrafi a terra (cariche dei nemici, punto di mira): informazione, mai tolti dalle impostazioni */
  readonly marks = new GroundMarks(16);
  private themeColors = new Map<string, THREE.Color>();
  private colorCache = new Map<string, THREE.Color>();
  /** indice di rampa per preset (ricalcolato al cambio tema) */
  private presetRamp = new Map<string, number>();
  private presetColors = new Map<string, { colors: Float32Array; count: number }>();
  private styleScratch: SpawnStyle = { ramp: -1, colors: new Float32Array(3 * 8), colorCount: 0, tint: false };
  private time = 0;
  private spellLight = 1;
  private _reduceFlashes = false;
  particleScale = 1;

  constructor(private camera: THREE.PerspectiveCamera, capacity = 3000) {
    this.particles = new ParticlePool(capacity);
    this.lights = new LightPool(this.group, VFX_LIGHTS);
    this.glows = new GlowPool(this.group, this.lights, { orb: 16, bubble: 4, dark: 2 });
    this.shocks = new ShockwavePool(this.group, 8);
    this.bolts = new BoltPool(this.group, 4);
    this.shards = new IceShards(this.group, 64);
    this.motes = new Motes(this.group, 140);
    this.trails = new TrailPool(camera, 24, 24);
    this.group.add(this.particles.mesh, this.trails.mesh, this.marks.group);
    this.group.name = 'vfx';
    this.rebuildRamps();
  }

  get reduceFlashes(): boolean {
    return this._reduceFlashes;
  }

  set reduceFlashes(v: boolean) {
    this._reduceFlashes = v;
    this.lights.reduce = v;
  }

  applyTheme(t: ThemeDefinition): void {
    const set = (k: string, h: string) => {
      const c = this.themeColors.get(k);
      if (c) c.set(h);
      else this.themeColors.set(k, new THREE.Color(h));
    };
    t.vfx.fire.forEach((h, i) => set(`theme:fire${i}`, h));
    set('theme:frost', t.vfx.frost);
    set('theme:arcane', t.vfx.arcane);
    set('theme:lightning', t.vfx.lightning);
    set('theme:nature', t.vfx.nature);
    t.palette.leaves.forEach((h, i) => set(`theme:leaves${i}`, h));
    const look = resolveLook(t);
    this.spellLight = look.spellLight;
    this.lights.scale = look.spellLight;
    this.motes.setKind(look.motes, look.moteColor);
    this.shards.setColor(t.palette.ice);
    this.rebuildRamps();
  }

  /** Colore per chiave ('theme:…' o '#rrggbb'). Le chiavi esadecimali sono memorizzate: niente allocazioni ripetute. */
  color(key: string): THREE.Color {
    const th = this.themeColors.get(key);
    if (th) return th;
    let c = this.colorCache.get(key);
    if (!c) {
      c = new THREE.Color(key.startsWith('#') ? key : '#ffffff');
      if (this.colorCache.size > 256) this.colorCache.clear();
      this.colorCache.set(key, c);
    }
    return c;
  }

  private rebuildRamps(): void {
    let idx = 0;
    for (const [id, p] of Object.entries(PRESETS)) {
      if (p.ramp && p.ramp.length > 0) {
        this.particles.setRamp(idx, p.ramp.map((k) => this.color(k)));
        this.presetRamp.set(id, idx++);
      }
      let entry = this.presetColors.get(id);
      if (!entry) {
        entry = { colors: new Float32Array(3 * 8), count: 0 };
        this.presetColors.set(id, entry);
      }
      entry.count = Math.min(8, p.colors.length);
      for (let k = 0; k < entry.count; k++) {
        const c = this.color(p.colors[k]!);
        entry.colors[k * 3] = c.r;
        entry.colors[k * 3 + 1] = c.g;
        entry.colors[k * 3 + 2] = c.b;
      }
    }
  }

  burst(presetId: string, at: THREE.Vector3, opts: { dir?: THREE.Vector3; count?: number; speed?: number; color?: string } = {}): void {
    const p: ParticlePreset | undefined = PRESETS[presetId];
    if (!p) return;
    const st = this.styleScratch;
    if (opts.color) {
      // colore dell'incantesimo: dal bianco al colore lungo la vita
      const c = this.color(opts.color);
      st.colors[0] = c.r;
      st.colors[1] = c.g;
      st.colors[2] = c.b;
      st.colorCount = 1;
      st.ramp = -1;
      st.tint = true;
    } else {
      const entry = this.presetColors.get(presetId)!;
      st.colors.set(entry.colors);
      st.colorCount = entry.count;
      st.ramp = this.presetRamp.get(presetId) ?? -1;
      st.tint = false;
    }
    this.particles.spawn(p, at, opts.dir ?? null, st, (opts.count ?? 1) * this.particleScale, opts.speed ?? 1);
    if (p.iceShards) this.shards.spawn(at, Math.round(p.iceShards * Math.min(2, opts.count ?? 1)), 1.6 + (opts.count ?? 1));
    if (p.grassPush) {
      const [r, s, d] = p.grassPush;
      if (opts.dir && p.spread === 'cone') grassForces.impulse(at.x + opts.dir.x * 4, at.z + opts.dir.z * 4, r, s, d);
      else grassForces.impulse(at.x, at.z, r, s, d);
    }
  }

  moveVortex(from: THREE.Vector3, to: THREE.Vector3, radius: number): void {
    this.particles.moveOrbitCenters(from, to, radius);
    grassForces.impulse(to.x, to.z, radius, 1.3, 0.4);
  }

  flashLight(at: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, distance: number, dur: number): void {
    this.lights.flash(at, color, intensity, distance * Math.sqrt(this.spellLight), dur);
  }

  /** Sfera luminosa (proiettili, carica). Prende una luce puntiforme se ce n'è una libera. */
  orb(color: THREE.ColorRepresentation, radius: number, glow = 2.2): OrbHandle {
    const s = this.glows.get('orb');
    s.activate(color, radius, glow, 1);
    s.setPosition(this.camera.position);
    this.lights.attach(s, s.object, color, 6, 9);
    this.lights.setFollowIntensity(s.lightIndex, 1);
    return s;
  }

  /** Scia a nastro (proiettili): push() a ogni passo, release() all'impatto. */
  trail(color: THREE.ColorRepresentation, width: number): TrailHandle {
    return this.trails.trail(color, width);
  }

  /** Bolla trasparente (scudo, gelo). */
  bubble(color: THREE.ColorRepresentation, radius: number, opacity = 0.18): OrbHandle {
    const s = this.glows.get('bubble');
    s.activate(color, radius, 1, opacity * 4);
    return s;
  }

  /** Nucleo scuro con disco luminoso (singolarità). */
  darkCore(color: THREE.ColorRepresentation, radius: number): OrbHandle {
    const s = this.glows.get('dark');
    s.activate(color, radius, 1, 1);
    return s;
  }

  /** Onda d'urto orizzontale che si espande (piega anche l'erba). */
  shockwave(at: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, dur = 0.5): void {
    this.shocks.spawn(at, radius, color, dur);
    grassForces.impulse(at.x, at.z, radius * 1.3, 2.2, dur * 2.6);
  }

  /** Fulmine frastagliato a nastro (rivolto alla camera) con ramificazioni. */
  bolt(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, branches = 2): void {
    this.bolts.spawn(from, to, color, branches);
  }

  /**
   * `_viewportHeight` non serve più (quad in unità mondo, indipendenti dalla risoluzione): resta per
   * compatibilità con il chiamante.
   */
  update(dt: number, _viewportHeight?: number): void {
    this.time += dt;
    this.particles.update(dt);
    this.trails.update(dt);
    this.marks.update(dt);
    this.lights.update(dt, this.time);
    this.shocks.update(dt);
    this.bolts.update(dt);
    this.shards.update(dt);
  }

  get particleCount(): number {
    return this.particles.alive;
  }

  clear(): void {
    this.particles.clear();
    this.trails.clear();
    this.marks.clear();
    this.glows.clear();
    this.shocks.clear();
    this.bolts.clear();
    this.shards.clear();
    this.lights.clear();
  }
}

