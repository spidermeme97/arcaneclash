// Servizio mondo: costruisce terreno, vegetazione e strutture da una ricetta (content/worlds) e il tema
// decide come appaiono. Stessa ricetta + tema diverso = gioco visivamente diverso.
import * as THREE from 'three';
import type { ThemeDefinition, WorldDefinition } from '../../sdk';
import { Rng } from '../../kernel/rng';
import { log } from '../../kernel/log';
import type { RenderAdapter } from '../../adapters/render/renderer';
import type { PhysicsAdapter } from '../../adapters/physics/rapier';
import type { MaterialLibrary } from '../../adapters/render/materials';
import type { PieceDesc, PieceManager } from '../destruction/pieces';
import type { StructureBuilder } from './builders/common';
import { placePieces } from './builders/common';
import { Terrain, type FlatZone } from './terrain';
import { Grass } from './grass';
import { Flowers, Trees, createBushes, createDecor, createRocks, instancePositions, recolorBushes } from './flora';
import { grassForces } from './grassForces';
import { ScorchField } from './scorch';

export interface Anchor {
  name: { it: string; en: string };
  position: THREE.Vector3;
  yaw: number;
}

export class WorldService {
  def: WorldDefinition | null = null;
  readonly group = new THREE.Group();
  readonly scorch = new ScorchField();
  private terrain: Terrain | null = null;
  private grass: Grass | null = null;
  private flowers: Flowers | null = null;
  private trees: Trees | null = null;
  private rocks: THREE.InstancedMesh | null = null;
  private bushes: THREE.InstancedMesh | null = null;
  private decor: THREE.Group | null = null;
  private trackedPlayer: THREE.Vector3 | null = null;
  private zones: FlatZone[] = [];
  private builders = new Map<string, StructureBuilder>();
  private theme: ThemeDefinition | null = null;
  private rng = new Rng(1);
  anchors: Anchor[] = [];
  grassQuality = 0.8;

  constructor(
    private render: RenderAdapter,
    private physics: PhysicsAdapter,
    private materials: MaterialLibrary,
    private pieces: PieceManager,
  ) {
    this.group.name = 'world';
    render.scene.add(this.group);
  }

  registerBuilder(b: StructureBuilder): void {
    this.builders.set(b.id, b);
  }

  hasBuilder(id: string): boolean {
    return this.builders.has(id);
  }

  /** Ricostruisce il mondo da zero. Azzera anche il mondo fisico: chi ha corpi deve ricrearli. */
  build(def: WorldDefinition): void {
    const t0 = performance.now();
    this.dispose();
    this.physics.reset();
    this.pieces.clear(false);
    this.def = def;
    this.rng = new Rng(`${def.seed}:runtime`);

    this.zones = def.structures.map((s) => ({
      x: s.at[0],
      z: s.at[1],
      radius: this.builders.get(s.builder)?.footprint(s.params) ?? 6,
    }));
    const anchorPts = def.anchors.map((a) => a.at as [number, number]);
    const paths: Array<Array<[number, number]>> = [anchorPts];

    this.terrain = new Terrain(def, this.zones, paths, this.materials.get('terrain'), this.scorch, def.grass.radius);
    this.group.add(this.terrain.mesh);
    const { vertices, indices } = this.terrain.colliderData();
    this.physics.createBody({ type: 'fixed', shape: { kind: 'trimesh', vertices, indices }, position: { x: 0, y: 0, z: 0 }, userData: { kind: 'terrain' } });

    const h = (x: number, z: number) => this.terrain!.heightAt(x, z);
    const inZone = (x: number, z: number, k = 1) => this.zones.some((zn) => Math.hypot(x - zn.x, z - zn.z) < zn.radius * k);
    const nearAnchor = (x: number, z: number) => def.anchors.some((a) => Math.hypot(x - a.at[0], z - a.at[1]) < 4);

    grassForces.clear();
    this.grass = new Grass(def.seed, def.grass.radius, def.grass.density, this.grassQuality, h, (x, z) => inZone(x, z, 0.55), this.scorch, grassForces, this.grassShadows());
    this.flowers = new Flowers(def.seed, def.flowers.count, 400, def.grass.radius * 0.9, h, (x, z) => inZone(x, z, 0.8), this.materials);
    this.trees = new Trees(def.seed, def.trees.count, 30, def.trees.minRadius, def.trees.maxRadius, h, (x, z) => inZone(x, z, 1.1) || nearAnchor(x, z), this.materials, this.physics);
    this.rocks = createRocks(def.seed, def.rocks.count, def.size * 0.42, h, (x, z) => inZone(x, z, 1) || nearAnchor(x, z), this.materials, this.physics);
    const treeSpots = this.trees.positions();
    const rockSpots = instancePositions(this.rocks, 1);
    this.bushes = createBushes(def.seed, [...treeSpots, ...rockSpots.filter((r) => r.r > 0.6)], 2, h, (x, z) => inZone(x, z, 1.05) || nearAnchor(x, z), this.materials, this.theme?.palette.leaves ?? ['#4f8a34']);
    // ombre di contatto morbide sul terreno
    for (const t of treeSpots) this.terrain.addOcclusion(t.x, t.z, t.r * 1.5, 0.35);
    for (const r of rockSpots) this.terrain.addOcclusion(r.x, r.z, r.r * 1.6, 0.3);
    this.decor = createDecor(def.seed, Math.round(def.trees.count * 9), def.grass.radius * 1.25, [...treeSpots, ...rockSpots], h, (x, z) => inZone(x, z, 1.0) || nearAnchor(x, z));
    this.group.add(this.grass.mesh, this.flowers.mesh, this.trees.trunks, this.trees.canopy, this.rocks, this.bushes, this.decor);

    // strutture
    const all: PieceDesc[] = [];
    for (const s of def.structures) {
      const b = this.builders.get(s.builder);
      if (!b) {
        log.error('world', `builder "${s.builder}" sconosciuto: struttura saltata`);
        continue;
      }
      const local = b.build(s.params, new Rng(`${def.seed}:${s.builder}:${s.at.join(',')}`));
      all.push(...placePieces(local, s.at[0], h(s.at[0], s.at[1]) + 0.005, s.at[1], (s.rotation * Math.PI) / 180));
    }
    if (all.length > def.pieceBudget) {
      log.warn('world', `pezzi ${all.length} oltre il budget ${def.pieceBudget}: tronco`);
      all.length = def.pieceBudget;
    }
    this.pieces.add(all);

    this.anchors = def.anchors.map((a) => {
      const [x, z] = a.at;
      const [lx, lz] = a.lookAt;
      return { name: a.name, position: new THREE.Vector3(x, h(x, z), z), yaw: Math.atan2(-(lx - x), -(lz - z)) };
    });

    if (this.theme) this.applyTheme(this.theme);
    log.info('world', `"${def.id}" costruito in ${Math.round(performance.now() - t0)} ms: ${all.length} pezzi, ${this.grass.count} fili d'erba`);
  }

  /** Impronte delle strutture (cerchi): le creature le aggirano. */
  get obstacles(): readonly FlatZone[] {
    return this.zones;
  }

  heightAt(x: number, z: number): number {
    return this.terrain?.heightAt(x, z) ?? 0;
  }

  applyTheme(t: ThemeDefinition): void {
    this.theme = t;
    this.terrain?.applyTheme(t);
    this.grass?.applyTheme(t);
    this.flowers?.applyTheme(t);
    this.trees?.applyTheme(t);
    if (this.bushes && this.def) recolorBushes(this.bushes, this.def.seed, t.palette.leaves);
    this.scorch.uniforms.uScorchColor.value.set(t.palette.scorch);
  }

  /** Erba con ombre solo da qualità media in su (costo per frammento). */
  private grassShadows(): boolean {
    return this.render.qualityPreset.grassShadows;
  }

  /**
   * Posizione del giocatore per piegare l'erba al suo passaggio. Se nessuno la fornisce si usa la camera
   * (corretto in prima persona).
   */
  trackPlayer(p: THREE.Vector3 | null): void {
    this.trackedPlayer = p;
  }

  /** Riporta le strutture com'erano e cancella le bruciature. */
  resetScene(): void {
    this.pieces.restoreAll();
    this.scorch.clear();
    grassForces.clear();
    if (this.def) this.flowers?.regrow(0, 0, this.def.size, 0, this.rng);
  }

  burnGround(x: number, z: number, r: number, amount: number): void {
    this.scorch.add(x, z, r, amount);
    grassForces.impulse(x, z, r * 1.6, 1.4, 1.4);
    this.flowers?.scorch(x, z, r * 0.8);
  }

  regrow(x: number, z: number, r: number, flowers: number, tree: boolean): void {
    this.scorch.heal(x, z, r, 1);
    this.flowers?.regrow(x, z, r, flowers, this.rng);
    if (tree) this.trees?.grow(x + (this.rng.next() - 0.5) * r * 0.5, z + (this.rng.next() - 0.5) * r * 0.5, this.rng);
  }

  update(dt: number): void {
    const cam = this.render.camera.position;
    const p = this.trackedPlayer ?? cam;
    // in volo o in terza persona lontana la camera non tocca l'erba
    const ground = this.heightAt(p.x, p.z);
    const near = this.trackedPlayer ? 1 : Math.max(0, 1 - Math.max(0, cam.y - ground - 1.9) / 1.5);
    grassForces.setPlayer(p.x, p.z, near);
    grassForces.update(dt);
    if (this.grass) {
      this.grass.setReceiveShadow(this.grassShadows());
      this.grass.update(dt, cam);
    }
    this.flowers?.update(dt);
    this.trees?.update(dt);
  }

  dispose(): void {
    this.terrain?.dispose();
    this.grass?.dispose();
    this.flowers?.dispose();
    this.trees?.dispose();
    if (this.rocks) {
      this.rocks.geometry.dispose();
      this.rocks.dispose();
    }
    if (this.bushes) {
      this.bushes.geometry.dispose();
      this.bushes.dispose();
    }
    // il sottobosco condivide geometrie e materiali con la libreria dei modelli: si liberano solo le istanze
    this.decor?.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    this.decor = null;
    this.group.clear();
    this.scorch.clear();
    this.terrain = this.grass = this.flowers = this.trees = this.rocks = this.bushes = null;
    this.def = null;
  }
}
