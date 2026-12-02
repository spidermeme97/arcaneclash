// Avatar dell'avversario: mago stilizzato procedurale (tunica svasata, mantellina, cappello a punta
// piegato, barba, due braccia, bastone con cristallo) + interpolazione con ~100 ms di ritardo (movimento
// fluido anche con pacchetti irregolari). Animazione procedurale: respiro, passo, posa di lancio,
// sussulto quando viene colpito. Nessuna allocazione per frame.
import * as THREE from 'three';
import type { MaterialLibrary } from '../../../adapters/render/materials';
import { createAvatar } from './gltfAvatar';

interface Snap {
  t: number;
  p: THREE.Vector3;
  yaw: number;
  charge: number;
}

/** Stessa forma del modello del mago del giocatore (sostituibile senza toccare il duello). */
export interface AvatarModel {
  group: THREE.Group;
  staffTip: THREE.Object3D;
  setColors(robe: THREE.ColorRepresentation, trim: THREE.ColorRepresentation): void;
  animate(t: number, speed: number, casting: number): void;
  /** sussulto (0..1) quando il mago viene colpito */
  flinch(amount: number): void;
  dispose(): void;
}

const DELAY = 0.1;
const CAP = 32;
const tmpCenter = new THREE.Vector3(0, 0.9, 0);
const tmpPrev = new THREE.Vector3();

function lathe(points: Array<[number, number]>, segments: number): THREE.LatheGeometry {
  return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
}

/** Cappello a punta con la punta piegata all'indietro. */
function hatGeometry(): THREE.BufferGeometry {
  const g = lathe([[0.27, 0], [0.24, 0.12], [0.18, 0.32], [0.11, 0.52], [0.05, 0.7], [0.0, 0.82]], 14);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const k = Math.max(0, y - 0.35) / 0.47;
    p.setZ(i, p.getZ(i) - k * k * 0.32);
    p.setY(i, y - k * k * 0.06);
  }
  g.computeVertexNormals();
  return g;
}

export function createStylizedWizard(materials: MaterialLibrary): AvatarModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const robeMat = materials.get('robe').clone();
  const trimMat = materials.get('robeTrim').clone();
  const darkMat = materials.get('robe').clone();
  const skin = materials.get('skin');
  const beardMat = new THREE.MeshStandardMaterial({ color: '#e4ddd2', roughness: 1 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#bfe6ff').multiplyScalar(3) });
  const geos: THREE.BufferGeometry[] = [];
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
    geos.push(g);
    const o = new THREE.Mesh(g, m);
    o.castShadow = true;
    o.receiveShadow = true;
    return o;
  };

  // tunica svasata con orlo
  const robe = mesh(lathe([[0, 0.02], [0.52, 0.02], [0.5, 0.12], [0.4, 0.5], [0.31, 0.95], [0.27, 1.2], [0.2, 1.38], [0, 1.42]], 18), robeMat);
  const hem = mesh(new THREE.TorusGeometry(0.505, 0.035, 6, 24), trimMat);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.08;
  const belt = mesh(new THREE.TorusGeometry(0.31, 0.03, 6, 20), trimMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.93;
  // mantellina sulle spalle
  const mantle = mesh(lathe([[0, 1.5], [0.24, 1.46], [0.4, 1.28], [0.43, 1.16], [0.36, 1.14]], 16), darkMat);
  body.add(robe, hem, belt, mantle);

  // testa
  const head = new THREE.Group();
  head.position.y = 1.55;
  const face = mesh(new THREE.SphereGeometry(0.16, 16, 12), skin);
  const nose = mesh(new THREE.ConeGeometry(0.035, 0.11, 6), skin);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.01, 0.17);
  const beard = mesh(lathe([[0.0, -0.42], [0.06, -0.36], [0.12, -0.2], [0.15, -0.06], [0.13, 0.02], [0, 0.03]], 10), beardMat);
  beard.position.set(0, 0, 0.06);
  beard.scale.set(1, 1, 0.75);
  const eyeGeo = new THREE.SphereGeometry(0.022, 8, 6);
  geos.push(eyeGeo);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.06, 0.04, 0.145);
  eyeR.position.set(0.06, 0.04, 0.145);
  const brim = mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.035, 22), darkMat);
  brim.position.y = 0.13;
  const hat = mesh(hatGeometry(), robeMat);
  hat.position.y = 0.14;
  const band = mesh(new THREE.CylinderGeometry(0.262, 0.272, 0.07, 16), trimMat);
  band.position.y = 0.19;
  head.add(face, nose, beard, eyeL, eyeR, brim, hat, band);
  body.add(head);

  // braccia: perno alla spalla
  const makeArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(0.36 * side, 1.32, 0);
    const sleeve = mesh(lathe([[0.07, 0], [0.09, -0.2], [0.13, -0.45], [0.15, -0.52], [0, -0.52]], 10), robeMat);
    const cuff = mesh(new THREE.TorusGeometry(0.14, 0.022, 5, 14), trimMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.5;
    const hand = mesh(new THREE.SphereGeometry(0.065, 10, 8), skin);
    hand.position.y = -0.58;
    arm.add(sleeve, cuff, hand);
    arm.rotation.z = 0.18 * side;
    return { arm, hand };
  };
  const right = makeArm(1);
  const left = makeArm(-1);
  body.add(right.arm, left.arm);

  // bastone nella mano destra
  const staff = new THREE.Group();
  const shaft = mesh(new THREE.CylinderGeometry(0.022, 0.032, 1.7, 7), materials.get('staff'));
  shaft.position.y = 0.25;
  const knot = mesh(new THREE.TorusGeometry(0.07, 0.024, 6, 10), materials.get('staff'));
  knot.position.y = 1.12;
  knot.rotation.x = Math.PI / 2;
  const crystal = mesh(new THREE.OctahedronGeometry(0.08, 0), materials.get('crystal'));
  crystal.position.y = 1.24;
  crystal.scale.y = 1.7;
  crystal.castShadow = false;
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const glowGeo = new THREE.IcosahedronGeometry(0.12, 2);
  geos.push(glowGeo);
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.y = 1.24;
  const tip = new THREE.Object3D();
  tip.position.y = 1.3;
  staff.add(shaft, knot, crystal, glow, tip);
  right.hand.add(staff);
  staff.position.set(0, 0, 0.02);

  let flinch = 0;
  let lastT = 0;

  return {
    group,
    staffTip: tip,
    setColors: (r, t) => {
      robeMat.color.set(r);
      darkMat.color.set(r).multiplyScalar(0.7);
      trimMat.color.set(t);
      glowMat.color.copy(materials.get('crystal').emissive);
    },
    flinch: (amount) => {
      flinch = Math.min(1, flinch + amount);
    },
    animate: (t, speed, casting) => {
      const dt = Math.max(0, Math.min(0.1, t - lastT));
      lastT = t;
      flinch = Math.max(0, flinch - dt * 3);
      const walk = Math.min(1, speed / 4);
      const step = Math.sin(t * 8);
      // respiro e passo
      const breathe = Math.sin(t * 1.6) * 0.012;
      body.position.y = Math.abs(step) * 0.04 * walk + breathe;
      body.rotation.z = step * 0.04 * walk;
      // sussulto: indietro e un po' di lato
      body.rotation.x = -flinch * 0.35 + walk * 0.06 + casting * 0.08;
      robe.scale.set(1 + Math.sin(t * 2.3) * 0.015, 1 + breathe, 1 + Math.cos(t * 2.1) * 0.015);
      head.rotation.x = -casting * 0.12 + flinch * 0.25;
      head.rotation.y = Math.sin(t * 0.7) * 0.15 * (1 - casting);
      hat.rotation.z = Math.sin(t * 2.2) * 0.06 + step * 0.04 * walk;
      // braccia: oscillano camminando, si alzano per lanciare
      right.arm.rotation.x = -casting * 1.35 + step * 0.35 * walk * (1 - casting) - flinch * 0.6;
      right.arm.rotation.z = 0.18 - casting * 0.1 + flinch * 0.5;
      left.arm.rotation.x = -casting * 1.0 - step * 0.35 * walk * (1 - casting) - flinch * 0.6;
      left.arm.rotation.z = -0.18 - casting * 0.35 - flinch * 0.5;
      // bastone: si inclina in avanti caricando; il cristallo brilla
      staff.rotation.x = casting * 0.6;
      glowMat.opacity = 0.15 + casting * 0.6 + Math.sin(t * 6) * 0.05;
      glow.scale.setScalar(1 + casting * 1.6);
      crystal.rotation.y = t * 1.5;
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      robeMat.dispose();
      trimMat.dispose();
      darkMat.dispose();
      beardMat.dispose();
      eyeMat.dispose();
      glowMat.dispose();
    },
  };
}

export class RemoteAvatar {
  readonly model: AvatarModel;
  /** buffer circolare di istantanee preallocate */
  private buf: Snap[] = Array.from({ length: CAP }, () => ({ t: 0, p: new THREE.Vector3(), yaw: 0, charge: 0 }));
  private head = 0;
  private len = 0;
  private clock = 0;
  readonly position = new THREE.Vector3();
  yaw = 0;
  charge = 0;
  private speed = 0;
  warded = false;

  constructor(materials: MaterialLibrary, scene: THREE.Scene, robe: string, trim: string) {
    this.model = createAvatar(materials, createStylizedWizard);
    this.model.setColors(robe, trim);
    scene.add(this.model.group);
  }

  private at(i: number): Snap {
    return this.buf[(this.head + i) % CAP]!;
  }

  push(p: [number, number, number], yaw: number, charge: number): void {
    if (this.len === CAP) {
      this.head = (this.head + 1) % CAP;
      this.len--;
    }
    const s = this.at(this.len);
    s.t = this.clock;
    s.p.set(p[0], p[1], p[2]);
    s.yaw = yaw;
    s.charge = charge;
    this.len++;
  }

  teleport(p: THREE.Vector3, yaw: number): void {
    this.head = 0;
    this.len = 1;
    const s = this.buf[0]!;
    s.t = this.clock;
    s.p.copy(p);
    s.yaw = yaw;
    s.charge = 0;
    this.position.copy(p);
    this.yaw = yaw;
  }

  /** Sussulto visivo quando l'avversario viene colpito (facoltativo: si attiva anche da solo sui rinculi). */
  flinch(amount = 1): void {
    this.model.flinch(amount);
  }

  update(dt: number): void {
    this.clock += dt;
    const rt = this.clock - DELAY;
    let a: Snap | undefined;
    let b: Snap | undefined;
    for (let i = 0; i < this.len - 1; i++) {
      const s0 = this.at(i);
      const s1 = this.at(i + 1);
      if (s0.t <= rt && s1.t >= rt) {
        a = s0;
        b = s1;
        break;
      }
    }
    tmpPrev.copy(this.position);
    if (a && b) {
      const k = (rt - a.t) / Math.max(1e-4, b.t - a.t);
      this.position.lerpVectors(a.p, b.p, k);
      let dy = b.yaw - a.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw = a.yaw + dy * k;
      this.charge = b.charge;
    } else if (this.len) {
      const last = this.at(this.len - 1);
      this.position.lerp(last.p, Math.min(1, dt * 10));
      this.yaw = last.yaw;
      this.charge = last.charge;
    }
    const v = tmpPrev.distanceTo(this.position) / Math.max(dt, 1e-3);
    // spostamento improvviso (rinculo di un colpo): sussulto
    if (v > 9 && this.speed < 6) this.model.flinch(0.8);
    this.speed = this.speed * 0.8 + v * 0.2;
    this.model.group.position.copy(this.position);
    this.model.group.rotation.y = this.yaw + Math.PI;
    this.model.animate(this.clock, this.speed, this.charge);
  }

  center(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.position).add(tmpCenter);
  }

  staffTip(out: THREE.Vector3): THREE.Vector3 {
    return this.model.staffTip.getWorldPosition(out);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.model.group);
    this.model.dispose();
  }
}
