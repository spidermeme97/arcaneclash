// Modelli procedurali: mago (per l'avversario e la terza persona), bastone e mano 3D in prima persona.
// Nessun file 3D: tutto è geometria generata.
import * as THREE from 'three';
import type { MaterialLibrary } from '../../adapters/render/materials';

// metallo dei fregi del bastone: condiviso, non dipende dal tema
const brass = new THREE.MeshStandardMaterial({ color: '#d9a84a', metalness: 0.85, roughness: 0.32 });

/** Tubo lungo una curva con raggio che si assottiglia (r0 alla base, r1 in cima). */
function taperedTube(curve: THREE.Curve<THREE.Vector3>, segments: number, r0: number, r1: number, radial = 8): THREE.BufferGeometry {
  const g = new THREE.TubeGeometry(curve, segments, 1, radial, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const c = new THREE.Vector3();
  // ogni anello ha radial+1 vertici: si riscala attorno al punto della curva
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, p.x, p.y, p.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

export function createStaff(materials: MaterialLibrary): { group: THREE.Group; tip: THREE.Object3D; crystal: THREE.Mesh } {
  const group = new THREE.Group();
  const wood = materials.get('staff');
  // asta di legno leggermente nodosa
  const shaftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.012, 0.45, -0.008), new THREE.Vector3(-0.01, 0.95, 0.01), new THREE.Vector3(0.006, 1.42, 0),
  ]);
  const shaft = new THREE.Mesh(taperedTube(shaftCurve, 24, 0.034, 0.026, 9), wood);
  // tre rebbi ricurvi che abbracciano il cristallo
  const prongs: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.006, 1.4, 0),
      new THREE.Vector3(ca * 0.075, 1.5, sa * 0.075),
      new THREE.Vector3(ca * 0.085, 1.64, sa * 0.085),
      new THREE.Vector3(ca * 0.035, 1.74, sa * 0.035),
    ]);
    prongs.push(new THREE.Mesh(taperedTube(curve, 14, 0.022, 0.007, 6), wood));
  }
  // fasce di ottone: impugnatura e collo
  const bands = [0.58, 0.66, 1.38].map((y, i) => {
    const b = new THREE.Mesh(new THREE.TorusGeometry(i === 2 ? 0.034 : 0.037, 0.008, 6, 16), brass);
    b.position.y = y;
    b.rotation.x = Math.PI / 2;
    return b;
  });
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 8), brass);
  cap.position.y = -0.02;
  cap.rotation.x = Math.PI;
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), materials.get('crystal'));
  crystal.position.y = 1.6;
  crystal.scale.set(0.9, 1.7, 0.9);
  const tip = new THREE.Object3D();
  tip.position.y = 1.62;
  group.add(shaft, ...prongs, ...bands, cap, crystal, tip);
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { group, tip, crystal };
}

export interface WizardModel {
  group: THREE.Group;
  staffTip: THREE.Object3D;
  setColors(robe: THREE.ColorRepresentation, trim: THREE.ColorRepresentation): void;
  animate(t: number, speed: number, casting: number): void;
  dispose(): void;
}

export function createWizard(materials: MaterialLibrary, robeColor?: THREE.ColorRepresentation): WizardModel {
  const group = new THREE.Group();
  const robeMat = materials.get('robe').clone();
  const trimMat = materials.get('robeTrim').clone();
  if (robeColor) robeMat.color.set(robeColor);

  // tunica: profilo ruotato
  const pts = [
    new THREE.Vector2(0.0, 0), new THREE.Vector2(0.48, 0), new THREE.Vector2(0.42, 0.3),
    new THREE.Vector2(0.32, 0.9), new THREE.Vector2(0.27, 1.25), new THREE.Vector2(0.18, 1.42), new THREE.Vector2(0.0, 1.46),
  ];
  const robe = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), robeMat);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), materials.get('skin'));
  head.position.y = 1.6;
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.35, 8), materials.get('robeTrim'));
  beard.position.set(0, 1.42, 0.1);
  beard.rotation.x = Math.PI;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 18), trimMat);
  brim.position.y = 1.72;
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.65, 14), robeMat);
  hat.position.set(0, 2.05, -0.04);
  hat.rotation.x = -0.18;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.25, 0.07, 14), trimMat);
  band.position.y = 1.76;
  const arm = new THREE.Group();
  arm.position.set(0.3, 1.2, 0);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.55, 8), robeMat);
  sleeve.position.y = -0.22;
  arm.add(sleeve);
  const staff = createStaff(materials);
  staff.group.position.set(0.05, -0.75, 0.15);
  arm.add(staff.group);
  group.add(robe, head, beard, brim, hat, band, arm);
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return {
    group,
    staffTip: staff.tip,
    setColors: (r, t) => {
      robeMat.color.set(r);
      trimMat.color.set(t);
    },
    animate: (t, speed, casting) => {
      const bob = Math.sin(t * 8) * 0.03 * Math.min(1, speed / 4);
      robe.position.y = bob;
      head.position.y = 1.6 + bob;
      arm.rotation.x = -casting * 1.2 + Math.sin(t * 8) * 0.1 * Math.min(1, speed / 4);
      hat.rotation.z = Math.sin(t * 2) * 0.05;
    },
    dispose: () => {
      group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
      });
      robeMat.dispose();
      trimMat.dispose();
    },
  };
}

// La mano 3D in prima persona sta in ./handModel.ts
export { ProceduralHand } from './handModel';
