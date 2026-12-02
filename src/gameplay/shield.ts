// Scudo del giocatore (spinta del palmo con una o due mani, pugno nella modalità classica, o tasto destro).
// Logica pura, senza grafica:
//  · direzionale: blocca ciò che arriva da davanti (cono attorno a dove punta lo scudo);
//  · stamina: si consuma tenendolo alzato e incassando colpi, si ricarica quando è abbassato;
//  · si rompe a stamina zero e resta inutilizzabile per un po';
//  · parata perfetta: un colpo preso appena dopo averlo alzato non costa stamina;
//  · scudo largo (due mani): protegge quasi tutto intorno ma consuma di più.
import * as THREE from 'three';

export interface ShieldTuning {
  /** stamina persa al secondo tenendolo alzato */
  drainPerS: number;
  /** stamina recuperata al secondo da abbassato */
  regenPerS: number;
  /** attesa prima che la stamina ricominci a salire (s) */
  regenDelayS: number;
  /** durata della rottura (s) */
  breakS: number;
  /** coseno del semi-angolo del cono protetto */
  coneCos: number;
  /** finestra della parata perfetta dopo averlo alzato (s) */
  perfectS: number;
  /** quota di danno ad area che passa comunque */
  splashThrough: number;
  /** costo base di un colpo parato + costo per punto di danno */
  hitCost: number;
  costPerDamage: number;
  /** tempo minimo tra due "colpi di scudo" (spinta all'alzata) */
  bashCooldownS: number;
  /** coseno del semi-angolo dello scudo largo (due mani) */
  wideConeCos: number;
  /** consumo dello scudo largo rispetto al normale */
  wideDrainMul: number;
}

export const DEFAULT_SHIELD: ShieldTuning = {
  drainPerS: 0.11,
  regenPerS: 0.38,
  regenDelayS: 0.5,
  breakS: 2.2,
  coneCos: Math.cos((72 * Math.PI) / 180),
  perfectS: 0.2,
  splashThrough: 0.15,
  hitCost: 0.1,
  costPerDamage: 0.009,
  bashCooldownS: 0.6,
  wideConeCos: Math.cos((118 * Math.PI) / 180),
  wideDrainMul: 1.7,
};

/** Dopo una parata perfetta, per quanti secondi il prossimo lancio è un contrattacco a piena potenza. */
export const RIPOSTE_WINDOW_S = 1.2;

export interface AbsorbResult {
  perfect: boolean;
  broke: boolean;
}

const tmp = new THREE.Vector3();

/** Un attacco che viaggia lungo `travelDir` arriva da davanti a uno scudo rivolto verso `facing` (unitario)? */
export function coneBlocks(facing: THREE.Vector3, travelDir: THREE.Vector3, coneCos: number): boolean {
  const l = travelDir.length();
  if (l < 1e-6) return true;
  return -tmp.copy(travelDir).dot(facing) / l >= coneCos;
}

export class ShieldSystem {
  stamina = 1;
  raised = false;
  /** un Patto vieta lo scudo */
  vowLocked = false;
  /** alzato con due mani: cono molto più largo */
  wide = false;
  /** false in menu, conto alla rovescia, morte */
  enabled = true;
  /** direzione (mondo, unitaria) in cui punta lo scudo */
  readonly facing = new THREE.Vector3(0, 0, -1);
  /** chiamata quando lo scudo viene alzato (per la spinta "colpo di scudo") */
  onBash: (() => void) | null = null;
  /** chiamata quando si rompe */
  onBreak: (() => void) | null = null;

  private time = 0;
  private brokenUntil = 0;
  private raisedAt = -Infinity;
  private loweredAt = -Infinity;
  private lastBash = -Infinity;

  constructor(readonly tuning: ShieldTuning = DEFAULT_SHIELD) {}

  get broken(): boolean {
    return this.time < this.brokenUntil;
  }

  /** 0..1 quanto manca alla fine della rottura (1 = appena rotto). */
  get brokenFraction(): number {
    return this.broken ? (this.brokenUntil - this.time) / this.tuning.breakS : 0;
  }

  /**
   * Passo fisso: `want` = il giocatore vuole lo scudo; `facing` = direzione mondo (non serve normalizzata);
   * `wide` = alzato con due mani.
   */
  fixedUpdate(dt: number, want: boolean, facing: THREE.Vector3 | null, wide = false): void {
    this.time += dt;
    const T = this.tuning;
    if (facing && facing.lengthSq() > 1e-8) this.facing.copy(facing).normalize();
    const can = this.enabled && !this.vowLocked && want && !this.broken && this.stamina > 0;
    if (can && !this.raised) {
      this.raised = true;
      this.raisedAt = this.time;
      if (this.time - this.lastBash > T.bashCooldownS) {
        this.lastBash = this.time;
        this.onBash?.();
      }
    } else if (!can && this.raised) {
      this.raised = false;
      this.loweredAt = this.time;
    }
    this.wide = this.raised && wide;
    if (this.raised) {
      this.stamina = Math.max(0, this.stamina - T.drainPerS * (this.wide ? T.wideDrainMul : 1) * dt);
      if (this.stamina <= 0) this.break();
    } else if (this.time - this.loweredAt > T.regenDelayS && this.time >= this.brokenUntil - T.breakS * 0.5) {
      // da rotto la ricarica parte a metà rottura: quando torna utilizzabile ha già un po' di stamina
      this.stamina = Math.min(1, this.stamina + T.regenPerS * dt);
    }
  }

  /**
   * Lo scudo blocca un attacco che viaggia lungo `travelDir` (dalla sorgente verso il giocatore)?
   * Vero se lo scudo è alzato e l'attacco arriva da davanti.
   */
  blocks(travelDir: THREE.Vector3): boolean {
    if (!this.raised) return false;
    // l'attacco arriva DA -travelDir: confrontalo con dove guarda lo scudo
    return coneBlocks(this.facing, travelDir, this.wide ? this.tuning.wideConeCos : this.tuning.coneCos);
  }

  /** Siamo ancora nella finestra della parata perfetta? */
  inPerfectWindow(): boolean {
    return this.raised && this.time - this.raisedAt <= this.tuning.perfectS;
  }

  /** Incassa un colpo da `damage` punti. Ritorna se è stata una parata perfetta e se lo scudo si è rotto. */
  absorb(damage: number): AbsorbResult {
    const T = this.tuning;
    if (this.time - this.raisedAt <= T.perfectS) return { perfect: true, broke: false };
    this.stamina = Math.max(0, this.stamina - (T.hitCost + damage * T.costPerDamage));
    this.loweredAt = this.time; // incassare blocca la ricarica per un attimo
    if (this.stamina <= 0) {
      this.break();
      return { perfect: false, broke: true };
    }
    return { perfect: false, broke: false };
  }

  private break(): void {
    this.raised = false;
    this.wide = false;
    this.stamina = 0;
    this.brokenUntil = this.time + this.tuning.breakS;
    this.loweredAt = this.time;
    this.onBreak?.();
  }

  reset(): void {
    this.stamina = 1;
    this.raised = false;
    this.wide = false;
    this.brokenUntil = 0;
    this.raisedAt = -Infinity;
    this.loweredAt = -Infinity;
    this.lastBash = -Infinity;
  }
}
