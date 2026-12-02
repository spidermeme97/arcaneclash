// Modello in prima persona dell'arma del corpo a corpo: pugno e guanto sono la mano riggata chiusa
// (Godot XR Tools, MIT), la lama è la spada KayKit (CC0) stretta nel pugno, la catena è procedurale.
// Finché i modelli non sono caricati si usano le versioni procedurali, poi si sostituiscono. Sta in basso a sinistra (a destra c'è il bastone) e anima il colpo:
// carica (indietro), impatto (avanti verso il centro dello schermo), recupero (torna a riposo).
// Geometrie create una volta per tipo; zero allocazioni nel ciclo per-frame.
import * as THREE from 'three';
import type { WeaponDefinition } from '../../sdk';
import type { StrikeKind } from '../../combat';
import { createProp, HandRig, loadHandAssets, rigReady } from '../../systems/player/handRig';

type ModelKind = WeaponDefinition['model'];

/** posizione di riposo (spazio camera) */
const REST = new THREE.Vector3(-0.3, -0.3, -0.62);
/** dove arriva il colpo */
const HIT = new THREE.Vector3(-0.05, -0.12, -0.95);
const BACK = new THREE.Vector3(-0.34, -0.33, -0.5);
/** lunghezza della spada in metri e punto dell'impugnatura (frazione dal pomolo) */
const SWORD_LEN = 0.5;
const GRIP = 0.1;

export class WeaponModel {
  readonly group = new THREE.Group();
  private models = new Map<ModelKind, THREE.Group>();
  private glowMat = new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ffd27a', emissiveIntensity: 1.2, roughness: 0.4 });
  private mainMat = new THREE.MeshStandardMaterial({ color: '#e8c9a0', roughness: 0.6, metalness: 0.1 });
  private darkMat = new THREE.MeshStandardMaterial({ color: '#3a2c22', roughness: 0.8 });
  /** pelle della mano che impugna la lama */
  private skinMat = new THREE.MeshStandardMaterial({ color: '#e8c9a0', roughness: 0.6 });
  /** manica della tunica: copre il polso tagliato del modello */
  private sleeveMat = new THREE.MeshStandardMaterial({ color: '#3b2d5c', roughness: 0.85 });
  /** materiali della spada (clonati): il bagliore dell'arma passa da qui */
  private bladeMats: THREE.MeshStandardMaterial[] = [];
  private rigs: HandRig[] = [];
  /** i modelli procedurali sono già stati sostituiti da quelli caricati? */
  private rigged = false;
  private current: WeaponDefinition | null = null;
  private flash = 0;
  private swingSign = 1;
  private kind: StrikeKind = 'light';

  constructor() {
    this.group.position.copy(REST);
    this.group.visible = false;
    void loadHandAssets();
  }

  private assetsReady(): boolean {
    return rigReady('hand-left') && rigReady('glove-left');
  }

  /** Mostra il modello dell'arma (colore principale e bagliore dai dati). */
  setWeapon(w: WeaponDefinition): void {
    this.current = w;
    let m = this.models.get(w.model);
    if (!m) {
      m = this.build(w.model);
      this.models.set(w.model, m);
      this.group.add(m);
    }
    for (const g of this.models.values()) g.visible = g === m;
    this.mainMat.color.set(w.color);
    this.glowMat.color.set(w.glow);
    this.glowMat.emissive.set(w.glow);
    for (const m of this.bladeMats) m.emissive.set(w.glow);
  }

  /** Parte un colpo: i leggeri alternano il verso del fendente. */
  swing(kind: StrikeKind, step: number): void {
    this.kind = kind;
    this.swingSign = step % 2 === 0 ? 1 : -1;
  }

  /** Lampo dell'arma (impatto, Scintilla). */
  pulse(k: number): void {
    this.flash = Math.max(this.flash, k);
  }

  /**
   * `phase`: -1 a riposo, 0..1 carica, 1..2 recupero (vedi strikePhase). `bob` 0..1 oscillazione della camminata.
   */
  update(phase: number, time: number, bob: number, dt: number): void {
    const g = this.group;
    const heavy = this.kind === 'heavy' ? 1 : 0;
    if (phase < 0) {
      g.position.copy(REST);
      g.position.x += Math.sin(time * 8) * 0.01 * bob;
      g.position.y += Math.abs(Math.cos(time * 8)) * 0.014 * bob;
      g.rotation.set(0, 0, 0);
    } else if (phase < 1) {
      // carica: indietro (di più per il pesante)
      const k = phase * phase;
      g.position.lerpVectors(REST, BACK, k * (0.6 + 0.4 * heavy));
      g.rotation.set(0.15 * k, 0, 0.35 * k * this.swingSign);
    } else {
      // impatto e ritorno
      const r = phase - 1;
      const out = r < 0.35 ? 1 : 1 - (r - 0.35) / 0.65;
      g.position.lerpVectors(REST, HIT, out * out * (3 - 2 * out));
      g.rotation.set(-0.25 * out, 0, -0.5 * out * this.swingSign * (0.6 + 0.4 * heavy));
    }
    if (!this.rigged && this.assetsReady()) this.upgrade();
    this.flash = Math.max(0, this.flash - dt * 4);
    for (const m of this.bladeMats) m.emissiveIntensity = 0.25 + this.flash * 2.5;
    this.glowMat.emissiveIntensity = 1.2 + this.flash * 6 + Math.sin(time * 3) * 0.15;
  }

  /** Modelli caricati: butta via quelli procedurali già costruiti e ricostruisce l'arma corrente. */
  private upgrade(): void {
    this.rigged = true;
    for (const g of this.models.values()) {
      this.group.remove(g);
      g.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)) o.geometry.dispose();
      });
    }
    this.models.clear();
    if (this.current) this.setWeapon(this.current);
  }

  /** Mano sinistra chiusa a pugno. `fingers`: direzione polso→nocche; `across`: indice→mignolo. */
  private fist(g: THREE.Group, kind: 'hand-left' | 'glove-left', mat: THREE.Material, fingers: THREE.Vector3, across: THREE.Vector3, scale: number): HandRig {
    const rig = new HandRig(kind, mat);
    g.add(rig.root);
    rig.orient(fingers, across, scale);
    rig.curl(1, 1);
    this.rigs.push(rig);
    return rig;
  }

  /** Manica lungo il polso: dal polso indietro, opposta a `fingers`. */
  private sleeve(g: THREE.Group, wrist: THREE.Vector3, fingers: THREE.Vector3, r: number): void {
    const dir = fingers.clone().normalize();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.25, 0.22, 12, 1, true), this.sleeveMat);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    m.position.copy(wrist).addScaledVector(dir, -0.1);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.18, 6, 16), this.darkMat);
    cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    cuff.position.copy(wrist).addScaledVector(dir, 0.006);
    g.add(m, cuff);
  }

  private buildRigged(kind: ModelKind, g: THREE.Group): boolean {
    const c = new THREE.Vector3();
    if (kind === 'fist' || kind === 'gauntlet') {
      const glove = kind === 'gauntlet';
      // nocche in avanti, dorso verso l'alto (l'indice a destra: è la mano sinistra)
      const fingers = new THREE.Vector3(0.05, 0.2, -1);
      const rig = this.fist(g, glove ? 'glove-left' : 'hand-left', this.mainMat, fingers, new THREE.Vector3(-1, -0.15, 0), glove ? 1.15 : 1);
      rig.palmCenter(c);
      // il pugno resta centrato dove stava quello procedurale
      rig.root.position.sub(c);
      this.sleeve(g, c.negate(), fingers, glove ? 0.04 : 0.033);
      if (glove) {
        // vena incandescente sulle nocche, da indice a mignolo
        const a = rig.joint(5, new THREE.Vector3());
        const b = rig.joint(17, new THREE.Vector3());
        const vein = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, a.distanceTo(b), 4, 8), this.glowMat);
        vein.position.addVectors(a, b).multiplyScalar(0.5);
        vein.position.y += 0.022;
        vein.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
        g.add(vein);
      }
      g.rotation.set(0.1, 0.12, 0);
      return true;
    }
    if (kind === 'blade') {
      const sword = createProp('sword');
      if (!sword) return false;
      // pugno con il palmo verso il centro dello schermo, la lama esce sopra il pollice
      const across = new THREE.Vector3(0, -1, 0.15);
      const fingers = new THREE.Vector3(0.15, 0.1, -1);
      const rig = this.fist(g, 'hand-left', this.skinMat, fingers, across, 1);
      rig.palmCenter(c);
      rig.root.position.sub(c);
      this.sleeve(g, c.clone().negate(), fingers, 0.033);
      // spada: asse lungo del modello (y) lungo -across, impugnatura nel pugno
      const box = new THREE.Box3().setFromObject(sword);
      const size = box.getSize(new THREE.Vector3());
      const holder = new THREE.Group();
      holder.add(sword);
      sword.position.set(-(box.min.x + box.max.x) / 2, -box.min.y - size.y * GRIP, -(box.min.z + box.max.z) / 2);
      holder.scale.setScalar(SWORD_LEN / size.y);
      holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), across.clone().negate().normalize());
      holder.position.set(0.012, 0, 0.004);
      g.add(holder);
      sword.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.material instanceof THREE.MeshStandardMaterial) {
          m.material.emissive.set(this.glowMat.color);
          this.bladeMats.push(m.material);
        }
      });
      g.rotation.set(0.35, 0.25, 0.25);
      return true;
    }
    return false;
  }

  private build(kind: ModelKind): THREE.Group {
    const g = new THREE.Group();
    if (this.rigged && this.buildRigged(kind, g)) return g;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = false;
      g.add(m);
      return m;
    };
    if (kind === 'fist' || kind === 'gauntlet') {
      const s = kind === 'gauntlet' ? 1.35 : 1;
      // pugno: nocche, dita piegate e pollice
      add(new THREE.BoxGeometry(0.085 * s, 0.07 * s, 0.09 * s), this.mainMat, 0, 0, 0);
      for (let i = 0; i < 4; i++) add(new THREE.SphereGeometry(0.019 * s, 8, 6), this.mainMat, (-0.03 + i * 0.02) * s, 0.025 * s, -0.045 * s);
      add(new THREE.CapsuleGeometry(0.014 * s, 0.04 * s, 4, 8), this.mainMat, 0.045 * s, -0.01 * s, -0.02 * s, 0, 0, 1.2);
      add(new THREE.CylinderGeometry(0.035 * s, 0.032 * s, 0.12 * s, 10), this.mainMat, 0, -0.02 * s, 0.09 * s, Math.PI / 2);
      if (kind === 'gauntlet') {
        // placche di pietra e una vena incandescente
        add(new THREE.BoxGeometry(0.13, 0.03, 0.1), this.darkMat, 0, 0.055, 0.0);
        add(new THREE.BoxGeometry(0.12, 0.012, 0.012), this.glowMat, 0, 0.073, -0.045);
      } else {
        add(new THREE.SphereGeometry(0.012, 8, 6), this.glowMat, 0, 0.045, -0.04);
      }
    } else if (kind === 'blade') {
      add(new THREE.CylinderGeometry(0.018, 0.02, 0.13, 8), this.darkMat, 0, 0, 0.02, Math.PI / 2);
      add(new THREE.BoxGeometry(0.11, 0.018, 0.02), this.darkMat, 0, 0, -0.05);
      // lama sottile, inclinata in avanti
      add(new THREE.BoxGeometry(0.012, 0.035, 0.5), this.mainMat, 0, 0.005, -0.31);
      add(new THREE.BoxGeometry(0.004, 0.01, 0.48), this.glowMat, 0, 0.02, -0.31);
    } else {
      // catena: impugnatura, anelli e un peso in fondo
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), this.darkMat, 0, 0, 0.03, Math.PI / 2);
      const link = new THREE.TorusGeometry(0.022, 0.006, 6, 12);
      for (let i = 0; i < 7; i++) add(link, this.mainMat, 0, -0.01 * i, -0.03 - i * 0.038, 0, i % 2 ? Math.PI / 2 : 0, 0);
      add(new THREE.IcosahedronGeometry(0.04, 1), this.glowMat, 0, -0.08, -0.33);
    }
    g.rotation.set(0.1, 0.12, 0);
    return g;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.glowMat.dispose();
    this.mainMat.dispose();
    this.darkMat.dispose();
    this.skinMat.dispose();
    this.sleeveMat.dispose();
    for (const m of this.bladeMats) m.dispose();
    for (const r of this.rigs) r.dispose();
  }
}
