// Hitstop: per qualche decina di millisecondi il tempo di gioco quasi si ferma sugli impatti forti.
// Dà "peso" ai colpi. Usa loop.timeScale e lo ripristina da solo; i fermi sovrapposti si allungano.
import type { GameLoop } from '../kernel/loop';

/** Scala del tempo durante il fermo (non zero: le particelle restano vive). */
const FROZEN = 0.06;

let until = 0;
let restore = 1;
let active = false;

export function hitstop(loop: GameLoop, ms: number): void {
  if (ms <= 0) return;
  const now = performance.now();
  if (active) {
    until = Math.max(until, now + ms);
  } else {
    active = true;
    restore = loop.timeScale;
    loop.timeScale = restore * FROZEN;
    until = now + ms;
  }
  setTimeout(() => {
    if (!active || performance.now() < until - 1) return;
    active = false;
    loop.timeScale = restore;
  }, ms + 1);
}

/** Stato per i test. */
export function hitstopActive(): boolean {
  return active;
}
