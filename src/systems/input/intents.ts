// Intenti: il linguaggio comune tra dispositivi (tastiera, mani, replay, rete) e gameplay.
// Il gameplay legge SOLO questo: aggiungere un dispositivo non tocca gli incantesimi.
export type InputSource = 'kbm' | 'hands' | 'bot';

/**
 * Mano di gioco: `main` è la mano dominante (o il mouse sinistro), `off` la mano libera.
 * Con le mani libere entrambe lanciano e parano; nella modalità classica la mano libera fa solo lo scudo a pugno.
 */
export type HandSlot = 'main' | 'off';

export type InputEvent =
  | { type: 'cast'; phase: 'begin' | 'release' | 'cancel'; source: InputSource; hand: HandSlot }
  /**
   * gesto riconosciuto (Spinta, Strappo, Alzata, Spazzata, Battito…): lancia l'incantesimo associato.
   * `phase: 'begin'` = inizia a caricarlo (Arco): parte al normale rilascio del grilletto della stessa mano.
   */
  | { type: 'gesture'; id: string; hand: HandSlot; strength: number; phase?: 'begin' }
  /** azione da tastiera dei moduli (vedi `actions` nelle associazioni dei tasti): premuta e rilasciata */
  | { type: 'action'; id: string; phase: 'begin' | 'end' }
  /** scatto (di lato) o scivolata (in avanti): direzione locale, x destra, z avanti */
  | { type: 'dash'; dir: { x: number; z: number } }
  | { type: 'select'; index: number; hand?: HandSlot }
  | { type: 'select-delta'; delta: number }
  | { type: 'wheel'; phase: 'open' | 'update' | 'confirm' | 'cancel'; dir: { x: number; y: number }; hand?: HandSlot }
  | { type: 'reset' }
  | { type: 'teleport' }
  | { type: 'view' }
  | { type: 'pause' }
  | { type: 'mute' }
  | { type: 'debug' }
  | { type: 'record' };

export interface Vec2 {
  x: number;
  y: number;
}

export interface InputFrame {
  /** movimento desiderato nel piano (x destra, z avanti), lunghezza ≤ 1 */
  move: { x: number; z: number };
  sprint: boolean;
  jump: boolean;
  /** rotazione da tasti (−1..1) */
  turn: number;
  /** rotazione della visuale in radianti accumulata in questo frame */
  look: { yaw: number; pitch: number };
  /** punto di mira della mano principale sullo schermo in NDC (−1..1) */
  aim: Vec2;
  aimSource: InputSource;
  /** il grilletto della mano principale è premuto (qualsiasi dispositivo) */
  castHeld: boolean;
  /** mira della mano libera (NDC) quando è visibile e agganciata, altrimenti null */
  offAim: Vec2 | null;
  /** il grilletto della mano libera è premuto (solo se la mano libera lancia incantesimi) */
  offCastHeld: boolean;
  /** scudo alzato (da una o due mani, o tasto destro del mouse) */
  shield: boolean;
  /** la mano principale tiene lo scudo (solo mani) */
  shieldMain: boolean;
  /** la mano libera tiene lo scudo (solo mani) */
  shieldOff: boolean;
  /** dove punta lo scudo (NDC); al centro dello schermo per il mouse, a metà tra le mani se sono due */
  shieldAim: Vec2;
  events: InputEvent[];
}

export function emptyFrame(): InputFrame {
  return {
    move: { x: 0, z: 0 },
    sprint: false,
    jump: false,
    turn: 0,
    look: { yaw: 0, pitch: 0 },
    aim: { x: 0, y: 0 },
    aimSource: 'kbm',
    castHeld: false,
    offAim: null,
    offCastHeld: false,
    shield: false,
    shieldMain: false,
    shieldOff: false,
    shieldAim: { x: 0, y: 0 },
    events: [],
  };
}

/** Riporta un frame allo stato vuoto senza allocare (riuso tra un frame e l'altro). */
export function resetFrame(f: InputFrame): void {
  f.move.x = 0;
  f.move.z = 0;
  f.sprint = false;
  f.jump = false;
  f.turn = 0;
  f.look.yaw = 0;
  f.look.pitch = 0;
  f.aim.x = 0;
  f.aim.y = 0;
  f.aimSource = 'kbm';
  f.castHeld = false;
  f.offAim = null;
  f.offCastHeld = false;
  f.shield = false;
  f.shieldMain = false;
  f.shieldOff = false;
  f.shieldAim.x = 0;
  f.shieldAim.y = 0;
  f.events.length = 0;
}
