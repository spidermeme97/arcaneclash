// Servizio del Santuario (S.domains): il ponte tra le regole pure (src/combat/domain.ts) e il gioco.
//  · Risonanza: ascolta gli eventi 'combat' (danno inflitto e subito).
//  · Colpo garantito: ascolta 'spell.cast'; durante il santuario di X ogni lancio di X colpisce tutti i bersagli
//    ostili dentro la zona (danno base × potenza del lancio), anche se l'incantesimo li manca.
//  · Esaurimento: aura `silence` sul combattente del proprietario. Cerchio Minimo: aura `slow`.
//  · Input del giocatore locale: azioni `domain` (X) e `minimal-circle` (Z), gesti `domain` e `minimal-circle`.
// Funziona per il giocatore 'local' e per qualsiasi altro mago (nemici, bot) che chiami tryActivate/tryMinimalCircle.
import * as THREE from 'three';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { FrameContext } from '../../kernel/loop';
import {
  type CircleDenied,
  type CombatEvent,
  type DomainClash,
  type DomainDenied,
  type DomainEvent,
  type DomainState,
  activateCircle,
  activateDomain,
  applyBurnout,
  checkCircle,
  checkDomain,
  circleSlowAura,
  clashCast,
  clashDamage,
  clashShare,
  collapseOnDeath,
  createDomainState,
  gainResonance,
  inDomain,
  shieldedFromSureHit,
  stepDomains,
  sureHitDamage,
  takeSureHit,
} from '../../combat';
import type { Hit } from '../targets';
import { t, type I18nKey } from '../../systems/ui/i18n';
import { DomainView } from './view';

export type DomainTry<R extends string> = { ok: true } | { ok: false; reason: R };

/** Punto nel mondo (anche un THREE.Vector3 va bene). */
export interface DomainPoint {
  x: number;
  y: number;
  z: number;
}

const OK = { ok: true } as const;
/** colori dei maghi senza un colore assegnato (scelti dall'id, sempre uguali) */
const PALETTE = ['#ff6a5c', '#c77dff', '#ffd166', '#5ce1a4', '#ff8fd0'];
const LOCAL_COLOR = '#7fd6ff';
/** i due palmi riconosciuti a pochi istanti di distanza sono UN solo segno */
const GESTURE_DEDUP_S = 1;
const NO_PUSH = new THREE.Vector3();

const tmp = new THREE.Vector3();
const top = new THREE.Vector3();

export class DomainSystem {
  /** maghi seguiti, nell'ordine in cui sono comparsi (l'ordine conta: scontri deterministici) */
  private states: DomainState[] = [];
  private byId = new Map<string, DomainState>();
  private clashes: DomainClash[] = [];
  private out: DomainEvent[] = [];
  private colors = new Map<string, string>();
  private listeners: Array<(e: DomainEvent) => void> = [];
  private view: DomainView | null = null;
  private castCounter = 0;
  private realTime = 0;
  private lastDomainGesture = -Infinity;
  private lastCircleGesture = -Infinity;
  /** scorciatoie del HUD: tocca il DOM solo quando cambia */
  private meterLabel: I18nKey | null = null;
  private meterTagged = false;
  private combatSink: CombatEvent[] = [];

  /**
   * Chi è ostile a chi per il colpo garantito. Di base tutti tranne il proprietario stesso
   * (sandbox: creature e manichini; duello: l'avversario). I moduli possono sostituirla (squadre).
   */
  hostile: (ownerId: string, targetId: string) => boolean = (a, b) => a !== b;

  constructor(private game: GameContext) {
    game.events.on('combat', (e) => this.onCombat(e));
    game.events.on('spell.cast', (e) => this.onCast(e.casterId, e.spellId, e.castId ?? null));
    game.events.on('mode.changed', () => this.clear());
  }

  // ───────── API ─────────

  /**
   * Prova ad aprire il Santuario di `casterId` centrato in `center` (di solito i piedi del mago).
   * Serve la Risonanza piena, niente esaurimento, né storditi né silenziati.
   */
  tryActivate(casterId: string, center: DomainPoint): DomainTry<DomainDenied> {
    const st = this.ensure(casterId);
    const reason = checkDomain(st, this.game.services.get(S.combat).get(casterId) ?? null);
    if (reason) return { ok: false, reason };
    activateDomain(st, center.x, center.y, center.z, this.out);
    this.flush();
    return OK;
  }

  /**
   * Specchio di un mago remoto (duello): apre il suo Santuario dove l'ha aperto lui, anche se qui la sua
   * Risonanza non risulta piena (la decide il suo client, come i lanci).
   */
  mirrorActivate(casterId: string, center: DomainPoint): void {
    const st = this.ensure(casterId);
    if (st.phase === 'active') return;
    st.resonance = 1;
    if (st.phase === 'burnout') st.phase = 'idle';
    activateDomain(st, center.x, center.y, center.z, this.out);
    this.flush();
  }

  /** Specchio del Cerchio Minimo di un mago remoto. */
  mirrorCircle(casterId: string): void {
    const st = this.ensure(casterId);
    st.circleCooldown = 0;
    st.circleTimer = 0;
    this.tryMinimalCircle(casterId);
  }

  /** Risonanza da un colpo che questo client non vede come evento (duello, lato ospite). */
  credit(casterId: string, kind: 'dealt' | 'taken', amount: number): void {
    if (!(amount > 0)) return;
    gainResonance(this.ensure(casterId), kind, amount, this.out);
    this.flush();
  }

  /** Prova ad aprire il Cerchio Minimo attorno a `casterId` (a tempo, con ricarica; rallenta molto). */
  tryMinimalCircle(casterId: string): DomainTry<CircleDenied> {
    const st = this.ensure(casterId);
    const reason = checkCircle(st, this.game.services.get(S.combat).get(casterId) ?? null);
    if (reason) return { ok: false, reason };
    if (!this.positionOf(casterId, tmp)) return { ok: false, reason: 'dead' };
    activateCircle(st, tmp.x, tmp.y, tmp.z, this.out);
    this.flush();
    return OK;
  }

  /**
   * Il santuario attivo che contiene `point` (il primo aperto, se più zone si sovrappongono), o null.
   * Campi utili: `id` (proprietario), `cx/cy/cz` e `radius` (zona), `timer` (secondi rimasti),
   * `clash` (non null durante uno scontro: il colpo garantito è sospeso).
   */
  activeAt(point: DomainPoint): Readonly<DomainState> | null {
    for (const st of this.states) if (inDomain(st, point.x, point.y, point.z)) return st;
    return null;
  }

  /** Stato di un mago (null se non è mai stato seguito). */
  stateOf(id: string): Readonly<DomainState> | null {
    return this.byId.get(id) ?? null;
  }

  /** Risonanza 0..1 di un mago. */
  resonance(id: string): number {
    return this.byId.get(id)?.resonance ?? 0;
  }

  /** Colore della cupola di un mago (CSS). */
  setColor(id: string, color: string): void {
    this.colors.set(id, color);
  }

  colorOf(id: string): string {
    const c = this.colors.get(id);
    if (c) return c;
    if (id === this.game.services.get(S.spells).casterId) return LOCAL_COLOR;
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return PALETTE[Math.abs(h) % PALETTE.length]!;
  }

  /** Ascolta gli eventi del santuario (attivato, finito, scontro...). Ritorna la funzione per smettere. */
  listen(fn: (e: DomainEvent) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((f) => f !== fn);
    };
  }

  /** Comincia a seguire un mago (lo fanno da sé tryActivate, i lanci e il giocatore locale). */
  ensure(id: string): DomainState {
    let st = this.byId.get(id);
    if (!st) {
      st = createDomainState(id);
      this.byId.set(id, st);
      this.states.push(st);
    }
    return st;
  }

  clear(): void {
    this.states.length = 0;
    this.byId.clear();
    this.clashes.length = 0;
    this.out.length = 0;
    this.view?.clear();
  }

  // ───────── ciclo ─────────

  fixedUpdate(dt: number): void {
    // il Cerchio Minimo segue chi lo usa
    for (const st of this.states) {
      if (st.circleTimer > 0 && this.positionOf(st.id, tmp)) {
        st.circleX = tmp.x;
        st.circleY = tmp.y;
        st.circleZ = tmp.z;
      }
    }
    stepDomains(this.states, this.clashes, dt, this.out);
    this.flush();
  }

  update(ctx: FrameContext): void {
    this.realTime += ctx.realDt;
    const s = this.game.services;
    const player = s.get(S.player);
    const input = s.get(S.input);
    const spells = s.get(S.spells);
    const local = spells.casterId;
    if (player.spawned) this.ensure(local);
    if (player.spawned && input.gameplayEnabled) this.handleInput(local);
    this.updateMeter(local, player.spawned && s.get(S.modes).current?.id !== 'menu');
    this.updateZoneLook();
    this.getView().update(ctx.dt, this.states, (id) => this.colorOf(id), clashShare);
  }

  /** Dentro un Santuario attivo la scena vira verso il colore del suo mago (il più vicino se più d'uno). */
  private updateZoneLook(): void {
    const render = this.game.services.tryGet(S.render);
    if (!render?.setZone) return;
    const cam = render.camera?.position;
    if (!cam) return;
    let best: DomainState | null = null;
    let bestD = Infinity;
    for (const st of this.states) {
      if (!inDomain(st, cam.x, cam.y, cam.z)) continue;
      const d = (cam.x - st.cx) ** 2 + (cam.z - st.cz) ** 2;
      if (d < bestD) {
        bestD = d;
        best = st;
      }
    }
    if (best) {
      // durante lo scontro il viraggio pulsa: due volontà che si contendono la scena
      const amt = best.clash ? 0.6 + 0.25 * Math.sin(this.realTime * 9) : 0.85;
      render.setZone(amt, this.colorOf(best.id));
    } else {
      render.setZone(0);
    }
  }

  private handleInput(local: string): void {
    const s = this.game.services;
    for (const e of s.get(S.input).frame.events) {
      if (e.type === 'action' && e.phase === 'begin') {
        if (e.id === 'domain') this.activateLocal(local);
        else if (e.id === 'minimal-circle') this.circleLocal(local);
      } else if (e.type === 'gesture') {
        // il segno a due mani arriva da entrambe le mani: conta una volta sola
        if (e.id === 'domain' && this.realTime - this.lastDomainGesture > GESTURE_DEDUP_S) {
          this.lastDomainGesture = this.realTime;
          this.activateLocal(local);
        } else if (e.id === 'minimal-circle' && this.realTime - this.lastCircleGesture > GESTURE_DEDUP_S) {
          this.lastCircleGesture = this.realTime;
          this.circleLocal(local);
        }
      }
    }
  }

  private activateLocal(local: string): void {
    const r = this.tryActivate(local, this.game.services.get(S.player).position);
    if (!r.ok) {
      const key: I18nKey =
        r.reason === 'resonance' ? 'domain.denied.resonance'
        : r.reason === 'burnout' ? 'domain.denied.burnout'
        : r.reason === 'active' ? 'domain.denied.active'
        : 'domain.denied.blocked';
      this.game.services.get(S.hud).message(t(key), 900);
      this.game.services.get(S.audio).play('ui-tick', { volume: 0.5, pitch: 0.7 });
    }
  }

  private circleLocal(local: string): void {
    const r = this.tryMinimalCircle(local);
    if (r.ok || r.reason === 'active') return;
    const st = this.byId.get(local);
    const msg = r.reason === 'cooldown' && st ? t('circle.cooldown', { s: Math.ceil(st.circleCooldown) }) : t('domain.denied.blocked');
    this.game.services.get(S.hud).message(msg, 900);
  }

  // ───────── eventi del gioco ─────────

  private onCombat(e: CombatEvent): void {
    if (e.type === 'damage') {
      if (!(e.amount > 0) || e.sourceId === e.targetId) return;
      // il giocatore locale è sempre seguito (anche prima del suo primo lancio)
      const local = this.game.services.get(S.spells).casterId;
      if (e.targetId === local || e.sourceId === local) this.ensure(local);
      const src = this.byId.get(e.sourceId);
      const dst = this.byId.get(e.targetId);
      if (src) gainResonance(src, 'dealt', e.amount, this.out);
      if (dst) gainResonance(dst, 'taken', e.amount, this.out);
      if (src && dst) clashDamage(src, dst, e.amount);
      this.flush();
    } else if (e.type === 'death') {
      const st = this.byId.get(e.targetId);
      if (!st) return;
      collapseOnDeath(st, this.clashes, this.out);
      this.flush();
    }
  }

  private onCast(casterId: string, spellId: string, castId: string | null): void {
    const st = this.ensure(casterId);
    if (st.phase !== 'active') return;
    const s = this.game.services;
    const power = castId ? s.get(S.combat).powerOf(castId) : 1;
    if (st.clash) {
      clashCast(st, power);
      return;
    }
    if (!takeSureHit(st)) return;
    const damage = sureHitDamage(power);
    if (damage <= 0) return;
    const targets = s.get(S.targets);
    const vfx = s.get(S.vfx);
    const color = this.colorOf(st.id);
    const id = `${castId ?? `${casterId}-${spellId}`}:santuario-${++this.castCounter}`;
    top.set(st.cx, st.cy + st.radius * 0.85, st.cz);
    for (const target of targets.list()) {
      if (target.id === st.id || !this.hostile(st.id, target.id)) continue;
      target.center(tmp);
      if (!inDomain(st, tmp.x, tmp.y, tmp.z) || shieldedFromSureHit(this.states, tmp.x, tmp.y, tmp.z)) continue;
      // il colpo garantito ignora scudi e schivate: niente segmentHit, si colpisce direttamente
      const hit: Hit = { castId: id, spellId: 'domain', casterId: st.id, damage, knockback: NO_PUSH, slowSeconds: 0, point: tmp.clone(), charge: 1 };
      targets.apply(target, hit);
      vfx.bolt(top, tmp, color, 1);
      vfx.burst('ward-hit', tmp, { color, count: 0.8 });
    }
  }

  // ───────── eventi del santuario ─────────

  private flush(): void {
    if (this.out.length === 0) return;
    const evs = this.out.splice(0, this.out.length);
    for (const e of evs) {
      this.react(e);
      for (const l of this.listeners) l(e);
    }
  }

  private react(e: DomainEvent): void {
    const s = this.game.services;
    const local = s.get(S.spells).casterId;
    const hud = s.get(S.hud);
    const audio = s.get(S.audio);
    const vfx = s.get(S.vfx);
    const combat = s.get(S.combat);
    switch (e.type) {
      case 'domain.ready':
        if (e.id === local) {
          hud.message(t('domain.ready'), 1400);
          audio.play('ui-confirm', { volume: 0.6, pitch: 1.3 });
        }
        break;
      case 'domain.activated': {
        const st = this.byId.get(e.id);
        if (!st) break;
        tmp.set(st.cx, st.cy, st.cz);
        const color = this.colorOf(e.id);
        vfx.shockwave(tmp, st.radius, color, 0.8);
        const render = s.get(S.render);
        render.distort(tmp, st.radius, 1.2, 0.8);
        if (!this.game.settings?.get().reduceFlashes) render.impact(3, color);
        vfx.flashLight(tmp.setY(st.cy + 2), color, 6, st.radius * 2, 0.6);
        audio.play('domain-open', { position: tmp, volume: 1 });
        if (e.id === local) s.get(S.player).addTrauma(0.35);
        hud.message(e.id === local ? t('domain.activated') : t('domain.enemy'), 1200);
        break;
      }
      case 'domain.ended': {
        const st = this.byId.get(e.id);
        if (st) {
          this.getView().collapse(st, this.colorOf(e.id));
          tmp.set(st.cx, st.cy + 1, st.cz);
          audio.play('domain-break', { position: tmp, volume: 0.9 });
        }
        const c = combat.get(e.id);
        if (c && e.burnout > 0) {
          // esaurimento: silenzio senza ritorni decrescenti; gli eventi vanno sul bus come quelli del nucleo
          applyBurnout(c, e.burnout, combat.time, this.combatSink);
          const evs = this.combatSink.splice(0, this.combatSink.length);
          for (const ce of evs) this.game.events.emit('combat', ce);
        }
        if (e.id === local && e.reason !== 'death') hud.message(t(e.reason === 'clash-lost' ? 'domain.lost' : 'domain.ended'), 1400);
        break;
      }
      case 'domain.recovered':
        if (e.id === local) hud.message(t('domain.recovered'), 900);
        break;
      case 'clash.started':
        if (e.a === local || e.b === local) {
          hud.message(t('domain.clash'), 1600);
          audio.play('domain-clash', { volume: 0.8 });
        }
        break;
      case 'clash.resolved':
        if (e.winner === local) hud.message(t('domain.won'), 1400);
        break;
      case 'circle.started':
        combat.applyAura(e.id, circleSlowAura(), e.id, 'minimal-circle');
        if (this.positionOf(e.id, tmp)) audio.play('ward', { position: tmp, volume: 0.7, pitch: 0.8 });
        if (e.id === local) hud.message(t('circle.on'), 900);
        break;
      case 'circle.ended':
        break;
    }
  }

  // ───────── utilità ─────────

  /** Centro del corpo di un mago: il giocatore locale o un bersaglio registrato. */
  private positionOf(id: string, out: THREE.Vector3): boolean {
    const s = this.game.services;
    const player = s.get(S.player);
    if (id === s.get(S.spells).casterId && player.spawned) {
      player.center(out);
      return true;
    }
    const target = s.get(S.targets).get(id);
    if (!target) return false;
    target.center(out);
    return true;
  }

  private getView(): DomainView {
    if (!this.view) {
      this.view = new DomainView();
      this.game.services.get(S.render).scene.add(this.view.group);
    }
    return this.view;
  }

  private updateMeter(local: string, visible: boolean): void {
    const hud = this.game.services.get(S.hud);
    const meter = hud.meters.get('resonance', { label: t('domain.meter'), color: '#b98cff', order: 30, icon: 'm-resonance' });
    if (!this.meterTagged) {
      this.meterTagged = true;
      meter.el.classList.add('meter-resonance');
    }
    const st = this.byId.get(local);
    meter.show(visible && !!st);
    if (!visible || !st) return;
    let label: I18nKey = 'domain.meter';
    if (st.phase === 'active') {
      if (st.clash) {
        label = 'domain.meter.clash';
        meter.set({ value: clashShare(st), text: `${Math.round(clashShare(st) * 100)}%`, pulse: true });
      } else {
        meter.set({ value: st.resonance, text: `${Math.ceil(st.timer)} s`, pulse: false });
      }
    } else if (st.phase === 'burnout') {
      label = 'domain.meter.burnout';
      meter.set({ value: 1 - st.timer / Math.max(0.001, st.phaseLength), text: `${Math.ceil(st.timer)} s`, dim: true });
    } else {
      const full = st.resonance >= 1;
      meter.set({ value: st.resonance, text: full ? t('domain.meter.ready') : `${Math.floor(st.resonance * 100)}%`, pulse: full });
    }
    if (label !== this.meterLabel) {
      this.meterLabel = label;
      meter.setLabel(t(label));
    }
  }
}

