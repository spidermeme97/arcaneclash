// Pezzi distruttibili: un solo InstancedMesh per tutti (colore per istanza) + un corpo Rapier per pezzo.
// I pezzi nascono dormienti (costo quasi zero) e si svegliano quando vengono colpiti o perdono appoggio.
// Un budget di corpi attivi tiene la fisica dentro il frame.
import * as THREE from 'three';
import { createBevelBoxGeometry } from '../../adapters/render/geometry';
import type { ThemeDefinition } from '../../sdk';
import type { Body, PhysicsAdapter, V3 } from '../../adapters/physics/rapier';
import type { MaterialLibrary } from '../../adapters/render/materials';

/** glass = vetro (leggero, si sparpaglia), hay = fieno (brucia subito), plaster = intonaco delle case di città */
export type PieceKind = 'brick' | 'stone' | 'wood' | 'roof' | 'glass' | 'hay' | 'plaster';

export interface PieceDesc {
  kind: PieceKind;
  size: [number, number, number];
  pos: [number, number, number];
  /** rotazione: quaternione [x, y, z, w] */
  quat?: [number, number, number, number];
  density?: number;
  variant?: number;
}

const DENSITY: Record<PieceKind, number> = { brick: 1.8, stone: 2.6, wood: 0.7, roof: 1.2, glass: 0.9, hay: 0.3, plaster: 1.5 };
/**
 * indice del tipo per lo shader dei pezzi (dettaglio procedurale: 0 mattone, 1 pietra, 2 legno, 3 tegola,
 * 4 vetro). Fieno e intonaco riusano il dettaglio di legno (fibre) e mattone (bordi consumati).
 */
const KIND_INDEX: Record<PieceKind, number> = { brick: 0, stone: 1, wood: 2, roof: 3, glass: 4, hay: 2, plaster: 0 };
/** colori dei materiali nuovi se il tema non li specifica */
const DEFAULT_GLASS = ['#bfe3ee', '#cbeaf2', '#b2d8e6'];
const DEFAULT_HAY = ['#d8b45a', '#cfa84c', '#e0c06a'];
const DEFAULT_PLASTER = ['#e8dcc4', '#e2c9a6', '#d9cfbf', '#efe3cf'];

interface PieceData {
  body: Body | null;
  kind: PieceKind;
  size: [number, number, number];
  variant: number;
  jitter: number;
  burn: number;
  frozenUntil: number;
  /** in fiamme fino a (solo legno e tegole) */
  burningUntil: number;
  /** già crollato per il fuoco */
  charred: boolean;
  wokeAt: number;
  initial: { p: V3; q: { x: number; y: number; z: number; w: number } };
}

const m4 = new THREE.Matrix4();
const pv = new THREE.Vector3();
const qv = new THREE.Quaternion();
const sv = new THREE.Vector3();
const col = new THREE.Color();
/** materiali che prendono fuoco e lo propagano */
const FLAMMABLE: Record<PieceKind, boolean> = { brick: false, stone: false, wood: true, roof: true, glass: false, hay: true, plaster: false };
/** quanta bruciatura serve perché un pezzo infiammabile prenda fuoco */
const IGNITE_AT = 0.45;
const FIRE_TICK = 0.35;
const MAX_BURNING = 120;
const tmpColor = new THREE.Color();
/** passi in cui i pezzi appena costruiti vengono rimessi a dormire (vedi settleSteps) */
const SETTLE_STEPS = 3;

export class PieceManager {
  readonly mesh: THREE.InstancedMesh;
  private pieces: PieceData[] = [];
  private palette: Record<PieceKind, THREE.Color[]> = { brick: [], stone: [], wood: [], roof: [], glass: [], hay: [], plaster: [] };
  private scorchColor = new THREE.Color('#222');
  private iceColor = new THREE.Color('#bfe8ff');
  private colorDirty = false;
  private matrixDirty = false;
  maxActive = 450;
  activeCount = 0;
  private time = 0;
  /** pezzi congelati frantumati dall'ultima chiamata a explode() */
  lastShattered = 0;
  /** indici dei pezzi in fiamme */
  private burning: number[] = [];
  private fireAcc = 0;
  /** pezzi spostati dal riavvolgimento in corso (da svegliare se si interrompe a metà) */
  private rewound: Uint8Array = new Uint8Array(0);
  /**
   * Passi fisici in cui i pezzi appena costruiti vengono rimessi a dormire. Al primo passo il motore fisico
   * sveglia i corpi che si toccano (cioè quasi tutti): senza questo, alcune strutture partirebbero sveglie
   * e quelle meno stabili crollerebbero da sole prima che il giocatore le tocchi.
   */
  private settleSteps = 0;
  /** per istanza: tipo, seme, bruciatura, gelo (letti dallo shader stilizzato dei pezzi) */
  private fx: THREE.InstancedBufferAttribute;

  constructor(private physics: PhysicsAdapter, materials: MaterialLibrary, capacity: number) {
    // cubo smussato a 44 triangoli: il bisello è ricostruito nello shader a misura costante
    const geo = createBevelBoxGeometry();
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.fx.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFx', this.fx);
    this.mesh = new THREE.InstancedMesh(geo, materials.get('piece'), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = 'pieces';
  }

  get count(): number {
    return this.pieces.length;
  }

  get capacity(): number {
    return this.mesh.instanceMatrix.count;
  }

  add(descs: PieceDesc[]): void {
    for (const d of descs) {
      if (this.pieces.length >= this.capacity) break;
      const q = d.quat ?? [0, 0, 0, 1];
      const p: V3 = { x: d.pos[0], y: d.pos[1], z: d.pos[2] };
      const rot = { x: q[0], y: q[1], z: q[2], w: q[3] };
      const body = this.physics.createBody({
        type: 'dynamic',
        shape: { kind: 'box', half: [d.size[0] / 2, d.size[1] / 2, d.size[2] / 2] },
        position: p,
        rotation: rot,
        density: d.density ?? DENSITY[d.kind],
        friction: 0.8,
        restitution: 0.02,
        sleeping: true,
        angularDamping: 0.2,
        userData: { kind: 'piece', index: this.pieces.length },
      });
      this.pieces.push({
        body,
        kind: d.kind,
        size: d.size,
        variant: d.variant ?? 0,
        jitter: Math.random(),
        burn: 0,
        frozenUntil: 0,
        burningUntil: 0,
        charred: false,
        wokeAt: 0,
        initial: { p, q: rot },
      });
      this.writeMatrix(this.pieces.length - 1, p, rot);
      this.writeColor(this.pieces.length - 1);
    }
    this.mesh.count = this.pieces.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.settleSteps = SETTLE_STEPS;
  }

  /** Rimuove tutto (i corpi vengono distrutti con il mondo fisico o qui). */
  clear(removeBodies: boolean): void {
    if (removeBodies) for (const p of this.pieces) if (p.body) this.physics.removeBody(p.body);
    this.pieces = [];
    this.mesh.count = 0;
  }

  /** Riporta tutti i pezzi nella posizione iniziale, dormienti. */
  restoreAll(): void {
    this.settleSteps = SETTLE_STEPS;
    this.pieces.forEach((p, i) => {
      if (!p.body) return;
      this.physics.setType(p.body, 'dynamic');
      p.body.setTranslation(p.initial.p, false);
      p.body.setRotation(p.initial.q, false);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      p.body.sleep();
      p.burn = 0;
      p.frozenUntil = 0;
      p.burningUntil = 0;
      p.charred = false;
      this.writeMatrix(i, p.initial.p, p.initial.q);
      this.writeColor(i);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private writeMatrix(i: number, p: V3, q: { x: number; y: number; z: number; w: number }): void {
    const d = this.pieces[i]!;
    m4.compose(pv.set(p.x, p.y, p.z), qv.set(q.x, q.y, q.z, q.w), sv.set(d.size[0], d.size[1], d.size[2]));
    this.mesh.setMatrixAt(i, m4);
  }

  private writeColor(i: number): void {
    const d = this.pieces[i]!;
    const pal = this.palette[d.kind];
    if (pal.length === 0) col.set('#ffffff');
    else col.copy(pal[d.variant % pal.length]!);
    col.offsetHSL(0, (d.jitter - 0.5) * 0.06, (d.jitter - 0.5) * 0.08);
    if (d.burn > 0) col.lerp(tmpColor.copy(this.scorchColor), Math.min(0.85, d.burn));
    const frozen = d.frozenUntil > this.time;
    if (frozen) col.lerp(this.iceColor, 0.75);
    this.mesh.setColorAt(i, col);
    this.fx.setXYZW(i, KIND_INDEX[d.kind], d.jitter, d.burn, frozen ? 1 : 0);
    this.fx.needsUpdate = true;
  }

  applyTheme(t: ThemeDefinition): void {
    const toCols = (a: string[]) => a.map((h) => new THREE.Color(h));
    this.palette = {
      brick: toCols(t.palette.brick),
      stone: toCols(t.palette.stone),
      wood: [new THREE.Color(t.palette.wood)],
      roof: toCols(t.palette.roof),
      glass: toCols(t.palette.glass ?? DEFAULT_GLASS),
      hay: toCols(t.palette.hay ?? DEFAULT_HAY),
      plaster: toCols(t.palette.plaster ?? DEFAULT_PLASTER),
    };
    this.scorchColor.set(t.palette.scorch);
    this.iceColor.set(t.palette.ice);
    for (let i = 0; i < this.pieces.length; i++) this.writeColor(i);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  pieceOf(b: Body | null): number {
    const u = b?.userData as { kind?: string; index?: number } | undefined;
    return u?.kind === 'piece' && typeof u.index === 'number' ? u.index : -1;
  }

  /** Esplosione: variazione di velocità `dv` (m/s) con decadimento sul raggio, + spinta verso l'alto. */
  explode(center: V3, radius: number, dv: number, upward = 0.4, burn = 0): number {
    let n = 0;
    let shattered = 0;
    this.physics.queryBall(center, radius, (b) => {
      const i = this.pieceOf(b);
      if (i < 0) return;
      // combo: un pezzo congelato investito da un'esplosione si frantuma (torna dinamico, più spinta)
      let boost = 1;
      if (!b.isDynamic()) {
        const p = this.pieces[i]!;
        if (!(p.frozenUntil > this.time)) return;
        p.frozenUntil = 0;
        this.physics.setType(b, 'dynamic');
        b.wakeUp();
        this.writeColor(i);
        this.colorDirty = true;
        shattered++;
        boost = 1.6;
      }
      const t = b.translation();
      const dx = t.x - center.x;
      const dy = t.y - center.y;
      const dz = t.z - center.z;
      const dist = Math.hypot(dx, dy, dz) || 0.001;
      const fall = 1 - Math.min(1, dist / radius);
      const m = b.mass();
      const k = (dv * boost * (0.35 + 0.65 * fall) * m) / dist;
      b.applyImpulse({ x: dx * k, y: dy * k + dv * boost * upward * fall * m, z: dz * k }, true);
      b.applyTorqueImpulse({ x: (Math.random() - 0.5) * m * 0.6, y: (Math.random() - 0.5) * m * 0.6, z: (Math.random() - 0.5) * m * 0.6 }, true);
      this.touch(i);
      if (burn > 0) this.burnPiece(i, burn * fall);
      n++;
    });
    this.lastShattered = shattered;
    return n;
  }

  /** Forza continua (campi di forza): `fn` ritorna la variazione di velocità desiderata per questo passo. */
  applyField(center: V3, radius: number, fn: (pos: V3, out: { x: number; y: number; z: number }) => void): number {
    const dv = { x: 0, y: 0, z: 0 };
    let n = 0;
    this.physics.queryBall(center, radius, (b) => {
      const i = this.pieceOf(b);
      if (i < 0 || !b.isDynamic()) return;
      dv.x = dv.y = dv.z = 0;
      fn(b.translation(), dv);
      const m = b.mass();
      b.applyImpulse({ x: dv.x * m, y: dv.y * m, z: dv.z * m }, true);
      this.touch(i);
      n++;
    });
    return n;
  }

  freeze(center: V3, radius: number, seconds: number): number {
    let n = 0;
    this.physics.queryBall(center, radius, (b) => {
      const i = this.pieceOf(b);
      if (i < 0) return;
      const p = this.pieces[i]!;
      p.frozenUntil = this.time + seconds;
      this.physics.setType(b, 'fixed');
      this.writeColor(i);
      n++;
    });
    if (n && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return n;
  }

  burnArea(center: V3, radius: number, amount: number): void {
    this.physics.queryBall(center, radius, (b) => {
      const i = this.pieceOf(b);
      if (i >= 0) this.burnPiece(i, amount);
    });
  }

  private burnPiece(i: number, amount: number): void {
    const p = this.pieces[i]!;
    if (p.kind === 'stone') amount *= 0.4;
    p.burn = Math.min(1, p.burn + amount);
    this.writeColor(i);
    this.colorDirty = true;
    // legno e tegole abbastanza bruciati prendono fuoco
    if (FLAMMABLE[p.kind] && !p.charred && p.burn >= IGNITE_AT && p.burningUntil <= this.time && this.burning.length < MAX_BURNING && p.body) {
      p.burningUntil = this.time + 5 + Math.random() * 3;
      this.burning.push(i);
    }
  }

  /** Numero di pezzi in fiamme. */
  get burningCount(): number {
    return this.burning.length;
  }

  /** Posizioni dei pezzi in fiamme (per fiamme e fumo); `fn` può interrompere ritornando false. */
  forEachBurning(fn: (x: number, y: number, z: number) => boolean | void): void {
    for (const i of this.burning) {
      const b = this.pieces[i]!.body;
      if (!b) continue;
      const t = b.translation();
      if (fn(t.x, t.y, t.z) === false) return;
    }
  }

  /** Fuoco: ogni tanto si propaga ai vicini; un pezzo infiammabile del tutto bruciato cede e crolla. */
  private updateFire(dt: number): void {
    if (this.burning.length === 0) return;
    this.fireAcc += dt;
    if (this.fireAcc < FIRE_TICK) return;
    this.fireAcc = 0;
    for (let k = this.burning.length - 1; k >= 0; k--) {
      const i = this.burning[k]!;
      const p = this.pieces[i]!;
      const b = p.body;
      if (!b || p.burningUntil <= this.time || p.frozenUntil > this.time) {
        p.burningUntil = 0;
        this.burning[k] = this.burning[this.burning.length - 1]!;
        this.burning.pop();
        continue;
      }
      // propagazione ai vicini (queryBall raccoglie prima di chiamare: si può toccare la fisica)
      this.physics.queryBall(b.translation(), 0.6 + Math.max(p.size[0], p.size[1], p.size[2]) * 0.6, (nb) => {
        const j = this.pieceOf(nb);
        if (j >= 0 && j !== i) this.burnPiece(j, 0.16);
      });
      p.burn = Math.min(1, p.burn + 0.1);
      this.writeColor(i);
      this.colorDirty = true;
      // carbonizzato: cede (si sveglia con un piccolo scossone e crolla)
      if (p.burn >= 1 && !p.charred) {
        p.charred = true;
        if (b.isDynamic()) {
          b.wakeUp();
          const m = b.mass();
          b.applyImpulse({ x: (Math.random() - 0.5) * m * 0.8, y: -m * 0.5, z: (Math.random() - 0.5) * m * 0.8 }, true);
          this.touch(i);
        }
      }
    }
  }

  private touch(i: number): void {
    const p = this.pieces[i]!;
    if (!p.wokeAt) p.wokeAt = this.time;
  }

  /** Dopo il passo fisico: scongela, applica il budget, rimuove i pezzi caduti fuori dal mondo. */
  fixedUpdate(dt: number): void {
    this.time += dt;
    if (this.settleSteps > 0) {
      this.settleSteps--;
      this.physics.forEachActive((b) => {
        const i = this.pieceOf(b);
        if (i < 0 || this.pieces[i]!.burningUntil > 0) return;
        b.sleep();
        this.pieces[i]!.wokeAt = 0;
      });
    }
    this.updateFire(dt);
    let active = 0;
    const awake: number[] = [];
    this.physics.forEachActive((b) => {
      const i = this.pieceOf(b);
      if (i < 0) return;
      const p = this.pieces[i]!;
      if (!p.wokeAt) p.wokeAt = this.time;
      const t = b.translation();
      if (t.y < -40) {
        this.physics.removeBody(b);
        p.body = null;
        this.mesh.setMatrixAt(i, m4.makeScale(0, 0, 0));
        this.matrixDirty = true;
        return;
      }
      active++;
      awake.push(i);
    });
    // scongelamento
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i]!;
      if (p.frozenUntil && p.frozenUntil <= this.time && p.body) {
        p.frozenUntil = 0;
        this.physics.setType(p.body, 'dynamic');
        p.body.wakeUp();
        this.writeColor(i);
        this.colorDirty = true;
      }
    }
    // budget: i più vecchi e lenti si addormentano per primi
    if (active > this.maxActive) {
      awake.sort((a, b) => this.pieces[a]!.wokeAt - this.pieces[b]!.wokeAt);
      let excess = active - this.maxActive;
      for (const i of awake) {
        if (excess <= 0) break;
        const b = this.pieces[i]!.body;
        if (!b) continue;
        const v = b.linvel();
        if (v.x * v.x + v.y * v.y + v.z * v.z < 4) {
          b.sleep();
          this.pieces[i]!.wokeAt = 0;
          excess--;
        }
      }
    }
    this.activeCount = active;
  }

  /** Copia le trasformazioni dei corpi svegli nelle istanze. */
  sync(): void {
    let dirty = this.matrixDirty;
    this.physics.forEachActive((b) => {
      const i = this.pieceOf(b);
      if (i < 0) return;
      this.writeMatrix(i, b.translation(), b.rotation());
      dirty = true;
    });
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
    this.matrixDirty = false;
    if (this.colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
      this.colorDirty = false;
    }
  }

  // ─────────── riavvolgimento ───────────
  snapshot(out?: Float32Array): Float32Array {
    const n = this.pieces.length;
    const buf = out && out.length === n * 7 ? out : new Float32Array(n * 7);
    for (let i = 0; i < n; i++) {
      const b = this.pieces[i]!.body;
      if (!b) continue;
      const t = b.translation();
      const r = b.rotation();
      const o = i * 7;
      buf[o] = t.x;
      buf[o + 1] = t.y;
      buf[o + 2] = t.z;
      buf[o + 3] = r.x;
      buf[o + 4] = r.y;
      buf[o + 5] = r.z;
      buf[o + 6] = r.w;
    }
    return buf;
  }

  restore(buf: Float32Array, wake: boolean): void {
    const n = Math.min(this.pieces.length, buf.length / 7);
    if (this.rewound.length !== this.pieces.length) this.rewound = new Uint8Array(this.pieces.length);
    for (let i = 0; i < n; i++) {
      const p = this.pieces[i]!;
      const b = p.body;
      if (!b || p.frozenUntil) continue;
      const o = i * 7;
      const pos = { x: buf[o]!, y: buf[o + 1]!, z: buf[o + 2]! };
      const rot = { x: buf[o + 3]!, y: buf[o + 4]!, z: buf[o + 5]!, w: buf[o + 6]! };
      const cur = b.translation();
      if (Math.abs(cur.x - pos.x) + Math.abs(cur.y - pos.y) + Math.abs(cur.z - pos.z) < 1e-4) continue;
      b.setTranslation(pos, wake);
      b.setRotation(rot, wake);
      b.setLinvel({ x: 0, y: 0, z: 0 }, false);
      b.setAngvel({ x: 0, y: 0, z: 0 }, false);
      if (!wake) b.sleep();
      this.rewound[i] = 1;
      this.writeMatrix(i, pos, rot);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Fine del riavvolgimento. Se si è fermato a metà (`wake` = true), i pezzi spostati vengono svegliati:
   * quelli rimasti a mezz'aria ricadono invece di restare sospesi. Se è tornato all'inizio restano fermi.
   */
  endRewind(wake: boolean): void {
    const r = this.rewound;
    for (let i = 0; i < r.length; i++) {
      if (!r[i]) continue;
      r[i] = 0;
      const b = this.pieces[i]?.body;
      if (wake && b && b.isDynamic()) {
        b.wakeUp();
        this.touch(i);
      }
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
