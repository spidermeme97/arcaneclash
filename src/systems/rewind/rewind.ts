// Riavvolgimento del tempo: buffer circolare di istantanee dei pezzi (20 Hz, ~8 s).
// Le stesse istantanee servono per i replay e, in futuro, per la riconciliazione di rete.
//
// A scena ferma si tiene una "istantanea di base": quando qualcosa inizia a muoversi viene messa
// per prima nel buffer, così riavvolgendo fino in fondo la scena torna ESATTAMENTE com'era.
// Se il riavvolgimento si interrompe a metà, i pezzi spostati vengono svegliati e ricadono.
import type { PieceManager } from '../destruction/pieces';

const RATE = 20;
const SECONDS = 8;

export class RewindSystem {
  private ring: Array<Float32Array | undefined> = new Array(RATE * SECONDS);
  private head = 0;
  private size = 0;
  private acc = 0;
  rewinding = false;
  private stepAcc = 0;
  private baseline: Float32Array | null = null;
  private baselineDirty = true;
  private wasActive = false;

  constructor(private pieces: PieceManager) {}

  clear(): void {
    this.ring = new Array(RATE * SECONDS);
    this.head = 0;
    this.size = 0;
    this.baselineDirty = true;
    this.wasActive = false;
    this.rewinding = false;
  }

  get available(): number {
    return this.size / RATE;
  }

  start(): boolean {
    if (this.size === 0) return false;
    this.rewinding = true;
    return true;
  }

  stop(): void {
    if (!this.rewinding) return;
    this.rewinding = false;
    // interrotto a metà: chi è rimasto a mezz'aria deve ricadere
    this.pieces.endRewind(this.size > 0);
    this.baselineDirty = true;
  }

  private push(src: Float32Array | null): void {
    const cap = this.ring.length;
    if (src) {
      let slot = this.ring[this.head];
      if (!slot || slot.length !== src.length) slot = new Float32Array(src.length);
      slot.set(src);
      this.ring[this.head] = slot;
    } else {
      this.ring[this.head] = this.pieces.snapshot(this.ring[this.head]);
    }
    this.head = (this.head + 1) % cap;
    this.size = Math.min(cap, this.size + 1);
  }

  /** Da chiamare dopo il passo fisico. */
  fixedUpdate(dt: number): void {
    if (this.rewinding) {
      // si torna indietro a ~2× la velocità reale
      this.stepAcc += dt * 2;
      let snap: Float32Array | null = null;
      while (this.stepAcc >= 1 / RATE && this.size > 0) {
        this.stepAcc -= 1 / RATE;
        this.head = (this.head - 1 + this.ring.length) % this.ring.length;
        snap = this.ring[this.head] ?? null;
        this.size--;
      }
      if (snap) this.pieces.restore(snap, false);
      if (this.size === 0) {
        // tornati all'istantanea di base: la scena è com'era, i pezzi restano fermi
        this.rewinding = false;
        this.pieces.endRewind(false);
        this.baselineDirty = true;
      }
      return;
    }
    if (this.pieces.activeCount === 0) {
      // niente si muove: non serve registrare, ma si aggiorna (una volta) l'istantanea di base
      if (this.baselineDirty && this.pieces.count > 0) {
        this.baseline = this.pieces.snapshot(this.baseline ?? undefined);
        this.baselineDirty = false;
      }
      this.wasActive = false;
      return;
    }
    if (!this.wasActive) {
      this.wasActive = true;
      if (this.baseline && this.baseline.length === this.pieces.count * 7) this.push(this.baseline);
    }
    this.baselineDirty = true;
    this.acc += dt;
    if (this.acc < 1 / RATE) return;
    this.acc = 0;
    this.push(null);
  }
}
