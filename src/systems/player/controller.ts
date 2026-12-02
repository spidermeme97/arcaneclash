// Giocatore: personaggio cinematico Rapier, visuale in prima/terza persona, punti di vista (ancore),
// bastone o mani 3D (due), scudo, scossa della camera, rinculo e rallentamento (duello).
import * as THREE from 'three';
import type { RenderAdapter } from '../../adapters/render/renderer';
import type { Character, PhysicsAdapter } from '../../adapters/physics/rapier';
import type { MaterialLibrary } from '../../adapters/render/materials';
import type { InputSystem } from '../input/input';
import type { HandSlot, Vec2 } from '../input/intents';
import type { Anchor } from '../worldgen/world';
import { createStaff, createWizard, type WizardModel } from './models';
import { ProceduralHand } from './handModel';
import { ShieldModel } from './shieldModel';

const EYE = 1.62;
const RADIUS = 0.35;
const HALF = 0.55;
const WALK = 4.6;
const SPRINT = 8;
const JUMP = 7;
const GRAVITY = 22;
/** accelerazione a terra e in aria (m/s²): il movimento ha un minimo di inerzia */
const ACCEL_GROUND = 60;
const ACCEL_AIR = 14;
/** tempo di grazia per saltare appena dopo aver lasciato il bordo */
const COYOTE_S = 0.1;
/** scatto/scivolata: velocità iniziale (m/s), durata (s), attesa tra due scatti (s) */
const DASH_SPEED = 15;
const DASH_S = 0.42;
const DASH_COOLDOWN_S = 0.8;
/** di quanto si abbassa la camera in scivolata (m) */
const SLIDE_DROP = 0.5;

export interface Aim {
  /** origine del lancio (punta del bastone o palmo) */
  origin: THREE.Vector3;
  /** direzione dall'origine al punto mirato */
  dir: THREE.Vector3;
  /** punto colpito dal raggio della camera, se c'è */
  point: THREE.Vector3 | null;
  cameraOrigin: THREE.Vector3;
  cameraDir: THREE.Vector3;
  /** buffer riusato per `point` quando l'Aim viene riciclato */
  pointStore?: THREE.Vector3;
}

/** rumore 1D liscio (value noise) per la scossa della camera */
function noise1(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number) => {
    const s = Math.sin(n * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

export class PlayerController {
  readonly id = 'local';
  character: Character | null = null;
  yaw = 0;
  pitch = 0;
  view: 'first' | 'third' = 'first';
  inputMode: 'kbm' | 'hands' = 'kbm';
  /** mano che mira e lancia (lato dello schermo della mano principale) */
  dominant: 'Right' | 'Left' = 'Right';
  /** false = niente movimento né rotazione (menu, conto alla rovescia) */
  canMove = true;
  /** gravità della scossa della camera (0..1) */
  private trauma = 0;
  private knock = new THREE.Vector3();
  private vel = new THREE.Vector2();
  private vy = 0;
  /** scatto in corso: direzione nel mondo (x, z), tempo rimasto, inizio dell'ultimo scatto */
  private dashDir = new THREE.Vector2();
  private dashLeft = 0;
  private lastDash = -Infinity;
  /** scatto chiesto da un evento del frame (gli eventi arrivano a ogni frame, il passo fisico è fisso) */
  private pendingDash: { x: number; z: number } | null = null;
  /** la scivolata in avanti abbassa la camera (0..1, morbido) */
  private slide = 0;
  private slideTarget = 0;
  /** chiamata quando parte uno scatto (`slide` = scivolata in avanti) */
  onDash: ((slide: boolean) => void) | null = null;
  private grounded = false;
  private lastGrounded = -Infinity;
  private prev = new THREE.Vector3();
  private curr = new THREE.Vector3();
  private slowUntil = 0;
  private time = 0;
  private speed = 0;
  private anchorIndex = 0;
  shakeEnabled = true;
  private charges: Record<HandSlot, number> = { main: 0, off: 0 };
  fellOut = false;

  readonly viewModel = new THREE.Group();
  private staff: ReturnType<typeof createStaff>;
  private crystalMat: THREE.MeshStandardMaterial;
  /** HUD diegetico: livello d'Intonazione pronto (0..3) e Respiro in corso, mostrati dal cristallo del bastone */
  staffChant = 0;
  staffHeal = false;
  private crystalBase = new THREE.Color();
  private static readonly CHANT_GOLD = new THREE.Color('#ffd36a');
  private static readonly HEAL_GREEN = new THREE.Color('#7affc4');
  readonly rightHand: ProceduralHand;
  readonly leftHand: ProceduralHand;
  readonly wizard: WizardModel;
  /** scudo in prima persona (attaccato alla visuale) e sul mago in terza persona */
  readonly shieldFP: ShieldModel;
  readonly shieldTP: ShieldModel;
  private shieldRaised = false;
  private shieldNdc = { x: -0.35, y: -0.1 };
  private shieldHand: HandSlot | 'both' = 'off';
  private raycaster = new THREE.Raycaster();
  // temporanei riusati
  private ndcTmp = new THREE.Vector2();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();

  constructor(
    private render: RenderAdapter,
    private physics: PhysicsAdapter,
    materials: MaterialLibrary,
    private input: InputSystem,
  ) {
    this.staff = createStaff(materials);
    this.crystalMat = (this.staff.crystal.material as THREE.MeshStandardMaterial).clone();
    this.staff.crystal.material = this.crystalMat;
    this.crystalBase.copy(this.crystalMat.emissive);
    this.staff.group.scale.setScalar(0.55);
    this.staff.group.position.set(0.36, -0.98, -0.8);
    this.staff.group.rotation.set(-0.35, 0, -0.12);
    this.rightHand = new ProceduralHand(materials, 1);
    this.leftHand = new ProceduralHand(materials, -1);
    this.shieldFP = new ShieldModel('#8fd3ff', 0.42);
    this.shieldTP = new ShieldModel('#8fd3ff', 0.75);
    this.viewModel.add(this.staff.group, this.rightHand.group, this.leftHand.group, this.shieldFP.mesh);
    this.viewModel.traverse((o) => (o.castShadow = false));
    render.camera.add(this.viewModel);
    this.wizard = createWizard(materials);
    this.wizard.group.visible = false;
    render.scene.add(this.wizard.group, this.shieldTP.mesh);
    this.viewModel.visible = false;
  }

  /** Usato dal servizio temi: il colore "arcano" del tema tinge il bagliore delle mani e lo scudo. */
  readonly hand = {
    setGlowColor: (c: THREE.ColorRepresentation): void => {
      this.rightHand.setGlowColor(c);
      this.leftHand.setGlowColor(c);
      this.shieldFP.setColor(c);
      this.shieldTP.setColor(c);
    },
  };

  get spawned(): boolean {
    return this.character !== null;
  }

  /** Posizione dei piedi (interpolata per il rendering). */
  readonly position = new THREE.Vector3();

  /** Carica massima tra le due mani (per l'avatar visto dagli altri). */
  get charge(): number {
    return Math.max(this.charges.main, this.charges.off);
  }

  setCharge(hand: HandSlot, v: number): void {
    this.charges[hand] = v;
  }

  handOf(slot: HandSlot): ProceduralHand {
    const mainIsRight = this.dominant === 'Right';
    return (slot === 'main') === mainIsRight ? this.rightHand : this.leftHand;
  }

  /** Contraccolpo visivo al lancio. */
  recoil(hand: HandSlot, k: number): void {
    this.handOf(hand).recoil(k);
    if (hand === 'main') this.addTrauma(0.02 * k);
  }

  spawn(pos: THREE.Vector3, yaw: number): void {
    this.despawn();
    const start = { x: pos.x, y: pos.y + HALF + RADIUS + 0.1, z: pos.z };
    this.character = this.physics.createCharacter(start, RADIUS, HALF);
    this.curr.set(start.x, start.y, start.z);
    this.prev.copy(this.curr);
    this.yaw = yaw;
    this.pitch = -0.05;
    this.vy = 0;
    this.vel.set(0, 0);
    this.knock.set(0, 0, 0);
    this.viewModel.visible = this.view === 'first';
    this.wizard.group.visible = this.view === 'third';
  }

  /** Il mondo fisico è stato ricreato: il vecchio corpo non esiste più. */
  despawn(): void {
    this.character?.dispose();
    this.character = null;
    this.viewModel.visible = false;
    this.wizard.group.visible = false;
    this.shieldRaised = false;
    this.shieldFP.setRaised(false);
    this.shieldTP.setRaised(false);
  }

  teleport(anchors: Anchor[], index?: number): void {
    if (anchors.length === 0) return;
    this.anchorIndex = index ?? (this.anchorIndex + 1) % anchors.length;
    const a = anchors[this.anchorIndex]!;
    const y = a.position.y + HALF + RADIUS + 0.1;
    this.character?.body.setTranslation({ x: a.position.x, y, z: a.position.z }, true);
    this.curr.set(a.position.x, y, a.position.z);
    this.prev.copy(this.curr);
    this.yaw = a.yaw;
    this.pitch = -0.05;
    this.vy = 0;
    this.vel.set(0, 0);
    this.fellOut = false;
  }

  /** Sposta il mago in un punto (piedi a `feet`) tenendo lo sguardo: Scambio e simili. */
  warpTo(feet: THREE.Vector3): void {
    if (!this.character) return;
    const y = feet.y + HALF + RADIUS + 0.1;
    this.character.body.setTranslation({ x: feet.x, y, z: feet.z }, true);
    this.curr.set(feet.x, y, feet.z);
    this.prev.copy(this.curr);
    this.vy = 0;
    this.vel.set(0, 0);
    this.knock.set(0, 0, 0);
    this.fellOut = false;
  }

  toggleView(): void {
    this.view = this.view === 'first' ? 'third' : 'first';
    this.viewModel.visible = this.spawned && this.view === 'first';
    this.wizard.group.visible = this.spawned && this.view === 'third';
  }

  addTrauma(v: number): void {
    if (this.shakeEnabled) this.trauma = Math.min(1, this.trauma + v);
  }

  knockback(v: THREE.Vector3): void {
    this.knock.add(v);
    if (v.y > 0) this.vy = Math.max(this.vy, v.y);
  }

  /**
   * Moltiplicatore di velocità dalle aure del combattente (1 = normale, 0 = fermo: congelato o stordito).
   * Lo imposta il gioco: il controller non conosce il combattimento.
   */
  speedScale: () => number = () => 1;

  /**
   * Lo scatto può partire? (es. costo in Vigore del corpo a corpo). Chiamata solo quando lo scatto partirebbe;
   * lo imposta il gioco, come `speedScale`.
   */
  canDash: () => boolean = () => true;
  /** aggancio: si può correre? (senza fiato no) */
  canSprint: () => boolean = () => true;
  /** sta correndo davvero in questo passo (per chi consuma il vigore) */
  sprinting = false;

  slow(seconds: number): void {
    this.slowUntil = Math.max(this.slowUntil, this.time + seconds);
  }

  get slowed(): boolean {
    return this.time < this.slowUntil;
  }

  fixedUpdate(dt: number): void {
    this.time += dt;
    if (!this.character) return;
    const f = this.input.frame;
    const scale = this.speedScale();
    const canMove = this.canMove && this.input.gameplayEnabled && scale > 0;
    const mx = canMove ? f.move.x : 0;
    const mz = canMove ? f.move.z : 0;
    // con lo scudo alzato si cammina più piano
    const run = f.sprint && !this.shieldRaised && (mx !== 0 || mz !== 0) && this.canSprint();
    this.sprinting = run;
    const speed = (run ? SPRINT : WALK) * (this.slowed ? 0.45 : 1) * (this.shieldRaised ? 0.7 : 1) * scale;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    // scatto/scivolata: parte solo con cooldown finito e da terra (o appena staccati)
    const pd = this.pendingDash;
    this.pendingDash = null;
    if (pd && canMove && this.time - this.lastDash >= DASH_COOLDOWN_S && this.time - this.lastGrounded <= COYOTE_S + 0.05 && this.canDash()) {
      this.dashDir.set(rx * pd.x + fx * pd.z, rz * pd.x + fz * pd.z).normalize();
      this.dashLeft = DASH_S;
      this.lastDash = this.time;
      const slide = pd.z > 0.7;
      this.slideTarget = slide ? 1 : 0;
      this.addTrauma(0.12);
      this.onDash?.(slide);
    }
    if (this.dashLeft > 0) {
      // velocità che cala da DASH_SPEED verso la corsa: lo scatto finisce morbido
      this.dashLeft = Math.max(0, this.dashLeft - dt);
      const k = this.dashLeft / DASH_S;
      const v = SPRINT + (DASH_SPEED - SPRINT) * k * k;
      this.vel.set(this.dashDir.x * v, this.dashDir.y * v);
      if (this.dashLeft === 0) this.slideTarget = 0;
    } else {
      // velocità desiderata con accelerazione (un po' di inerzia, meno controllo in aria)
      const tx = (rx * mx + fx * mz) * speed;
      const tz = (rz * mx + fz * mz) * speed;
      const accel = (this.grounded ? ACCEL_GROUND : ACCEL_AIR) * dt;
      const dx = tx - this.vel.x;
      const dz = tz - this.vel.y;
      const dl = Math.hypot(dx, dz);
      if (dl <= accel) this.vel.set(tx, tz);
      else this.vel.set(this.vel.x + (dx / dl) * accel, this.vel.y + (dz / dl) * accel);
    }
    const vx = this.vel.x + this.knock.x;
    const vz = this.vel.y + this.knock.z;
    this.knock.multiplyScalar(Math.exp(-5 * dt));

    if (this.grounded) this.lastGrounded = this.time;
    const canJump = canMove && f.jump && this.time - this.lastGrounded <= COYOTE_S && this.vy <= 0.5;
    if (canJump) {
      this.vy = JUMP;
      this.lastGrounded = -Infinity;
      this.input.consumeJump();
    } else if (this.grounded && this.vy <= 0) {
      this.vy = -1;
    } else {
      this.vy -= GRAVITY * dt;
    }
    const res = this.character.move({ x: vx * dt, y: this.vy * dt, z: vz * dt });
    this.grounded = res.grounded;
    if (res.grounded && this.vy < 0) this.vy = 0;
    this.prev.copy(this.curr);
    this.curr.set(this.curr.x + res.dx, this.curr.y + res.dy, this.curr.z + res.dz);
    // caduto fuori dal mondo: la modalità lo riporta a un punto di vista
    if (this.curr.y < -30) this.fellOut = true;
    this.speed = Math.hypot(res.dx, res.dz) / dt;
  }

  update(dt: number, alpha: number): void {
    const cam = this.render.camera;
    const f = this.input.frame;
    for (const e of f.events) if (e.type === 'dash') this.pendingDash = e.dir;
    this.slide += (this.slideTarget - this.slide) * Math.min(1, dt * (this.slideTarget > this.slide ? 18 : 6));
    if (this.canMove && this.input.gameplayEnabled) {
      this.yaw += f.look.yaw + f.turn * 2.2 * dt;
      this.pitch = THREE.MathUtils.clamp(this.pitch + f.look.pitch, -1.45, 1.45);
    }
    this.position.lerpVectors(this.prev, this.curr, alpha).y -= HALF + RADIUS;

    // scossa: rumore liscio scalato dal quadrato del trauma
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma;
    const t = this.time * 22;
    const shakeYaw = s * 0.06 * noise1(t);
    const shakePitch = s * 0.06 * noise1(t + 31.7);
    const shakeRoll = s * 0.07 * noise1(t + 77.3);

    const eye = this.v1.set(this.position.x, this.position.y + EYE - this.slide * SLIDE_DROP, this.position.z);
    if (this.view === 'first') {
      cam.position.copy(eye);
    } else {
      // spalla destra, con raggio contro i muri per non finirci dentro
      const back = this.v2.set(Math.sin(this.yaw) * 4.2 + Math.cos(this.yaw) * 0.8, 0.6 - this.pitch * 1.5, Math.cos(this.yaw) * 4.2 - Math.sin(this.yaw) * 0.8);
      const len = back.length();
      back.multiplyScalar(1 / len);
      const hit = this.physics.raycast(eye, back, len, this.character?.body ?? null);
      const dist = hit ? Math.max(0.6, hit.distance - 0.25) : len;
      cam.position.copy(eye).addScaledVector(back, dist);
    }
    cam.rotation.set(this.pitch + shakePitch, this.yaw + shakeYaw, shakeRoll, 'YXZ');

    // modello in prima persona: bastone con oscillazione (mouse), oppure le mani 3D
    const bob = Math.min(1, this.speed / WALK);
    const charge = this.charges.main;
    this.staff.group.visible = this.inputMode === 'kbm';
    this.staff.group.position.set(0.36 + Math.sin(this.time * 8) * 0.012 * bob, -0.98 + Math.abs(Math.cos(this.time * 8)) * 0.018 * bob + charge * 0.05, -0.8 - charge * 0.08);
    // il cristallo è l'indicatore: più Intonazione = più oro, più grande e pulsa più in fretta; il Respiro lo fa verde
    const lvl = this.staffChant;
    const pulse = 4 + lvl * 3;
    this.crystalMat.emissiveIntensity = 1.5 + charge * 6 + lvl * 1.2 + Math.sin(this.time * pulse) * (0.3 + lvl * 0.25);
    this.crystalMat.emissive.copy(this.crystalBase);
    if (lvl > 0) this.crystalMat.emissive.lerp(PlayerController.CHANT_GOLD, 0.35 + lvl * 0.2);
    if (this.staffHeal) this.crystalMat.emissive.lerp(PlayerController.HEAL_GREEN, 0.6 + Math.sin(this.time * 3) * 0.2);
    const cs = 1 + lvl * 0.18;
    this.staff.crystal.scale.set(0.9 * cs, 1.7 * cs, 0.9 * cs);
    this.wizard.group.position.copy(this.position);
    this.wizard.group.rotation.y = this.yaw + Math.PI;
    this.wizard.animate(this.time, this.speed, this.charge);
    this.updateShieldModels(dt);
  }

  /** Mani 3D: `views` per mano principale e libera (null se non visibile). */
  updateHands(
    main: { world: Float32Array | null; cursor: { x: number; y: number } | null },
    off: { world: Float32Array | null; cursor: { x: number; y: number } | null },
    dt: number,
  ): void {
    const hands = this.inputMode === 'hands';
    this.handOf('main').update(hands ? main.world : null, main.cursor, this.charges.main, dt);
    this.handOf('off').update(hands ? off.world : null, off.cursor, this.charges.off, dt);
  }

  /**
   * Stato dello scudo da mostrare (la logica sta in gameplay/shield.ts).
   * `hand`: quale mano lo tiene ('both' = scudo largo tra le due mani).
   */
  setShield(raised: boolean, stamina: number, aim: Vec2, hand: HandSlot | 'both' = 'off'): void {
    this.shieldRaised = raised && this.spawned;
    this.shieldHand = hand;
    const size = hand === 'both' ? 1.75 : 1;
    this.shieldFP.setSize(size);
    this.shieldTP.setSize(size);
    this.shieldNdc.x = aim.x;
    this.shieldNdc.y = aim.y;
    const fp = this.shieldRaised && this.view === 'first';
    const tp = this.shieldRaised && this.view === 'third';
    this.shieldFP.setRaised(fp);
    this.shieldTP.setRaised(tp);
    this.shieldFP.setStamina(stamina);
    this.shieldTP.setStamina(stamina);
  }

  /** Il colpo è arrivato sullo scudo: increspatura (e lampo se parata perfetta). */
  shieldHit(perfect: boolean): void {
    this.shieldFP.flashHit((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, perfect);
    this.shieldTP.flashHit(0, 0, perfect);
    this.addTrauma(perfect ? 0.12 : 0.22);
  }

  private updateShieldModels(dt: number): void {
    // prima persona: davanti, verso il lato della mano libera, inclinato verso dove punta la mano
    const offSide = this.dominant === 'Right' ? -1 : 1;
    const both = this.shieldHand === 'both';
    const hand = this.handOf(this.shieldHand === 'main' ? 'main' : 'off');
    const other = this.handOf('main');
    const fp = this.shieldFP.mesh;
    if (this.inputMode === 'hands' && hand.group.visible) {
      hand.palmWorld(this.v1);
      // scudo largo: a metà tra i due palmi
      if (both && other.group.visible) this.v1.add(other.palmWorld(this.v2)).multiplyScalar(0.5);
      fp.position.copy(this.v1);
      this.viewModel.worldToLocal(fp.position);
      fp.position.z -= 0.12;
    } else {
      fp.position.set(offSide * 0.2 + this.shieldNdc.x * 0.12, -0.12 + this.shieldNdc.y * 0.08, -0.62);
    }
    // il fronte (+Z del disco) guarda avanti (−Z della camera), un po' inclinato verso la mira
    fp.rotation.set(this.shieldNdc.y * 0.35, Math.PI + this.shieldNdc.x * -0.45 + offSide * -0.12, 0);
    this.shieldFP.update(dt);
    // terza persona: davanti al mago, rivolto dove guarda
    const tp = this.shieldTP.mesh;
    tp.position.set(this.position.x - Math.sin(this.yaw) * 0.75, this.position.y + 1.15, this.position.z - Math.cos(this.yaw) * 0.75);
    tp.rotation.set(-this.pitch * 0.5, this.yaw + Math.PI, 0, 'YXZ');
    this.shieldTP.update(dt);
  }

  /** Direzione mondo dalla camera attraverso un punto dello schermo (NDC). Non fa raycast. */
  screenDir(ndc: Vec2, out: THREE.Vector3): THREE.Vector3 {
    const cam = this.render.camera;
    cam.updateMatrixWorld();
    return out.set(ndc.x, ndc.y, 0.5).unproject(cam).sub(cam.position).normalize();
  }

  /** Calcola il raggio di mira dallo schermo (NDC) e l'origine del lancio della mano indicata. */
  computeAim(ndc: Vec2, maxDist = 200, hand: HandSlot = 'main', out?: Aim): Aim {
    const a: Aim = out ?? {
      origin: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      point: null,
      cameraOrigin: new THREE.Vector3(),
      cameraDir: new THREE.Vector3(),
    };
    const cam = this.render.camera;
    cam.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndcTmp.set(ndc.x, ndc.y), cam);
    a.cameraOrigin.copy(this.raycaster.ray.origin);
    a.cameraDir.copy(this.raycaster.ray.direction);
    const hit = this.physics.raycast(a.cameraOrigin, a.cameraDir, maxDist, this.character?.body ?? null);
    if (hit) {
      a.pointStore ??= new THREE.Vector3();
      a.point = a.pointStore.set(hit.point.x, hit.point.y, hit.point.z);
    } else {
      a.point = null;
    }
    this.castOrigin(hand, a.origin);
    const target = this.v2;
    if (a.point) target.copy(a.point);
    else target.copy(a.cameraOrigin).addScaledVector(a.cameraDir, maxDist);
    a.dir.copy(target).sub(a.origin).normalize();
    return a;
  }

  castOrigin(hand: HandSlot = 'main', out = new THREE.Vector3()): THREE.Vector3 {
    if (this.view === 'third') return this.wizard.staffTip.getWorldPosition(out);
    const h = this.handOf(hand);
    if (this.inputMode === 'hands' && h.group.visible) return h.palmWorld(out);
    if (hand === 'off') {
      // senza mano visibile: un punto davanti, dal lato della mano libera
      const offSide = this.dominant === 'Right' ? -1 : 1;
      return out.set(offSide * 0.25, -0.2, -0.7).applyMatrix4(this.render.camera.matrixWorld);
    }
    return this.staff.tip.getWorldPosition(out);
  }

  /** Centro del corpo (per colpi e danni). */
  center(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.position).setY(this.position.y + 0.9);
  }
}
