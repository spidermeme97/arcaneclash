// Avatar animato da file (GLB con scheletro e clip): sostituisce il mago procedurale per il rivale del
// duello e per i nemici, con la stessa interfaccia AvatarModel. Il modello è un personaggio CC0 di
// Quaternius (vedi CREDITS.md); se il file non c'è o non carica, resta il mago procedurale.
//
// Animazione: idle / camminata / corsa mescolate sulla velocità, posa di mira mentre carica, reazione
// quando viene colpito. Il bastone è il nostro (createStaff), tenuto in mano ma sempre dritto: non
// dipende dagli assi delle ossa del file. Nessuna allocazione per frame.
import { fetchBinary } from '../../../kernel/fetchBinary';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { MaterialLibrary } from '../../../adapters/render/materials';
import { createStaff } from '../../../systems/player/models';
import { log } from '../../../kernel/log';
import type { AvatarModel } from './remoteAvatar';

/** Altezza del personaggio in metri (il file viene riscalato a questa). */
const HEIGHT = 1.85;

/** Nomi delle clip nel file (prefisso dell'armatura tolto). */
export const CLIPS = {
  idle: 'Idle',
  walk: 'Walk',
  run: 'Run',
  aim: 'Idle_Gun_Pointing',
  hit: 'HitRecieve',
} as const;

/** Materiali del file tinti con il colore della tunica e dei fregi. */
const ROBE_MATS = new Set(['Brown2', 'Brown', 'DarkBrown']);
const TRIM_MATS = new Set(['Gold', 'LightBrown']);
/** nodi del file da nascondere (l'arma originale del personaggio) */
const HIDDEN_NODES = new Set(['Sword']);
const HAND_BONE = 'Wrist.R';

/** Pesi di locomozione per una velocità (m/s): idle, camminata, corsa, sommano a 1. */
export function locomotionWeights(speed: number, out: { idle: number; walk: number; run: number }): { idle: number; walk: number; run: number } {
  const w = Math.max(0, Math.min(1, speed / 2.2));
  const r = Math.max(0, Math.min(1, (speed - 3) / 3));
  out.idle = 1 - w;
  out.walk = w * (1 - r);
  out.run = w * r;
  return out;
}

class AvatarLibrary {
  private source: THREE.Object3D | null = null;
  private clips = new Map<string, THREE.AnimationClip>();
  private scale = 1;

  get ready(): boolean {
    return this.source !== null && this.clips.has(CLIPS.idle);
  }

  async load(url: string): Promise<void> {
    try {
      await this.parse(await fetchBinary(url));
    } catch (err) {
      log.warn('avatar', 'modello animato non disponibile: uso il mago procedurale', err);
      this.source = null;
    }
  }

  /** Legge un GLB già in memoria (usato anche dai test). */
  async parse(buffer: ArrayBuffer): Promise<void> {
    {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.parseAsync(buffer, '');
      for (const c of gltf.animations) this.clips.set(c.name.replace(/^.*\|/, ''), c);
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const h = box.max.y - box.min.y;
      this.scale = h > 0.01 ? HEIGHT / h : 1;
      gltf.scene.traverse((o) => {
        if (HIDDEN_NODES.has(o.name)) o.visible = false;
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.frustumCulled = false; // le ossa spostano la mesh fuori dal suo box statico
        }
      });
      this.source = gltf.scene;
      log.info('avatar', `modello animato caricato (${this.clips.size} clip)`);
    }
  }

  create(materials: MaterialLibrary): AvatarModel {
    if (!this.source) throw new Error('avatar non caricato');
    const group = new THREE.Group();
    const body = cloneSkinned(this.source);
    body.scale.setScalar(this.scale);
    group.add(body);

    // materiali propri per istanza (colori diversi per rivale e nemici)
    const robeMats: THREE.MeshStandardMaterial[] = [];
    const trimMats: THREE.MeshStandardMaterial[] = [];
    const owned: THREE.Material[] = [];
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const cloned = mats.map((src) => {
        const c = src.clone() as THREE.MeshStandardMaterial;
        // look dipinto del resto del mondo: superfici opache
        c.roughness = Math.max(0.75, c.roughness ?? 1);
        c.metalness = Math.min(0.2, c.metalness ?? 0);
        owned.push(c);
        if (ROBE_MATS.has(src.name)) robeMats.push(c);
        else if (TRIM_MATS.has(src.name)) trimMats.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? cloned : cloned[0]!;
    });

    const mixer = new THREE.AnimationMixer(body);
    const act = (name: string, once = false): THREE.AnimationAction | null => {
      const clip = this.clips.get(name);
      if (!clip) return null;
      const a = mixer.clipAction(clip);
      if (once) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      a.enabled = true;
      a.setEffectiveWeight(0);
      a.play();
      return a;
    };
    const idle = act(CLIPS.idle);
    const walk = act(CLIPS.walk);
    const run = act(CLIPS.run);
    const aim = act(CLIPS.aim);
    const hit = act(CLIPS.hit, true);
    if (hit) hit.stop();

    // bastone: segue la mano ma resta dritto
    const staff = createStaff(materials);
    group.add(staff.group);
    let hand: THREE.Object3D | null = null;
    body.traverse((o) => {
      if (o.name === HAND_BONE) hand = o;
    });
    const handPos = new THREE.Vector3();
    const w = { idle: 1, walk: 0, run: 0 };
    let lastT = 0;
    let flinch = 0;
    let hitW = 0;

    return {
      group,
      staffTip: staff.tip,
      setColors: (r, t) => {
        for (const m of robeMats) m.color.set(r);
        for (const m of trimMats) m.color.set(t);
      },
      flinch: (amount) => {
        flinch = Math.min(1, flinch + amount);
        if (hit && amount > 0.25) {
          hit.reset();
          hit.play();
          hitW = 1;
        }
      },
      animate: (t, speed, casting) => {
        const dt = Math.max(0, Math.min(0.1, t - lastT));
        lastT = t;
        flinch = Math.max(0, flinch - dt * 3);
        hitW = Math.max(0, hitW - dt * 2.2);
        locomotionWeights(speed, w);
        const c = Math.max(0, Math.min(1, casting * 1.4));
        const free = (1 - c) * (1 - hitW);
        idle?.setEffectiveWeight(w.idle * free + (walk ? 0 : w.walk * free));
        walk?.setEffectiveWeight(w.walk * free);
        run?.setEffectiveWeight(w.run * free);
        aim?.setEffectiveWeight(c * (1 - hitW));
        hit?.setEffectiveWeight(hitW);
        // passo più veloce quando corre
        if (walk) walk.timeScale = 0.8 + Math.min(1.2, speed / 3);
        mixer.update(dt);
        // bastone nella mano destra, dritto, inclinato in avanti mentre carica
        if (hand) {
          body.updateMatrixWorld(true);
          (hand as THREE.Object3D).getWorldPosition(handPos);
          group.worldToLocal(handPos);
          staff.group.position.set(handPos.x, handPos.y - 0.55, handPos.z);
          staff.group.rotation.set(c * 0.55 - flinch * 0.3, 0, -0.08);
        }
        staff.crystal.rotation.y = t * 1.5;
      },
      dispose: () => {
        mixer.stopAllAction();
        mixer.uncacheRoot(body);
        for (const m of owned) m.dispose();
        staff.group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.geometry.dispose();
        });
      },
    };
  }
}

/** Libreria condivisa: si carica una volta all'avvio (app.ts), poi ogni avatar ne fa una copia. */
export const avatars = new AvatarLibrary();

/** Avatar animato se il file è caricato, altrimenti il mago procedurale. */
export function createAvatar(materials: MaterialLibrary, fallback: (m: MaterialLibrary) => AvatarModel): AvatarModel {
  return avatars.ready ? avatars.create(materials) : fallback(materials);
}
