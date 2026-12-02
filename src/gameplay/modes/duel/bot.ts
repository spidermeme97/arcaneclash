// Rivale per l'allenamento: un DuelLink finto che simula un avversario in locale.
// Usa lo stesso protocollo della rete, quindi il duello contro il bot esercita lo stesso codice
// del duello tra due browser.
//
// Comportamento:
//  · si sposta di lato attorno al suo punto, con scarti improvvisi;
//  · prima di lanciare CARICA in modo visibile (bagliore sull'avatar): hai il tempo di alzare lo scudo;
//  · reagisce ai tuoi lanci: a volte schiva di lato, a volte alza lo Scudo (con una sua ricarica);
//  · subisce rinculo e rallentamento come un giocatore;
//  · obbedisce alle regole del nucleo di combattimento: mana, ricariche, stordimento (BotWorld.canCast).
import * as THREE from 'three';
import type { DuelLink, DuelLinkEvents } from '../../../net/link';
import type { GamePayload } from '../../../net/protocol';

export interface BotWorld {
  heightAt(x: number, z: number): number;
  playerCenter(out: THREE.Vector3): THREE.Vector3;
  playerCharging(): number;
  /** regole del nucleo per il mago del bot: true se può lanciare (e in quel caso spende mana e ricarica) */
  canCast?(spellId: string): boolean;
  /** moltiplicatore di velocità dalle aure (rallentato, congelato) */
  speedScale?(): number;
  /** stordito: niente movimento né lanci */
  stunned?(): boolean;
}

type Phase = 'waiting' | 'countdown' | 'fight' | 'roundEnd' | 'matchEnd';

const WARD_COOLDOWN = 6;
const WINDUP = 0.5;

export interface BotSpell {
  id: string;
  weight: number;
  /** carica minima e massima del lancio */
  charge: [number, number];
}

/** Il vecchio trio: fuoco, fulmine, gelo. */
export const DEFAULT_BOT_SPELLS: readonly BotSpell[] = [
  { id: 'fireball', weight: 5, charge: [0.3, 0.9] },
  { id: 'lightning', weight: 3, charge: [0.5, 0.5] },
  { id: 'frost', weight: 2, charge: [0.5, 0.5] },
];

/** Scelta pesata (r in [0,1)). */
export function pickBotSpell(pool: readonly BotSpell[], r: number): BotSpell {
  const list = pool.length ? pool : DEFAULT_BOT_SPELLS;
  let total = 0;
  for (const s of list) total += s.weight;
  let x = r * total;
  for (const s of list) {
    x -= s.weight;
    if (x < 0) return s;
  }
  return list[list.length - 1]!;
}

/** Magie che il bot sa usare: lanci a raggio (il bot non manda un punto mirato), niente canalizzati, auto-lanci o trucchi (Scambio, Chiodi). */
export interface BotSpellInfo {
  id: string;
  castMode: 'instant' | 'charge' | 'channel';
  aim: 'ray' | 'point' | 'self';
  effectTypes: readonly string[];
}
const BOT_SKIP_EFFECTS = new Set(['swap', 'nail', 'recoil', 'stillField', 'ward', 'rewind', 'regrow']);
export function botSpellsFrom(spells: readonly BotSpellInfo[]): BotSpell[] {
  return spells
    .filter((s) => s.castMode !== 'channel' && s.aim === 'ray' && !s.effectTypes.some((t) => BOT_SKIP_EFFECTS.has(t)))
    .map((s) => ({ id: s.id, weight: s.castMode === 'charge' ? 3 : 2, charge: s.castMode === 'charge' ? [0.3, 0.9] : [0.5, 0.5] }));
}

export class BotLink implements DuelLink {
  readonly isBot = true;
  index = 0; // il giocatore è l'host
  events: DuelLinkEvents = {};
  private home: THREE.Vector3;
  private pos: THREE.Vector3;
  private yaw = 0;
  private t = 0;
  private nextCast = 2.5;
  private sendAcc = 0;
  /** Santuario: una volta per round, dopo un po' di scambi (o per rispondere al tuo) */
  private domainUsed = false;
  private fightT = 0;
  private phase: Phase = 'waiting';
  private wardUntil = 0;
  private wardReadyAt = 0;
  private wardId: string | null = null;
  private n = 0;
  private started = false;
  /** spostamento laterale corrente attorno a casa e sua velocità */
  private strafe = 0;
  private strafeV = 0;
  private strafeTarget = 0;
  private nextStrafe = 1;
  private knockV = new THREE.Vector3();
  private slowUntil = 0;
  /** carica visibile prima del lancio */
  private windup: { spell: string; charge: number; t: number } | null = null;
  private target = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(
    private world: BotWorld,
    spawn: [number, number],
    private difficulty = 0.5,
    /** magie del bot (il suo grimorio): id, peso nella scelta, carica */
    private pool: readonly BotSpell[] = DEFAULT_BOT_SPELLS,
  ) {
    this.home = new THREE.Vector3(spawn[0], world.heightAt(spawn[0], spawn[1]), spawn[1]);
    this.pos = this.home.clone();
  }

  /** Il bot riceve ciò che il giocatore manda: fasi della partita e i suoi lanci (per reagire). */
  send(p: GamePayload): void {
    if (p.k === 'match') {
      this.phase = p.phase;
      if (p.phase === 'countdown') {
        this.pos.copy(this.home);
        this.strafe = this.strafeV = 0;
        this.knockV.set(0, 0, 0);
        this.windup = null;
        this.nextCast = 1.5 + Math.random();
        this.domainUsed = false;
        this.fightT = 0;
      }
    } else if (p.k === 'cast' && this.phase === 'fight') {
      this.react(p.m.charge);
    } else if (p.k === 'dom' && p.a === 'open' && this.phase === 'fight' && !this.domainUsed && Math.random() < 0.35 + 0.4 * this.difficulty) {
      // risponde al tuo Santuario con il suo: scontro
      this.openDomain();
    }
  }

  /** Spostato di colpo (Scambio): i piedi vanno a terra sotto `center`. */
  warp(center: THREE.Vector3): void {
    this.pos.set(center.x, this.world.heightAt(center.x, center.z), center.z);
  }

  /** Rinculo (m/s) e rallentamento (s) subiti. */
  knock(v: THREE.Vector3, slowSeconds: number): void {
    this.knockV.x += v.x;
    this.knockV.z += v.z;
    if (slowSeconds > 0) this.slowUntil = Math.max(this.slowUntil, this.t + slowSeconds);
    // colpito mentre carica: a volte perde il lancio
    if (this.windup && v.lengthSq() > 4 && Math.random() < 0.5) this.windup = null;
  }

  close(): void {
    this.events = {};
  }

  private emit(p: GamePayload): void {
    this.events.onPayload?.(p);
  }

  private openDomain(): void {
    if (this.domainUsed || this.world.stunned?.()) return;
    this.domainUsed = true;
    this.emit({ k: 'dom', a: 'open', p: [this.pos.x, this.pos.y, this.pos.z] });
  }

  /** Reazione a un lancio del giocatore: schivata laterale o Scudo. */
  private react(charge: number): void {
    const d = this.difficulty;
    if (Math.random() > 0.25 + 0.5 * d) return;
    if (!this.wardId && this.t >= this.wardReadyAt && charge > 0.45 && Math.random() < 0.55 && !this.world.stunned?.() && (this.world.canCast?.('ward') ?? true)) {
      this.wardId = this.cast('ward', this.world.playerCenter(this.target), 1);
      this.wardUntil = this.t + 1.3;
      this.wardReadyAt = this.t + WARD_COOLDOWN;
      return;
    }
    // schivata: scarto laterale deciso
    this.strafeTarget = THREE.MathUtils.clamp(this.strafe + (Math.random() < 0.5 ? -1 : 1) * (2.5 + 2 * d), -4.5, 4.5);
    this.strafeV += Math.sign(this.strafeTarget - this.strafe) * (5 + 4 * d);
  }

  update(dt: number): void {
    if (!this.started) {
      this.started = true;
      this.events.onRoom?.('BOT', 0);
      this.events.onPeerJoined?.();
      this.emit({ k: 'hello', name: 'Rivale', version: 1 });
    }
    this.t += dt;
    const target = this.world.playerCenter(this.target);

    if (this.phase === 'fight') {
      this.fightT += dt;
      // dopo 25 s di round, se sei vicino, prima o poi apre il suo Santuario
      const near = this.pos.distanceTo(target) < 11;
      if (!this.domainUsed && this.fightT > 25 && near && Math.random() < dt * (0.05 + 0.1 * this.difficulty)) this.openDomain();
    }
    if (this.phase === 'fight' || this.phase === 'waiting') {
      // scarti laterali: ogni tanto sceglie un nuovo punto e ci va con una molla smorzata
      this.nextStrafe -= dt;
      if (this.nextStrafe <= 0) {
        this.nextStrafe = 0.8 + Math.random() * 1.6;
        this.strafeTarget = (Math.random() * 2 - 1) * 3.5;
      }
      const slow = (this.t < this.slowUntil ? 0.4 : 1) * (this.world.speedScale?.() ?? 1);
      this.strafeV += ((this.strafeTarget - this.strafe) * 9 - this.strafeV * 5) * dt;
      this.strafe += this.strafeV * dt * slow;
      // asse laterale rispetto al giocatore
      const fx = target.x - this.home.x;
      const fz = target.z - this.home.z;
      const fl = Math.hypot(fx, fz) || 1;
      const sx = -fz / fl;
      const sz = fx / fl;
      this.home.x += this.knockV.x * dt;
      this.home.z += this.knockV.z * dt;
      this.knockV.multiplyScalar(Math.exp(-4 * dt));
      const x = this.home.x + sx * this.strafe;
      const z = this.home.z + sz * this.strafe;
      this.pos.set(x, this.world.heightAt(x, z), z);
    }
    this.yaw = Math.atan2(-(target.x - this.pos.x), -(target.z - this.pos.z));

    const ch = this.windup ? Math.min(1, this.windup.t / WINDUP) * Math.max(0.4, this.windup.charge) : 0;
    this.sendAcc += dt;
    if (this.sendAcc > 0.05) {
      this.sendAcc = 0;
      this.emit({ k: 'ps', p: [this.pos.x, this.pos.y, this.pos.z], yaw: this.yaw, pitch: 0, ch, w: this.t < this.wardUntil });
    }
    if (this.wardId && this.t > this.wardUntil) {
      this.emit({ k: 'rel', id: this.wardId });
      this.wardId = null;
    }
    if (this.phase !== 'fight') {
      this.windup = null;
      return;
    }

    // stordito: perde la carica e non lancia
    if (this.world.stunned?.()) {
      this.windup = null;
      return;
    }
    if (this.windup) {
      this.windup.t += dt;
      if (this.windup.t >= WINDUP) {
        // le regole (mana, ricarica) si controllano al lancio, come per il giocatore
        if (this.world.canCast?.(this.windup.spell) ?? true) this.cast(this.windup.spell, target, this.windup.charge);
        else this.nextCast = Math.min(this.nextCast, 0.6);
        this.windup = null;
      }
      return;
    }
    this.nextCast -= dt;
    if (this.nextCast <= 0 && !this.wardId) {
      const pick = pickBotSpell(this.pool, Math.random());
      this.windup = { spell: pick.id, charge: pick.charge[0] + Math.random() * (pick.charge[1] - pick.charge[0]), t: 0 };
      this.nextCast = 1.3 + Math.random() * (2.4 - this.difficulty);
    }
  }

  private cast(spellId: string, target: THREE.Vector3, charge: number): string {
    const origin = this.tmp.copy(this.pos);
    origin.y += 1.7;
    // errore di mira: più grande a bassa difficoltà
    const err = (1 - this.difficulty) * 2.2;
    const ax = target.x + (Math.random() - 0.5) * err;
    const ay = target.y + (Math.random() - 0.3) * err * 0.5;
    const az = target.z + (Math.random() - 0.5) * err;
    const dx = ax - origin.x;
    const dy = ay - origin.y;
    const dz = az - origin.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    const castId = `bot-${++this.n}`;
    this.emit({
      k: 'cast',
      m: { castId, spellId, casterId: 'p1', charge, origin: [origin.x, origin.y, origin.z], dir: [dx / l, dy / l, dz / l], point: null },
    });
    return castId;
  }
}
