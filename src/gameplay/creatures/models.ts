// Modelli procedurali delle creature (scatole, stile del resto del gioco). Avanti = +z locale.
// Ogni creatura ha i suoi materiali (per il lampo quando viene colpita) e li libera con disposeRig.
import * as THREE from 'three';
import type { CreatureDefinition } from '../../sdk';

export interface CreatureRig {
  /** ai piedi della creatura; posizione e direzione le imposta il sistema */
  root: THREE.Group;
  /** si piega quando cade */
  pivot: THREE.Group;
  /** oscilla col passo */
  body: THREE.Object3D;
  /** perni delle zampe (anteriore sinistra, anteriore destra, posteriore sinistra, posteriore destra; il gigante ne ha due) */
  legs: THREE.Object3D[];
  /** perni delle braccia (solo gigante) */
  arms: THREE.Object3D[];
  head: THREE.Object3D | null;
  /** pezzi che si staccano quando viene colpito forte (gigante), in ordine */
  parts: THREE.Object3D[];
  /** materiale del corpo: si illumina per un attimo quando viene colpito */
  flash: THREE.MeshStandardMaterial;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
}

interface Kit {
  geos: THREE.BufferGeometry[];
  box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh;
}

function kit(): Kit {
  const geos: THREE.BufferGeometry[] = [];
  return {
    geos,
    box(w, h, d, mat, x, y, z, parent) {
      const g = new THREE.BoxGeometry(w, h, d);
      geos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    },
  };
}

function pivotAt(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  parent.add(p);
  return p;
}

function mats(def: CreatureDefinition, glowAccent: boolean) {
  const body = new THREE.MeshStandardMaterial({ color: def.colors.body, roughness: 0.85, flatShading: true });
  const detail = new THREE.MeshStandardMaterial({ color: def.colors.detail, roughness: 0.9, flatShading: true });
  const accent = new THREE.MeshStandardMaterial({
    color: def.colors.accent,
    roughness: 0.5,
    flatShading: true,
    emissive: glowAccent ? new THREE.Color(def.colors.accent) : new THREE.Color(0),
    emissiveIntensity: glowAccent ? 1.4 : 0,
  });
  return { body, detail, accent };
}

function bison(def: CreatureDefinition, root: THREE.Group, pivot: THREE.Group): Omit<CreatureRig, 'root' | 'pivot'> {
  const k = kit();
  const m = mats(def, false);
  const body = new THREE.Group();
  pivot.add(body);
  k.box(1.15, 1.0, 2.2, m.body, 0, 1.35, -0.05, body);
  k.box(1.05, 0.65, 1.0, m.detail, 0, 1.95, 0.45, body); // gobba col pelo scuro
  const head = pivotAt(body, 0, 1.35, 1.05);
  k.box(0.62, 0.62, 0.72, m.detail, 0, -0.1, 0.35, head);
  k.box(0.4, 0.25, 0.3, m.detail, 0, -0.45, 0.45, head); // barba
  for (const s of [-1, 1]) {
    const horn = k.box(0.12, 0.12, 0.42, m.accent, s * 0.38, 0.12, 0.3, head);
    horn.rotation.set(-0.5, s * 0.5, 0);
  }
  const tail = k.box(0.1, 0.55, 0.1, m.detail, 0, 1.4, -1.2, body);
  tail.rotation.x = 0.4;
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.38, 0.75], [0.38, 0.75], [-0.38, -0.75], [0.38, -0.75]] as const) {
    const p = pivotAt(pivot, x, 0.95, z);
    k.box(0.28, 0.95, 0.3, m.detail, 0, -0.475, 0, p);
    legs.push(p);
  }
  root.add(pivot);
  return { body, legs, arms: [], head, parts: [], flash: m.body, materials: [m.body, m.detail, m.accent], geometries: k.geos };
}

function stag(def: CreatureDefinition, root: THREE.Group, pivot: THREE.Group): Omit<CreatureRig, 'root' | 'pivot'> {
  const k = kit();
  const m = mats(def, true);
  const body = new THREE.Group();
  pivot.add(body);
  k.box(0.55, 0.6, 1.45, m.body, 0, 1.4, 0, body);
  const neck = k.box(0.28, 0.75, 0.3, m.body, 0, 1.85, 0.62, body);
  neck.rotation.x = 0.45;
  const head = pivotAt(body, 0, 2.2, 0.85);
  k.box(0.3, 0.32, 0.55, m.body, 0, 0, 0.12, head);
  k.box(0.16, 0.14, 0.2, m.detail, 0, -0.05, 0.42, head);
  // corna luminose: un ramo per lato con due punte
  for (const s of [-1, 1]) {
    const a = k.box(0.06, 0.7, 0.06, m.accent, s * 0.18, 0.45, -0.05, head);
    a.rotation.z = -s * 0.45;
    const b = k.box(0.05, 0.35, 0.05, m.accent, s * 0.42, 0.72, 0.05, head);
    b.rotation.set(0.4, 0, -s * 0.9);
    const c = k.box(0.05, 0.3, 0.05, m.accent, s * 0.3, 0.82, -0.15, head);
    c.rotation.set(-0.5, 0, -s * 0.2);
  }
  k.box(0.14, 0.2, 0.12, m.accent, 0, 1.5, -0.76, body); // codino chiaro
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.18, 0.52], [0.18, 0.52], [-0.18, -0.52], [0.18, -0.52]] as const) {
    const p = pivotAt(pivot, x, 1.1, z);
    k.box(0.13, 1.1, 0.14, m.detail, 0, -0.55, 0, p);
    legs.push(p);
  }
  root.add(pivot);
  return { body, legs, arms: [], head, parts: [], flash: m.body, materials: [m.body, m.detail, m.accent], geometries: k.geos };
}

function giant(def: CreatureDefinition, root: THREE.Group, pivot: THREE.Group): Omit<CreatureRig, 'root' | 'pivot'> {
  const k = kit();
  const m = mats(def, true);
  const body = new THREE.Group();
  pivot.add(body);
  k.box(1.7, 0.65, 1.05, m.detail, 0, 2.65, 0, body); // bacino
  k.box(2.3, 2.0, 1.35, m.body, 0, 3.95, 0, body); // busto
  k.box(1.1, 0.55, 0.3, m.detail, 0, 3.5, 0.7, body); // pietra sul petto
  const shoulders: THREE.Object3D[] = [];
  const arms: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    shoulders.push(k.box(0.95, 0.65, 0.95, m.detail, s * 1.5, 4.75, 0, body));
    const a = pivotAt(body, s * 1.55, 4.45, 0);
    k.box(0.72, 1.25, 0.72, m.body, 0, -0.62, 0, a);
    k.box(0.8, 1.2, 0.8, m.detail, 0, -1.85, 0.05, a); // avambraccio e pugno
    arms.push(a);
  }
  const head = pivotAt(body, 0, 5.3, 0.05);
  k.box(1.0, 0.9, 0.9, m.body, 0, 0.1, 0, head);
  for (const s of [-1, 1]) k.box(0.18, 0.12, 0.05, m.accent, s * 0.22, 0.15, 0.46, head); // occhi accesi
  const legs: THREE.Object3D[] = [];
  for (const x of [-0.55, 0.55]) {
    const p = pivotAt(pivot, x, 2.35, 0);
    k.box(0.85, 1.25, 0.85, m.detail, 0, -0.6, 0, p);
    k.box(0.95, 1.1, 1.05, m.body, 0, -1.8, 0.08, p);
    legs.push(p);
  }
  root.add(pivot);
  // si staccano in quest'ordine: braccio sinistro, spalla sinistra, braccio destro, spalla destra, testa
  const parts = [arms[0]!, shoulders[0]!, arms[1]!, shoulders[1]!, head];
  return { body, legs, arms, head, parts, flash: m.body, materials: [m.body, m.detail, m.accent], geometries: k.geos };
}

export function buildCreatureRig(def: CreatureDefinition): CreatureRig {
  const root = new THREE.Group();
  root.name = `creature:${def.id}`;
  const pivot = new THREE.Group();
  const make = def.model === 'bison' ? bison : def.model === 'stag' ? stag : giant;
  const rig = make(def, root, pivot);
  root.scale.setScalar(def.scale);
  return { root, pivot, ...rig };
}

export function disposeRig(r: CreatureRig): void {
  r.root.removeFromParent();
  for (const g of r.geometries) g.dispose();
  for (const m of r.materials) m.dispose();
}
