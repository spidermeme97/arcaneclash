// Gesti a due mani, letti dai due canali già aggiornati (pose e feature di ciascuna mano).
//  · Arco: le due mani pizzicano quasi insieme (entro 300 ms) → "two.bow" (si carica, parte al rilascio);
//  · Battito: due mani aperte che si avvicinano veloci → "two.clap". Si decide PRIMA del contatto,
//    perché quando le mani si toccano il tracker spesso ne perde una.
// Distanze e velocità in "mani" (grandezza apparente della mano), così valgono da vicino e da lontano.
import type { HandChannel } from './handChannel';

/** le due pizzicate devono partire a meno di questo distacco (ms) */
const BOW_SYNC_MS = 300;
/** ...ed essere "fresche": una pizzicata tenuta da tanto non apre l'Arco */
const BOW_FRESH_MS = 700;
/** Battito: velocità minima di avvicinamento (mani/s) e distanza massima (mani) a cui si decide */
const CLAP_SPEED = 4;
const CLAP_MAX_DIST = 3.2;
const CLAP_COOLDOWN_MS = 800;
const RATE_TAU_S = 0.06;

export class TwoHandRecognizer {
  private bowActive = false;
  private prevDist = -1;
  private prevT = 0;
  private distRate = 0;
  private lastClap = -Infinity;
  /** ultima velocità di avvicinamento vista (mani/s, positiva = si avvicinano) per la forza del Battito */
  approach = 0;

  /** `handSize`: grandezza della mano alla distanza di calibrazione (coordinate immagine). */
  update(main: HandChannel, off: HandChannel, now: number, handSize: number, out: string[]): void {
    const a = main.features;
    const b = off.features;
    if (!main.engaged || !off.engaged || !main.present || !off.present || !a || !b) {
      this.bowActive = false;
      this.prevDist = -1;
      this.distRate = 0;
      return;
    }
    // Arco
    const pa = main.poses.active['pinch'] ?? false;
    const pb = off.poses.active['pinch'] ?? false;
    if (pa && pb) {
      const ha = main.poses.heldMs('pinch', now);
      const hb = off.poses.heldMs('pinch', now);
      if (!this.bowActive && Math.abs(ha - hb) <= BOW_SYNC_MS && Math.max(ha, hb) <= BOW_FRESH_MS) {
        this.bowActive = true;
        out.push('two.bow');
      }
    } else {
      this.bowActive = false;
    }
    // Battito
    const size = Math.max(0.02, ((a.depth + b.depth) / 2) * handSize);
    const dist = Math.hypot(a.palm.x - b.palm.x, a.palm.y - b.palm.y) / size;
    if (this.prevDist >= 0) {
      const dt = Math.max(0.001, (now - this.prevT) / 1000);
      const r = (dist - this.prevDist) / dt;
      this.distRate += (r - this.distRate) * (1 - Math.exp(-dt / RATE_TAU_S));
    }
    this.prevDist = dist;
    this.prevT = now;
    const open = a.fingersUp >= 3 && b.fingersUp >= 3;
    if (open && -this.distRate > CLAP_SPEED && dist < CLAP_MAX_DIST && now - this.lastClap > CLAP_COOLDOWN_MS) {
      this.lastClap = now;
      this.approach = -this.distRate;
      out.push('two.clap');
    }
  }

  reset(): void {
    this.bowActive = false;
    this.prevDist = -1;
    this.distRate = 0;
    this.lastClap = -Infinity;
  }
}

/** forza del Battito 0,5..1 dalla velocità di avvicinamento */
export function clapStrength(approach: number): number {
  return 0.5 + 0.5 * Math.min(1, Math.max(0, (approach / CLAP_SPEED - 1) / 1.5));
}
