// Vita del giocatore nella sandbox con i nemici: caduta, attesa, rinascita al punto di vista più lontano dai
// nemici e qualche istante di protezione dopo. Puro e deterministico (la vita vera sta nel combattente
// 'local' del nucleo; qui c'è solo il ciclo caduto → in piedi).
import { PLAYER_RESPAWN_S, PLAYER_SPAWN_GRACE_S } from './rules';

export interface PlayerLife {
  down: boolean;
  /** secondi passati a terra */
  downT: number;
  /** secondi di protezione rimasti dopo la rinascita */
  grace: number;
}

export function createPlayerLife(): PlayerLife {
  return { down: false, downT: 0, grace: 0 };
}

/** Il giocatore è caduto (vita a zero). Ritorna false se era già a terra. */
export function playerFell(l: PlayerLife): boolean {
  if (l.down) return false;
  l.down = true;
  l.downT = 0;
  l.grace = 0;
  return true;
}

/** Avanza il tempo. Ritorna true nel passo in cui il giocatore deve rinascere. */
export function tickPlayerLife(l: PlayerLife, dt: number): boolean {
  if (!l.down) {
    l.grace = Math.max(0, l.grace - dt);
    return false;
  }
  l.downT += dt;
  if (l.downT < PLAYER_RESPAWN_S) return false;
  l.down = false;
  l.downT = 0;
  l.grace = PLAYER_SPAWN_GRACE_S;
  return true;
}

/** Il giocatore può essere colpito? (non a terra, non appena rinato) */
export function playerHittable(l: PlayerLife): boolean {
  return !l.down && l.grace <= 0;
}

/**
 * Il punto (indice) più lontano dai nemici: quello con la distanza dal nemico più vicino più grande.
 * Senza nemici o senza punti ritorna 0.
 */
export function farthestPoint(points: ReadonlyArray<{ x: number; z: number }>, enemies: ReadonlyArray<{ x: number; z: number }>): number {
  let best = 0;
  let bestD = -Infinity;
  if (enemies.length === 0) return 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    let near = Infinity;
    for (const e of enemies) near = Math.min(near, Math.hypot(p.x - e.x, p.z - e.z));
    if (near > bestD) {
      bestD = near;
      best = i;
    }
  }
  return best;
}
