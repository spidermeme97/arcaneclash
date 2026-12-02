// Regole della partita "tutti contro tutti": chi è in sala, chi combatte, chi è caduto, round e punti.
// Pura e deterministica (la fa girare solo l'host; gli ospiti ricevono lo stato): si testa senza rete.
// Le vite le decide la vittima (come nel duello): qui arrivano già calcolate con setHp.
import { FFA_RULES, MAX_HP, type FfaRules } from './rules';

export type FfaPhase = 'waiting' | 'countdown' | 'fight' | 'roundEnd' | 'matchEnd';

export interface FfaSnapshot {
  phase: FfaPhase;
  round: number;
  /** vita per posto; null = posto vuoto o fuori da questo round (spettatore) */
  hp: Array<number | null>;
  alive: boolean[];
  score: number[];
  /** secondi passati nella fase */
  t: number;
  /** vincitore dell'ultimo round o della partita, -1 = nessuno (pareggio) */
  winner: number;
}

export class FfaMatch {
  phase: FfaPhase = 'waiting';
  /** secondi nella fase corrente */
  t = 0;
  round = 1;
  winner = -1;
  /** in sala */
  readonly present: boolean[];
  /** in gioco in questo round (chi arriva a round iniziato guarda fino al prossimo) */
  readonly inRound: boolean[];
  readonly alive: boolean[];
  readonly hp: number[];
  readonly score: number[];
  /** secondi alla partenza automatica in sala; -1 = non si parte (troppo pochi) */
  lobbyT = -1;

  constructor(readonly seats: number, readonly rules: FfaRules = FFA_RULES) {
    this.present = Array.from({ length: seats }, () => false);
    this.inRound = Array.from({ length: seats }, () => false);
    this.alive = Array.from({ length: seats }, () => false);
    this.hp = Array.from({ length: seats }, () => MAX_HP);
    this.score = Array.from({ length: seats }, () => 0);
  }

  private count(a: readonly boolean[]): number {
    let n = 0;
    for (const v of a) if (v) n++;
    return n;
  }

  get players(): number {
    return this.count(this.present);
  }

  get aliveCount(): number {
    return this.count(this.alive);
  }

  private valid(seat: number): boolean {
    return Number.isInteger(seat) && seat >= 0 && seat < this.seats;
  }

  join(seat: number): void {
    if (!this.valid(seat) || this.present[seat]) return;
    this.present[seat] = true;
    this.score[seat] = 0;
    this.hp[seat] = MAX_HP;
    if (this.phase === 'waiting') this.armLobby();
  }

  leave(seat: number): void {
    if (!this.valid(seat) || !this.present[seat]) return;
    this.present[seat] = false;
    this.inRound[seat] = false;
    this.alive[seat] = false;
    this.score[seat] = 0;
    if (this.phase === 'waiting') this.armLobby();
  }

  /** In sala: il conto alla rovescia riparte a ogni arrivo; a stanza piena si parte subito. */
  private armLobby(): void {
    const n = this.players;
    if (n < this.rules.minPlayers) this.lobbyT = -1;
    else if (n >= this.seats) this.lobbyT = 0;
    else this.lobbyT = this.rules.lobbyS;
  }

  /** L'host vuole partire senza aspettare. */
  startNow(): boolean {
    if (this.phase !== 'waiting' || this.players < this.rules.minPlayers) return false;
    this.beginRound();
    return true;
  }

  /** Vita di un mago (dal suo client). A zero è fuori dal round. */
  setHp(seat: number, hp: number): void {
    if (!this.valid(seat) || !this.inRound[seat]) return;
    this.hp[seat] = Math.max(0, Math.min(MAX_HP, hp));
    if (this.hp[seat]! <= 0 && this.phase === 'fight') this.alive[seat] = false;
  }

  rematch(): boolean {
    if (this.phase !== 'matchEnd') return false;
    this.score.fill(0);
    this.round = 1;
    this.winner = -1;
    if (this.players >= this.rules.minPlayers) this.beginRound();
    else this.enter('waiting');
    return true;
  }

  private enter(phase: FfaPhase): void {
    this.phase = phase;
    this.t = 0;
    if (phase === 'waiting') {
      this.inRound.fill(false);
      this.alive.fill(false);
      this.armLobby();
    }
  }

  private beginRound(): void {
    for (let i = 0; i < this.seats; i++) {
      this.inRound[i] = this.present[i]!;
      this.alive[i] = this.present[i]!;
      this.hp[i] = MAX_HP;
    }
    this.winner = -1;
    this.enter('countdown');
  }

  private endRound(winner: number): void {
    this.winner = winner;
    if (winner >= 0) this.score[winner]!++;
    this.enter(winner >= 0 && this.score[winner]! >= this.rules.roundsToWin ? 'matchEnd' : 'roundEnd');
  }

  /** Allo scadere del tempo vince chi ha più vita (pari = nessuno). */
  private bestAlive(): number {
    let best = -1;
    let tie = false;
    for (let i = 0; i < this.seats; i++) {
      if (!this.alive[i]) continue;
      if (best < 0 || this.hp[i]! > this.hp[best]!) {
        best = i;
        tie = false;
      } else if (this.hp[i] === this.hp[best]) tie = true;
    }
    return tie ? -1 : best;
  }

  /** Avanza il tempo; true se la fase è cambiata. */
  tick(dt: number): boolean {
    const before = this.phase;
    this.t += dt;
    const r = this.rules;
    switch (this.phase) {
      case 'waiting':
        if (this.lobbyT >= 0) {
          this.lobbyT = Math.max(0, this.lobbyT - dt);
          if (this.lobbyT === 0 && this.players >= r.minPlayers) this.beginRound();
        }
        break;
      case 'countdown':
        if (this.aliveCount < r.minPlayers) this.enter('waiting');
        else if (this.t >= r.countdownS) this.enter('fight');
        break;
      case 'fight': {
        const n = this.aliveCount;
        if (n <= 1) this.endRound(n === 1 ? this.alive.indexOf(true) : -1);
        else if (this.t >= r.roundS) this.endRound(this.bestAlive());
        break;
      }
      case 'roundEnd':
        if (this.t >= r.roundEndS) {
          if (this.players >= r.minPlayers) {
            this.round++;
            this.beginRound();
          } else this.enter('waiting');
        }
        break;
      case 'matchEnd':
        break;
    }
    return this.phase !== before;
  }

  snapshot(): FfaSnapshot {
    return {
      phase: this.phase,
      round: this.round,
      hp: this.hp.map((v, i) => (this.inRound[i] ? Math.round(v * 10) / 10 : null)),
      alive: [...this.alive],
      score: [...this.score],
      t: this.t,
      winner: this.winner,
    };
  }
}
