// Mano 3D in prima persona guidata dai 21 punti "world" di MediaPipe (metri, origine al centro mano).
// Look: mano riggata low poly (Godot XR Tools, MIT, vedi handRig.ts) con lo scheletro guidato dai landmark.
// Finché il modello non è caricato (o se manca) resta la mano procedurale: palmo pieno + dita a capsula.
// Colore della pelle sincronizzato col tema ogni frame.
// Dissolvenza con alphaHash (retinatura): niente ordinamento delle trasparenze né doppio alpha.
// Zero allocazioni nel ciclo per-frame.
import * as THREE from 'three';
import type { MaterialLibrary } from '../../adapters/render/materials';
import { HandRig, loadHandAssets, palmSide, rigReady } from './handRig';

/** Segmenti delle dita (palmo escluso: lo copre la mesh del palmo). */
const FINGER_BONES: ReadonlyArray<readonly [number, number]> = [
  [1, 2], [2, 3], [3, 4],
  [5, 6], [6, 7], [7, 8],
  [9, 10], [10, 11], [11, 12],
  [13, 14], [14, 15], [15, 16],
  [17, 18], [18, 19], [19, 20],
];
/** giunture disegnate come sfere (polso escluso) */
const JOINTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

/** Raggio (in metri della mano reale) per landmark: più grosso alla base, sottile in punta. */
function jointRadius(i: number): number {
  if (i <= 4) return [0, 0.0125, 0.0115, 0.0102, 0.0092][i]!; // pollice
  const k = (i - 5) % 4; // 0 mcp, 1 pip, 2 dip, 3 tip
  const finger = Math.floor((i - 5) / 4); // 0 indice … 3 mignolo
  const base = [0.0108, 0.011, 0.0102, 0.0088][finger]!;
  return base * [1, 0.93, 0.84, 0.76][k]!;
}

const SCALE = 1.9; // mano ingrandita per leggibilità a schermo

export class ProceduralHand {
  readonly group = new THREE.Group();
  /** punto del palmo (spazio locale del gruppo) per origine dei lanci, bagliore e scudo */
  readonly palmAnchor = new THREE.Object3D();
  private joints: THREE.InstancedMesh;
  private bones: THREE.InstancedMesh;
  private palm: THREE.Mesh;
  private glow: THREE.Mesh;
  private skin: THREE.MeshStandardMaterial;
  private glowMat: THREE.MeshBasicMaterial;
  /** colore base del bagliore (tema); in carica viene portato oltre 1 per accendere il bloom */
  private glowBase = new THREE.Color(0xffffff);
  private pts = Array.from({ length: 21 }, () => new THREE.Vector3());
  private opacity = 0;
  /** mani riggate (sinistra e destra): si usa quella con il palmo dallo stesso lato dei landmark */
  private rigs: HandRig[] | null = null;
  /** stima del lato del palmo dei landmark (media mobile di palmSide: le dita si piegano verso il palmo) */
  private palmEst = 0;
  private recoilK = 0;
  // temporanei riusati
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private v = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private bx = new THREE.Vector3();
  private by = new THREE.Vector3();
  private bz = new THREE.Vector3();
  private basis = new THREE.Matrix4();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  /**
   * @param side 1 = mano destra (lato destro dello schermo), -1 = sinistra
   */
  constructor(private materials: MaterialLibrary, readonly side: 1 | -1) {
    const skin = materials.get('skin').clone();
    skin.alphaHash = true;
    skin.transparent = false;
    skin.roughness = 0.55;
    skin.emissive.set('#5a2a1a');
    skin.emissiveIntensity = 0.12; // un filo di "sottopelle"
    this.skin = skin;
    this.joints = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), skin, JOINTS.length);
    this.bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), skin, FINGER_BONES.length);
    // palmo: sfera schiacciata orientata con la base della mano
    this.palm = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), skin);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.glow = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), this.glowMat);
    this.group.add(this.palm, this.joints, this.bones, this.glow, this.palmAnchor);
    this.joints.frustumCulled = this.bones.frustumCulled = this.palm.frustumCulled = false;
    this.group.traverse((o) => (o.castShadow = false));
    this.group.visible = false;
    void loadHandAssets();
  }

  /** Crea le mani riggate appena i modelli sono pronti; nasconde quella procedurale. */
  private ensureRigs(): HandRig[] | null {
    if (this.rigs) return this.rigs;
    if (!rigReady('hand-left') || !rigReady('hand-right')) return null;
    this.rigs = [new HandRig('hand-left', this.skin), new HandRig('hand-right', this.skin)];
    for (const r of this.rigs) {
      r.visible = false;
      this.group.add(r.root);
    }
    this.palm.visible = this.joints.visible = this.bones.visible = false;
    return this.rigs;
  }

  setGlowColor(c: THREE.ColorRepresentation): void {
    this.glowBase.set(c);
  }

  /** Piccolo contraccolpo visivo al lancio (0..1). */
  recoil(k: number): void {
    this.recoilK = Math.max(this.recoilK, k);
  }

  /**
   * world: Float32Array(63) | null. cursor: cursore della mano [0..1]² (per spostarla un po' sullo schermo).
   * charge 0..1 illumina il palmo.
   */
  update(world: Float32Array | null, cursor: { x: number; y: number } | null, charge: number, dt: number): void {
    const target = world ? 1 : 0;
    this.opacity += (target - this.opacity) * Math.min(1, dt * 9);
    this.skin.opacity = this.opacity;
    this.skin.color.copy(this.materials.get('skin').color);
    this.group.visible = this.opacity > 0.02;
    this.recoilK = Math.max(0, this.recoilK - dt * 5);
    if (!world) return;
    const S = SCALE;
    for (let i = 0; i < 21; i++) {
      // x specchiata (il giocatore vede la propria mano), y verso l'alto, z: più vicino alla webcam = più lontano dall'occhio
      this.pts[i]!.set(-world[i * 3]! * S, -world[i * 3 + 1]! * S, world[i * 3 + 2]! * S);
    }
    const rigs = this.ensureRigs();
    if (rigs) {
      // lato del palmo: costante per una mano, si stabilizza appena le dita si piegano un po'
      this.palmEst = this.palmEst * 0.97 + palmSide(this.pts);
      // prima di saperlo: destra sul lato destro dello schermo
      const want = Math.abs(this.palmEst) > 1e-3 ? Math.sign(this.palmEst) : rigs[this.side > 0 ? 1 : 0]!.palmSign;
      for (const r of rigs) {
        const on = r.palmSign === want;
        r.visible = on;
        if (on) r.pose(this.pts);
      }
    } else this.updateProcedural();

    // palmo: base ortonormale da polso → MCP medio (y) e MCP indice → MCP mignolo (x)
    const w = this.pts[0]!;
    const i5 = this.pts[5]!;
    const i9 = this.pts[9]!;
    const i17 = this.pts[17]!;
    this.by.subVectors(i9, w);
    const length = this.by.length();
    this.by.normalize();
    this.bx.subVectors(i17, i5);
    const width = this.bx.length();
    this.bz.crossVectors(this.bx, this.by).normalize();
    this.bx.crossVectors(this.by, this.bz).normalize();
    this.basis.makeBasis(this.bx, this.by, this.bz);
    this.palm.quaternion.setFromRotationMatrix(this.basis);
    // centro: tra polso e base delle dita, un po' verso il pollice
    this.palm.position.copy(w).multiplyScalar(0.3).addScaledVector(i9, 0.45).addScaledVector(i5, 0.125).addScaledVector(i17, 0.125);
    this.palm.scale.set(width * 0.62 + 0.012 * S, length * 0.62, 0.016 * S);
    this.palmAnchor.position.copy(this.palm.position).addScaledVector(this.bz, -0.02 * S);

    // bagliore al centro del palmo
    this.glow.position.copy(this.palmAnchor.position);
    this.glow.scale.setScalar(0.035 + charge * 0.085);
    this.glowMat.opacity = (0.12 + charge * 0.7) * this.opacity;
    // HDR: a riposo resta sotto la soglia del bloom, in carica la supera e il palmo "brilla"
    this.glowMat.color.copy(this.glowBase).multiplyScalar(0.8 + charge * 2.4);

    // posizione nello schermo: segue (attenuata) il cursore, specchiata per la mano sinistra
    const cx = cursor ? (cursor.x - 0.5) * 0.32 : 0;
    const cy = cursor ? -(cursor.y - 0.5) * 0.2 : 0;
    const rk = this.recoilK * this.recoilK;
    this.group.position.set(this.side * 0.24 + cx, -0.24 + cy - rk * 0.02, -0.6 + rk * 0.06);
  }

  /** Mano procedurale (sfere e cilindri): finché il modello riggato non è pronto. */
  private updateProcedural(): void {
    const S = SCALE;
    const m = this.m;
    const q = this.q;
    // giunture
    for (let k = 0; k < JOINTS.length; k++) {
      const i = JOINTS[k]!;
      const r = jointRadius(i) * S;
      this.joints.setMatrixAt(k, m.compose(this.pts[i]!, q.identity(), this.s.set(r, r, r)));
    }
    // falangi: cilindro tra due giunture, raggio = media dei due
    for (let k = 0; k < FINGER_BONES.length; k++) {
      const [a, b] = FINGER_BONES[k]!;
      const pa = this.pts[a]!;
      const pb = this.pts[b]!;
      this.dir.subVectors(pb, pa);
      const len = this.dir.length();
      q.setFromUnitVectors(ProceduralHand.UP, this.dir.multiplyScalar(1 / Math.max(1e-6, len)));
      const r = ((jointRadius(a) + jointRadius(b)) / 2) * S;
      this.v.addVectors(pa, pb).multiplyScalar(0.5);
      this.bones.setMatrixAt(k, m.compose(this.v, q, this.s.set(r, len, r)));
    }
    this.joints.instanceMatrix.needsUpdate = true;
    this.bones.instanceMatrix.needsUpdate = true;
  }

  /** Punto del palmo in coordinate mondo (origine dei lanci in modalità mani). */
  palmWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.palmAnchor.getWorldPosition(out);
  }

  dispose(): void {
    this.joints.geometry.dispose();
    this.bones.geometry.dispose();
    this.palm.geometry.dispose();
    this.glow.geometry.dispose();
    for (const r of this.rigs ?? []) r.dispose();
    this.skin.dispose();
    this.glowMat.dispose();
  }
}
