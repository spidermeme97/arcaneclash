// Mani riggate in prima persona (Godot XR Tools, MIT) e oggetti impugnati (KayKit, CC0).
// I GLB sono piccoli (40–60 kB) e stanno dentro il bundle come data URL: niente richieste a parte,
// funzionano anche sugli host che servono solo file di testo.
//
// HandRig guida lo scheletro OpenXR del modello (polso, metacarpo, falangi, punta) con i 21 punti di
// MediaPipe: il polso prende posizione, orientamento e scala dal palmo; ogni falange ruota (solo "swing",
// senza torsione) per puntare dal suo landmark al successivo. Zero allocazioni nel ciclo per-frame.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { log } from '../../kernel/log';
import handLeftUrl from './assets/hand-left.glb?inline';
import handRightUrl from './assets/hand-right.glb?inline';
import gloveLeftUrl from './assets/glove-left.glb?inline';
import swordUrl from './assets/sword.glb?inline';

export type RigKind = 'hand-left' | 'hand-right' | 'glove-left';
export type PropKind = 'sword';

const RIG_URLS: Record<RigKind, string> = { 'hand-left': handLeftUrl, 'hand-right': handRightUrl, 'glove-left': gloveLeftUrl };
const PROP_URLS: Record<PropKind, string> = { sword: swordUrl };

const rigSources = new Map<RigKind, THREE.Object3D>();
const propSources = new Map<PropKind, THREE.Object3D>();
let loading: Promise<void> | null = null;

async function parseGlb(url: string): Promise<THREE.Object3D> {
  const buf = await (await fetch(url)).arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  return gltf.scene;
}

/** Carica (una volta sola) mani e oggetti. Se qualcosa fallisce resta il modello procedurale. */
export function loadHandAssets(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      await Promise.all([
        ...(Object.keys(RIG_URLS) as RigKind[]).map(async (k) => {
          try {
            rigSources.set(k, await parseGlb(RIG_URLS[k]));
          } catch (err) {
            log.warn('hands', `mano ${k} non disponibile: resta quella procedurale`, err);
          }
        }),
        ...(Object.keys(PROP_URLS) as PropKind[]).map(async (k) => {
          try {
            propSources.set(k, await parseGlb(PROP_URLS[k]));
          } catch (err) {
            log.warn('hands', `modello ${k} non disponibile`, err);
          }
        }),
      ]);
    })();
  }
  return loading;
}

export function rigReady(kind: RigKind): boolean {
  return rigSources.has(kind);
}

/** Copia dell'oggetto impugnabile (materiali clonati: si possono tingere senza toccare l'originale). */
export function createProp(kind: PropKind): THREE.Object3D | null {
  const src = propSources.get(kind);
  if (!src) return null;
  const o = src.clone(true);
  o.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.material = (mesh.material as THREE.Material).clone();
      mesh.castShadow = false;
    }
  });
  return o;
}

/** Dita: nome dell'osso nel rig, segmenti (dalla base alla punta) e landmark MediaPipe corrispondenti. */
const FINGERS: ReadonlyArray<{ name: string; segs: readonly string[]; lm: readonly number[] }> = [
  { name: 'Thumb', segs: ['Metacarpal', 'Proximal', 'Distal', 'Tip'], lm: [1, 2, 3, 4] },
  { name: 'Index', segs: ['Proximal', 'Intermediate', 'Distal', 'Tip'], lm: [5, 6, 7, 8] },
  { name: 'Middle', segs: ['Proximal', 'Intermediate', 'Distal', 'Tip'], lm: [9, 10, 11, 12] },
  { name: 'Ring', segs: ['Proximal', 'Intermediate', 'Distal', 'Tip'], lm: [13, 14, 15, 16] },
  { name: 'Little', segs: ['Proximal', 'Intermediate', 'Distal', 'Tip'], lm: [17, 18, 19, 20] },
];

/**
 * Lato del palmo rispetto alla base della mano: segno della somma di (punta − base) · normale, con
 * normale = (mignolo − indice) × (medio − polso). Le dita si piegano verso il palmo, quindi il segno dice
 * da che parte sta il palmo. Indici: 0 polso, 5/9/17 basi di indice/medio/mignolo, 8/12/16/20 punte.
 */
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();
export function palmSide(p: ReadonlyArray<THREE.Vector3>): number {
  _a.subVectors(p[17]!, p[5]!);
  _b.subVectors(p[9]!, p[0]!);
  _n.crossVectors(_a, _b).normalize();
  let s = 0;
  for (let f = 1; f < 5; f++) s += _a.subVectors(p[f * 4 + 4]!, p[f * 4 + 1]!).dot(_n);
  return s;
}

/** Base ortonormale della mano: x indice→mignolo, y polso→medio, z = x × y. */
function handBasis(p0: THREE.Vector3, p5: THREE.Vector3, p9: THREE.Vector3, p17: THREE.Vector3, out: THREE.Matrix4, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3): THREE.Matrix4 {
  y.subVectors(p9, p0).normalize();
  x.subVectors(p17, p5);
  z.crossVectors(x, y).normalize();
  x.crossVectors(y, z).normalize();
  return out.makeBasis(x, y, z);
}

export class HandRig {
  /** radice del modello: si aggiunge al gruppo della mano */
  readonly root: THREE.Object3D;
  readonly meshes: THREE.SkinnedMesh[] = [];
  /** ossa per dito, dalla base alla punta (4 per dito) */
  private chains: THREE.Bone[][] = [];
  private bones: THREE.Bone[] = [];
  private restQ: THREE.Quaternion[] = [];
  /** punti di riposo nello spazio della radice: 21 come MediaPipe (polso + 4 per dito) */
  readonly rest: THREE.Vector3[] = Array.from({ length: 21 }, () => new THREE.Vector3());
  private restBasisT = new THREE.Matrix4();
  private restLen = 1;
  /** segno del lato del palmo del modello (vedi palmSide) */
  readonly palmSign: number;
  // temporanei
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private x = new THREE.Vector3();
  private y = new THREE.Vector3();
  private z = new THREE.Vector3();
  private cur = new THREE.Vector3();
  private tgt = new THREE.Vector3();

  constructor(kind: RigKind, material: THREE.Material) {
    const src = rigSources.get(kind);
    if (!src) throw new Error(`rig ${kind} non caricato`);
    this.root = cloneSkinned(src);
    this.root.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh) {
        sm.material = material;
        sm.frustumCulled = false;
        sm.castShadow = false;
        this.meshes.push(sm);
      }
    });
    const byName = new Map<string, THREE.Bone>();
    this.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) byName.set(o.name.replace(/_[LR]$/, ''), o as THREE.Bone);
    });
    const wrist = byName.get('Wrist');
    if (!wrist) throw new Error('rig senza polso');
    for (const f of FINGERS) {
      const chain = f.segs.map((s) => {
        const b = byName.get(`${f.name}_${s}`);
        if (!b) throw new Error(`rig senza ${f.name}_${s}`);
        return b;
      });
      this.chains.push(chain);
      for (const b of chain) this.bones.push(b);
    }
    this.restQ = this.bones.map((b) => b.quaternion.clone());
    // punti di riposo nello spazio della radice
    this.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    wrist.getWorldPosition(this.rest[0]!).applyMatrix4(inv);
    FINGERS.forEach((f, fi) => f.lm.forEach((lm, k) => this.chains[fi]![k]!.getWorldPosition(this.rest[lm]!).applyMatrix4(inv)));
    const r = this.rest;
    handBasis(r[0]!, r[5]!, r[9]!, r[17]!, this.restBasisT, this.x, this.y, this.z).transpose();
    this.restLen = r[9]!.distanceTo(r[0]!);
    this.palmSign = Math.sign(palmSide(r)) || 1;
  }

  /** Lunghezza polso → base del medio a riposo (unità del modello). */
  get length(): number {
    return this.restLen;
  }

  set visible(v: boolean) {
    this.root.visible = v;
  }

  private resetBones(): void {
    for (let i = 0; i < this.bones.length; i++) this.bones[i]!.quaternion.copy(this.restQ[i]!);
  }

  /** Ruota l'osso in spazio mondo di `q` (le ossa figlie seguono). */
  private rotateBoneWorld(b: THREE.Bone, q: THREE.Quaternion): void {
    b.getWorldQuaternion(this.q2);
    this.q2.premultiply(q);
    b.parent!.getWorldQuaternion(this.q).invert();
    b.quaternion.copy(this.q).multiply(this.q2);
    b.updateMatrixWorld(true);
  }

  /**
   * Mette la mano sui 21 punti `p`, espressi nello spazio del genitore di `root`.
   * Polso: posizione, orientamento (base del palmo) e scala; dita: ogni falange punta al landmark successivo.
   */
  pose(p: ReadonlyArray<THREE.Vector3>): void {
    this.resetBones();
    const basis = handBasis(p[0]!, p[5]!, p[9]!, p[17]!, this.m, this.x, this.y, this.z).multiply(this.restBasisT);
    this.root.quaternion.setFromRotationMatrix(basis);
    const s = p[9]!.distanceTo(p[0]!) / this.restLen;
    this.root.scale.setScalar(s);
    this.v.copy(this.rest[0]!).multiplyScalar(s).applyQuaternion(this.root.quaternion);
    this.root.position.subVectors(p[0]!, this.v);
    this.root.updateMatrixWorld(true);
    const parent = this.root.parent;
    for (let fi = 0; fi < FINGERS.length; fi++) {
      const chain = this.chains[fi]!;
      const lm = FINGERS[fi]!.lm;
      for (let k = 0; k < 3; k++) {
        const b = chain[k]!;
        chain[k + 1]!.getWorldPosition(this.cur);
        b.getWorldPosition(this.v);
        this.cur.sub(this.v).normalize();
        this.tgt.subVectors(p[lm[k + 1]!]!, p[lm[k]!]!);
        if (parent) this.tgt.transformDirection(parent.matrixWorld);
        else this.tgt.normalize();
        this.rotateBoneWorld(b, this.q.setFromUnitVectors(this.cur, this.tgt));
      }
    }
  }

  /**
   * Posa fissa: dita piegate verso il palmo (0 = riposo, 1 = pugno). Per le armi in mano.
   * La radice deve avere già il suo orientamento.
   */
  curl(amount: number, thumb = amount): void {
    this.resetBones();
    this.root.updateMatrixWorld(true);
    // normale del palmo in spazio mondo, verso il lato del palmo
    const r = this.rest;
    this.x.subVectors(r[17]!, r[5]!);
    this.y.subVectors(r[9]!, r[0]!);
    this.z.crossVectors(this.x, this.y).normalize().multiplyScalar(this.palmSign).transformDirection(this.root.matrixWorld);
    const ANG = [
      [0.35, 0.45, 0.6],
      [1.35, 1.55, 0.95],
    ];
    for (let fi = 0; fi < FINGERS.length; fi++) {
      const chain = this.chains[fi]!;
      const a = fi === 0 ? ANG[0]! : ANG[1]!;
      const k0 = fi === 0 ? thumb : amount;
      // asse di piegatura fisso per tutto il dito (dalla falange di base a riposo): ricalcolarlo a ogni
      // falange degenera quando il dito punta già verso il palmo
      chain[1]!.getWorldPosition(this.cur);
      chain[0]!.getWorldPosition(this.v);
      this.cur.sub(this.v).normalize();
      if (fi === 0) {
        // il pollice si chiude di traverso, sopra indice e medio: verso il mignolo e un po' verso il palmo
        this.y.subVectors(r[17]!, r[5]!).transformDirection(this.root.matrixWorld).addScaledVector(this.z, 0.6).normalize();
        this.tgt.crossVectors(this.cur, this.y).normalize();
      } else this.tgt.crossVectors(this.cur, this.z).normalize();
      for (let k = 0; k < 3; k++) this.rotateBoneWorld(chain[k]!, this.q.setFromAxisAngle(this.tgt, a[k]! * k0));
    }
  }

  /**
   * Orienta la radice (a riposo) così che la mano abbia `fingers` come direzione polso→nocche e
   * `across` come direzione indice→mignolo, con il polso nell'origine del genitore.
   */
  orient(fingers: THREE.Vector3, across: THREE.Vector3, scale: number): void {
    this.y.copy(fingers).normalize();
    this.z.crossVectors(across, this.y).normalize();
    this.x.crossVectors(this.y, this.z).normalize();
    this.m.makeBasis(this.x, this.y, this.z).multiply(this.restBasisT);
    this.root.quaternion.setFromRotationMatrix(this.m);
    this.root.scale.setScalar(scale);
    this.v.copy(this.rest[0]!).multiplyScalar(scale).applyQuaternion(this.root.quaternion);
    this.root.position.copy(this.v).negate();
    this.root.updateMatrixWorld(true);
  }

  /** Posizione attuale del giunto `i` (numerazione MediaPipe) nello spazio del genitore. */
  joint(i: number, out: THREE.Vector3): THREE.Vector3 {
    const b = i === 0 ? this.chains[0]![0]!.parent! : this.chains[Math.floor((i - 1) / 4)]![(i - 1) % 4]!;
    this.root.updateMatrixWorld(true);
    b.getWorldPosition(out);
    return this.root.parent ? this.root.parent.worldToLocal(out) : out;
  }

  /** Centro del palmo nello spazio del genitore (dopo orient/pose). */
  palmCenter(out: THREE.Vector3): THREE.Vector3 {
    const r = this.rest;
    out.copy(r[0]!).multiplyScalar(0.3).addScaledVector(r[9]!, 0.45).addScaledVector(r[5]!, 0.125).addScaledVector(r[17]!, 0.125);
    return out.applyMatrix4(this.m.compose(this.root.position, this.root.quaternion, this.root.scale));
  }

  dispose(): void {
    for (const m of this.meshes) m.skeleton.dispose();
  }
}
