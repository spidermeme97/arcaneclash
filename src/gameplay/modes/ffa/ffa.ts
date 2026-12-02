// Tutti contro tutti online: fino a PARTY_SEATS maghi nella stessa stanza, con un codice.
// Vince il round l'ultimo in piedi; vince la partita chi arriva per primo a FFA_RULES.roundsToWin.
//
// Autorità (come nel duello): l'host (posto 0) fa girare FfaMatch (sala, fasi, chi è fuori, punti)
// e manda lo stato a tutti ('fm'); ogni client decide se È STATO colpito e manda all'host il danno
// subito ('hit'). Chi arriva a round iniziato guarda e gioca dal round dopo.
// La rete (stella, server o collegamento diretto) sta in src/net/party.ts.
import * as THREE from 'three';
import type { GameContext } from '../../../game/context';
import { S } from '../../../game/context';
import type { GameMode } from '../modes';
import type { FrameContext } from '../../../kernel/loop';
import { connectParty, type PartyLink } from '../../../net/party';
import { PROTOCOL_VERSION, type FfaMatchPayload, type GamePayload } from '../../../net/protocol';
import type { MaterialLibrary } from '../../../adapters/render/materials';
import type { Hit } from '../../targets';
import { DEFAULT_SHIELD } from '../../shield';
import { hitstop } from '../../hitstop';
import { t } from '../../../systems/ui/i18n';
import { log } from '../../../kernel/log';
import { DUEL_RULES, DEFAULT_RULES, FFA_RULES, MAX_HP } from '../../../combat/rules';
import { FfaMatch, type FfaPhase, type FfaSnapshot } from '../../../combat/ffa';
import type { CombatEvent } from '../../../combat/types';
import type { DuelHud } from '../../../systems/ui/hud';
import { placeMarker, type MarkerPlace } from '../../../systems/ui/offscreen';
import { EnemyMarkers, PartyBoard, type BoardRow } from '../../../systems/ui/partyBoard';
import type { DuelUi } from '../duel/duel';
import { RemoteMage } from './remoteMage';

export interface FfaParams {
  kind: 'create' | 'join';
  code?: string;
}

/** raggio del cerchio dei punti di partenza (come i due punti del duello) */
const SPAWN_RADIUS = 14;

/** Punto di partenza di un posto: in cerchio, rivolti verso il centro. */
export function ffaSpawn(seat: number, seats: number): { x: number; z: number; yaw: number } {
  const a = (seat / Math.max(1, seats)) * Math.PI * 2;
  const x = Math.sin(a) * SPAWN_RADIUS;
  const z = Math.cos(a) * SPAWN_RADIUS;
  return { x, z, yaw: Math.atan2(x, z) };
}

export class FfaMode implements GameMode {
  readonly id = 'ffa';
  private link: PartyLink | null = null;
  /** solo host */
  private match: FfaMatch | null = null;
  /** stato della partita come lo vede questo client */
  private view: FfaSnapshot = emptyView();
  private me = -1;
  private seats = 0;
  private code = '';
  private remotes = new Map<number, RemoteMage>();
  private sendAcc = 0;
  private broadcastAcc = 0;
  private hitSeq = 0;
  private lastCountdownShown = -1;
  private lastLobbyShown = -1;
  private wasAlive = false;
  private offCombat: (() => void) | null = null;
  private offDomains: (() => void) | null = null;
  private offTarget: (() => void) | null = null;
  private board: PartyBoard | null = null;
  private markers: EnemyMarkers | null = null;
  private focus = -1;
  private tmpV = new THREE.Vector3();
  private markerTmp = new THREE.Vector3();
  private marker: MarkerPlace = { x: 0, y: 0, onScreen: false, angle: 0 };
  private rows: BoardRow[] = [];
  private rowPool: BoardRow[] = [];
  private names = new Map<number, string>();
  private seatList: number[] = [];

  constructor(private game: GameContext, private materials: MaterialLibrary, private ui: DuelUi) {}

  private get isHost(): boolean {
    return this.me === 0;
  }
  private get myId(): string {
    return `p${this.me}`;
  }

  async enter(params?: unknown): Promise<void> {
    const p = (params ?? { kind: 'create' }) as FfaParams;
    const s = this.game.services;
    s.get(S.world).build(this.game.content.worlds.require('arena'));
    s.get(S.rewind).clear();
    s.get(S.vfx).clear();
    const theme = s.get(S.theme).current;
    if (theme) s.get(S.theme).apply(theme.id);
    s.get(S.combat).setRules(DUEL_RULES);
    this.view = emptyView();
    this.ui.waiting(t('duel.connecting'));
    let link: PartyLink;
    try {
      link = await connectParty();
    } catch (err) {
      log.warn('ffa', 'collegamento non riuscito', err);
      this.ui.failed(t('duel.serverDown'));
      return;
    }
    this.link = link;
    this.wire(link);
    if (p.kind === 'create') void link.create();
    else void link.join(p.code ?? '');
  }

  private wire(link: PartyLink): void {
    link.events = {
      onRoom: (code, me, max) => this.onRoom(code, me, max),
      onMemberJoined: (seat) => this.onMemberJoined(seat),
      onMemberLeft: (seat) => this.onMemberLeft(seat),
      onPayload: (from, p) => this.onPayload(from, p),
      onError: (code) => this.ui.failed(code === 'room-full' ? t('ffa.full') : `${t('duel.serverDown')} (${code})`),
      onClose: () => this.ui.failed(t('ffa.hostLeft')),
    };
  }

  // ───────── stanza ─────────
  private onRoom(code: string, me: number, max: number): void {
    this.me = me;
    this.seats = max;
    this.code = code;
    const hud = this.game.services.get(S.hud);
    this.board ??= new PartyBoard(hud.root);
    this.markers ??= new EnemyMarkers(hud.root);
    this.setupLocal();
    this.recomputeNames();
    if (this.isHost) {
      this.match = new FfaMatch(max, FFA_RULES);
      this.match.join(0);
      this.syncFromMatch();
    }
    const url = `${location.origin}${location.pathname}?ffa=${code}`;
    hud.setRoom(code, url, true);
    this.ui.ready();
    if (this.isHost) {
      this.ui.waiting(t('ffa.waiting', { code }), url);
      void navigator.clipboard?.writeText(url).then(() => this.game.events.emit('toast', { text: t('toast.copied') })).catch(() => {});
    }
    this.refreshHud();
  }

  private onMemberJoined(seat: number): void {
    if (!this.remotes.has(seat)) {
      const s = this.game.services;
      const r = new RemoteMage(seat, this.materials, s.get(S.render).scene, t('ffa.mage', { n: seat + 1 }));
      const sp = ffaSpawn(seat, this.seats);
      const world = s.get(S.world);
      r.avatar.teleport(new THREE.Vector3(sp.x, world.heightAt(sp.x, sp.z), sp.z), sp.yaw);
      r.setInPlay(false, s.get(S.targets), (id) => s.get(S.spells).isWarded(id));
      this.remotes.set(seat, r);
      s.get(S.combat).ensure(r.id);
      this.recomputeNames();
    }
    this.game.events.emit('toast', { text: t('ffa.joined', { name: this.nameOf(seat) }) });
    this.link?.send({ k: 'hello', name: this.game.settings.get().playerName, version: PROTOCOL_VERSION }, seat);
    if (this.match) {
      this.match.join(seat);
      this.syncFromMatch();
    }
  }

  private onMemberLeft(seat: number): void {
    const r = this.remotes.get(seat);
    if (!r) return;
    this.game.events.emit('toast', { text: t('ffa.left', { name: this.nameOf(seat) }) });
    r.dispose();
    this.remotes.delete(seat);
    this.recomputeNames();
    this.markers?.remove(seat);
    this.game.services.get(S.combat).remove(r.id);
    if (this.match) {
      this.match.leave(seat);
      this.syncFromMatch();
    }
  }

  /** Il nostro mago: punto di partenza, incantesimi in rete, bersaglio autorevole. */
  private setupLocal(): void {
    const s = this.game.services;
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    const targets = s.get(S.targets);
    const combat = s.get(S.combat);
    this.respawnLocal();
    player.canMove = true;
    spells.clear();
    spells.mode = 'duel';
    spells.casterId = this.myId;
    spells.enabled = false;
    spells.selected = 'fireball';
    spells.onLocalCast = (m) => this.link?.send({ k: 'cast', m });
    spells.onLocalRelease = (id) => this.link?.send({ k: 'rel', id });
    // un lancio dalla rete deve partire vicino al suo mago
    spells.remoteCastFilter = (m) => {
      const r = this.remotes.get(seatOf(m.casterId));
      if (!r) return false;
      const c = r.avatar.center(this.tmpV);
      const dx = m.origin[0] - c.x;
      const dy = m.origin[1] - c.y;
      const dz = m.origin[2] - c.z;
      return dx * dx + dy * dy + dz * dz < 16;
    };
    const domains = s.tryGet(S.domains);
    this.offDomains?.();
    this.offDomains =
      domains?.listen((e) => {
        if (e.type === 'domain.activated' && e.id === this.myId) {
          const st = domains.stateOf(this.myId);
          if (st) this.link?.send({ k: 'dom', a: 'open', p: [st.cx, st.cy, st.cz] });
        } else if (e.type === 'circle.started' && e.id === this.myId) {
          this.link?.send({ k: 'dom', a: 'circle', p: [player.position.x, player.position.y, player.position.z] });
        }
      }) ?? null;
    const melee = s.tryGet(S.melee);
    if (melee) {
      melee.onRemoteStrike = (targetId, hit) => {
        const to = seatOf(targetId);
        if (this.view.phase !== 'fight' || to < 0) return;
        this.link?.send({ k: 'mel', id: hit.castId.slice(0, 64), dmg: Math.min(120, hit.damage), kb: [hit.knockback.x, hit.knockback.y, hit.knockback.z], crit: !!hit.crit, to }, to);
      };
    }
    const shield = s.get(S.shield);
    shield.reset();
    combat.ensure(this.myId);
    this.offCombat?.();
    this.offCombat = this.game.events.on('combat', (e) => this.onCombat(e));
    this.offTarget?.();
    this.offTarget = targets.add({
      id: this.myId,
      authoritative: true,
      radius: 0.45,
      halfHeight: 0.9,
      center: (out) => player.center(out),
      warded: () => spells.isWarded(this.myId),
      shieldBlocks: (v) => shield.blocks(v),
      onShieldHit: (hit, splash) => this.localShieldHit(hit, splash),
      onHit: (hit) => this.localHit(hit),
      push: (dv) => player.knockback(dv),
      teleport: (c) => player.warpTo(c.clone().setY(c.y - 0.9)),
    });
  }

  private respawnLocal(): void {
    if (this.me < 0) return;
    const s = this.game.services;
    const sp = ffaSpawn(this.me, this.seats);
    const pos = new THREE.Vector3(sp.x, s.get(S.world).heightAt(sp.x, sp.z), sp.z);
    const player = s.get(S.player);
    if (!player.spawned) player.spawn(pos, sp.yaw);
    else player.teleport([{ name: { it: '', en: '' }, position: pos, yaw: sp.yaw }], 0);
  }

  // ───────── colpi (vittima autorevole) ─────────
  private get canBeHit(): boolean {
    return this.view.phase === 'fight' && !!this.view.alive[this.me];
  }

  private localHit(hit: Hit): void {
    if (!this.canBeHit) return;
    const s = this.game.services;
    const player = s.get(S.player);
    if (hit.knockback.lengthSq() > 0) player.knockback(hit.knockback);
    const res = s.get(S.combat).hit(this.myId, hit);
    if (res.dealt > 0) {
      s.get(S.render).hurt(Math.min(0.8, res.dealt / 40));
      s.get(S.audio).play('hurt');
      player.addTrauma(0.35);
      if (res.dealt >= 18) hitstop(this.game.loop, 60);
    }
  }

  private localShieldHit(hit: Hit, splash: boolean): void {
    if (!this.canBeHit) return;
    const s = this.game.services;
    const shield = s.get(S.shield);
    const player = s.get(S.player);
    const res = shield.absorb(splash ? hit.damage / DEFAULT_SHIELD.splashThrough : hit.damage);
    player.shieldHit(res.perfect);
    this.game.events.emit('shield.blocked', { perfect: res.perfect, broke: res.broke });
    if (res.perfect) {
      s.get(S.hud).message(t('shield.perfect'), 700);
      s.get(S.audio).play('ui-confirm', { volume: 0.8 });
      hitstop(this.game.loop, 80);
    }
    if (hit.knockback.lengthSq() > 0) player.knockback(hit.knockback);
    if (splash && !res.perfect && hit.damage > 0) s.get(S.combat).hit(this.myId, hit, false);
  }

  /** Danno sul NOSTRO mago (diretto o di un dot): l'host lo segna, gli ospiti lo mandano all'host. */
  private onCombat(e: CombatEvent): void {
    if (e.type !== 'damage' || e.targetId !== this.myId || !this.canBeHit || e.amount <= 0) return;
    if (e.periodic) this.game.services.get(S.render).hurt(Math.min(0.3, e.amount / 30));
    if (this.match) {
      this.match.setHp(0, this.game.services.get(S.combat).get(this.myId)?.hp ?? 0);
      this.syncFromMatch();
    } else {
      this.link?.send({ k: 'hit', castId: `d${++this.hitSeq}`, dmg: Math.min(200, e.amount), kb: [0, 0, 0], slow: 0 }, 0);
    }
  }

  private onPayload(from: number, p: GamePayload): void {
    const s = this.game.services;
    const spells = s.get(S.spells);
    const r = this.remotes.get(from);
    if (!r) return;
    switch (p.k) {
      case 'hello':
        r.name = p.name.trim() || r.name;
        this.recomputeNames();
        break;
      case 'ps':
        r.applyState(p);
        break;
      case 'cast':
        if (this.view.phase === 'fight' && this.view.alive[from]) {
          if (p.m.pw !== undefined) s.get(S.combat).setCastPower(p.m.castId, p.m.pw);
          spells.castRemote({ ...p.m, casterId: r.id });
        }
        break;
      case 'rel':
        spells.releaseCast(p.id);
        break;
      case 'dom': {
        if (this.view.phase !== 'fight') break;
        const domains = s.tryGet(S.domains);
        if (p.a === 'open') domains?.mirrorActivate(r.id, { x: p.p[0], y: p.p[1], z: p.p[2] });
        else domains?.mirrorCircle(r.id);
        break;
      }
      case 'mel':
        if (p.to === this.me && this.view.alive[from]) {
          const player = s.get(S.player);
          this.localHit({
            castId: `${r.id}-${p.id}`,
            spellId: 'melee-remote',
            casterId: r.id,
            damage: p.dmg,
            knockback: new THREE.Vector3(p.kb[0], p.kb[1], p.kb[2]),
            slowSeconds: 0,
            point: player.center(new THREE.Vector3()),
            charge: 1,
            crit: p.crit,
          });
        }
        break;
      case 'hit':
        // solo host: danno già calcolato dalla vittima, applicato tale e quale al suo specchio
        if (this.match && this.view.phase === 'fight') {
          const combat = s.get(S.combat);
          combat.damageRaw(r.id, p.dmg, this.myId, 'remote');
          this.match.setHp(from, combat.get(r.id)?.hp ?? 0);
          this.syncFromMatch();
        }
        break;
      case 'fm':
        if (from === 0 && !this.isHost) this.applyView(fromPayload(p));
        break;
      case 'rematch':
        if (this.match?.rematch()) this.syncFromMatch();
        break;
      case 'match':
        break;
    }
  }

  // ───────── stato della partita ─────────
  /** Solo host: copia lo stato della partita, lo applica e lo manda a tutti. */
  private syncFromMatch(): void {
    if (!this.match) return;
    this.applyView(this.match.snapshot());
    this.broadcast();
  }

  private broadcast(): void {
    const m = this.match;
    if (!m) return;
    const v = this.view;
    this.link?.send({ k: 'fm', phase: v.phase, round: v.round, hp: v.hp, alive: v.alive, score: v.score, t: v.phase === 'waiting' ? m.lobbyT : v.t, winner: v.winner });
    this.broadcastAcc = 0;
  }

  private applyView(next: FfaSnapshot): void {
    const prev = this.view;
    const entered = next.phase !== prev.phase || next.round !== prev.round;
    // chi ha perso vita (dal punto di vista di chi guarda): sussulto e segno sul mirino
    for (const [seat, r] of this.remotes) {
      const a = prev.hp[seat];
      const b = next.hp[seat];
      if (!entered && a != null && b != null && b < a) r.avatar.flinch(Math.min(1, (a - b) / 25));
    }
    this.view = next;
    const s = this.game.services;
    // lo specchio di ogni nemico segue lo stato dell'host (la nostra vita la decide il nostro client)
    const combat = s.get(S.combat);
    for (const [seat, r] of this.remotes) {
      const c = combat.get(r.id);
      const hp = next.hp[seat];
      if (c && hp != null) c.hp = Math.max(0, Math.min(c.maxHp, hp));
    }
    if (entered) this.onPhaseEnter(next.phase);
    const meAlive = !!next.alive[this.me];
    if (this.wasAlive && !meAlive && next.phase === 'fight') s.get(S.hud).message(t('ffa.out'), 2500);
    this.wasAlive = meAlive;
    s.get(S.spells).enabled = next.phase === 'fight' && meAlive;
    for (const [seat, r] of this.remotes) {
      const inPlay = next.phase === 'waiting' || next.phase === 'matchEnd' ? true : !!next.alive[seat];
      r.setInPlay(inPlay, s.get(S.targets), (id) => s.get(S.spells).isWarded(id));
    }
    this.refreshHud();
  }

  private onPhaseEnter(phase: FfaPhase): void {
    const s = this.game.services;
    const hud = s.get(S.hud);
    const spells = s.get(S.spells);
    const player = s.get(S.player);
    const combat = s.get(S.combat);
    const shield = s.get(S.shield);
    player.canMove = phase !== 'countdown';
    shield.enabled = phase !== 'countdown';
    hud.setRoom(this.code, `${location.origin}${location.pathname}?ffa=${this.code}`, phase === 'waiting');
    if (phase === 'countdown') {
      shield.reset();
      for (const c of combat.list()) combat.reset(c.id);
      this.lastCountdownShown = -1;
      this.respawnLocal();
      spells.clear();
      s.get(S.pieces).restoreAll();
      s.get(S.world).scorch.clear();
      hud.message(this.view.alive[this.me] ? t('duel.round', { n: this.view.round }) : t('ffa.watching'), 1500);
    } else if (phase === 'fight') {
      hud.message(t('duel.fight'), 900);
      s.get(S.audio).play('engage');
    } else if (phase === 'roundEnd' || phase === 'matchEnd') {
      for (const c of combat.list()) c.auras.length = 0;
    }
    if (phase === 'roundEnd') {
      const w = this.view.winner;
      hud.message(w < 0 ? t('ffa.draw') : w === this.me ? t('duel.youWin') : t('ffa.roundWinner', { name: this.nameOf(w) }), 2500);
    }
    if (phase === 'matchEnd') {
      hud.message('', 0);
      this.showMatchEnd(false);
    } else hud.matchEnd(null);
    if (phase === 'waiting') this.lastLobbyShown = -1;
  }

  private showMatchEnd(waiting: boolean): void {
    const w = this.view.winner;
    this.game.services.get(S.hud).matchEnd({
      title: w === this.me ? t('duel.matchWin') : t('ffa.matchWinner', { name: this.nameOf(w) }),
      onRematch: () => this.requestRematch(),
      waiting,
    });
  }

  private requestRematch(): void {
    if (this.view.phase !== 'matchEnd') return;
    if (this.match) {
      if (this.match.rematch()) this.syncFromMatch();
    } else {
      this.link?.send({ k: 'rematch' }, 0);
      this.showMatchEnd(true);
    }
  }

  private rawName(seat: number): string {
    if (seat === this.me) return this.game.settings.get().playerName || t('duel.you');
    return this.remotes.get(seat)?.name ?? t('ffa.mage', { n: seat + 1 });
  }

  /** Nome da mostrare (calcolato in recomputeNames, non a ogni frame). */
  private nameOf(seat: number): string {
    return this.names.get(seat) ?? this.rawName(seat);
  }

  /**
   * Quando qualcuno entra, esce o manda il nome: nomi da mostrare e posti in ordine.
   * Se due maghi si chiamano uguale (es. "Mago"), si aggiunge il numero del posto.
   */
  private recomputeNames(): void {
    const seats = this.seatList;
    seats.length = 0;
    if (this.me >= 0) seats.push(this.me);
    for (const k of this.remotes.keys()) seats.push(k);
    seats.sort((a, b) => a - b);
    this.names.clear();
    for (const seat of seats) {
      const name = this.rawName(seat);
      const dup = seats.some((o) => o !== seat && this.rawName(o) === name);
      this.names.set(seat, dup ? `${name} ${seat + 1}` : name);
    }
  }

  // ───────── HUD ─────────
  private hudState: DuelHud = {
    myName: '', oppName: '', myHp: 100, oppHp: 100, score: [0, 0], myIndex: 0, round: 1,
    myMana: 1, oppMana: null, myAuras: [], oppAuras: [], oppCharge: 0,
  };

  /** Il nemico "di fronte": quello più vicino al centro della mira (pannello di destra). */
  private pickFocus(): number {
    const player = this.game.services.get(S.player);
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    let best = -1;
    let bestScore = -Infinity;
    for (const [seat, r] of this.remotes) {
      if (!r.inPlay) continue;
      const dx = r.avatar.position.x - player.position.x;
      const dz = r.avatar.position.z - player.position.z;
      const d = Math.hypot(dx, dz) || 1;
      // allineamento con la mira, poi vicinanza; un piccolo bonus tiene fermo quello già scelto
      const score = (dx * fx + dz * fz) / d - d * 0.01 + (seat === this.focus ? 0.08 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = seat;
      }
    }
    return best;
  }

  private refreshHud(): void {
    const s = this.game.services;
    const combat = s.get(S.combat);
    const me = combat.get(this.myId);
    this.focus = this.pickFocus();
    const f = this.remotes.get(this.focus);
    const v = this.view;
    const st = this.hudState;
    st.myName = this.game.settings.get().playerName;
    st.oppName = f ? this.nameOf(this.focus) : t('ffa.nobody');
    st.myHp = me && v.hp[this.me] != null ? me.hp : (v.hp[this.me] ?? MAX_HP);
    st.oppHp = f ? (v.hp[this.focus] ?? MAX_HP) : 0;
    st.score = [v.score[this.me] ?? 0, f ? (v.score[this.focus] ?? 0) : 0];
    st.myIndex = 0;
    st.round = v.round;
    st.myMana = me ? me.mana / me.maxMana : 1;
    st.oppMana = f ? f.mana : null;
    st.myAuras = me ? me.auras : [];
    st.oppAuras = f ? f.auras : [];
    st.oppCharge = f?.avatar.charge ?? 0;
    s.get(S.hud).setDuel(st);

    if (this.board) {
      const rows = this.rows;
      rows.length = 0;
      const seats = this.seatList;
      for (const seat of seats) {
        const hp = v.hp[seat] ?? null;
        // righe riusate: niente oggetti nuovi a ogni frame
        const row = (this.rowPool[rows.length] ??= { seat: 0, name: '', hp: null, alive: false, wins: 0, me: false });
        row.seat = seat;
        row.name = this.nameOf(seat);
        row.hp = seat === this.me && hp !== null && me ? me.hp : hp;
        row.alive = !!v.alive[seat];
        row.wins = v.score[seat] ?? 0;
        row.me = seat === this.me;
        rows.push(row);
      }
      this.board.update(rows);
      this.board.setHeader(t('ffa.board', { code: this.code, n: seats.length, max: this.seats }));
    }
  }

  private updateMarkers(): void {
    const markers = this.markers;
    if (!markers) return;
    const render = this.game.services.get(S.render);
    const cam = render.camera;
    const el = render.renderer.domElement;
    for (const [seat, r] of this.remotes) {
      if (!r.inPlay || this.view.phase === 'matchEnd') {
        markers.set(seat, null);
        continue;
      }
      const p = r.avatar.center(this.markerTmp);
      p.y += 1.25;
      p.applyMatrix4(cam.matrixWorldInverse);
      const camX = p.x;
      const camY = p.y;
      const behind = p.z > 0;
      p.applyMatrix4(cam.projectionMatrix);
      markers.set(seat, placeMarker(p.x, p.y, camX, camY, behind, el.clientWidth, el.clientHeight, 34, this.marker), this.nameOf(seat));
    }
  }

  // ───────── ciclo ─────────
  update(ctx: FrameContext): void {
    const dt = ctx.realDt;
    const s = this.game.services;
    const player = s.get(S.player);
    for (const r of this.remotes.values()) r.update(dt);

    for (const e of s.get(S.input).frame.events) {
      if (e.type === 'view') player.toggleView();
      if (e.type === 'reset') {
        if (this.view.phase === 'matchEnd') this.requestRematch();
        // in sala l'host può partire subito (R)
        else if (this.match?.startNow()) this.syncFromMatch();
      }
    }

    this.sendAcc += dt;
    if (this.link && this.me >= 0 && player.spawned && this.sendAcc >= 0.05) {
      this.sendAcc = 0;
      const p = player.position;
      const sh = s.get(S.shield);
      const sd: [number, number, number] | undefined = sh.raised ? [sh.facing.x, sh.facing.y, sh.facing.z] : undefined;
      const me = s.get(S.combat).get(this.myId);
      const mn = me ? Math.max(0, Math.min(1, me.mana / me.maxMana)) : undefined;
      const au = me?.auras.slice(0, 8).map((a) => [a.id.slice(0, 24), a.kind, a.stacks, Math.min(60, Math.max(0, Math.round(a.remaining * 10) / 10))] as [string, string, number, number]);
      this.link.send({ k: 'ps', p: [p.x, p.y, p.z], yaw: player.yaw, pitch: player.pitch, ch: player.charge, w: s.get(S.spells).isWarded(this.myId), sd, sw: sh.raised && sh.wide, mn, au });
    }

    if (player.fellOut) this.respawnLocal();
    this.updateMarkers();
    this.refreshHud();

    const v = this.view;
    // ospiti: il tempo della fase avanza da sé tra un aggiornamento dell'host e l'altro (in sala è il conto alla partenza)
    if (!this.match) v.t = v.phase === 'waiting' ? (v.t > 0 ? Math.max(0, v.t - dt) : v.t) : v.t + dt;
    if (v.phase === 'countdown') {
      const left = Math.ceil(FFA_RULES.countdownS - v.t);
      if (left !== this.lastCountdownShown && left > 0) {
        this.lastCountdownShown = left;
        s.get(S.hud).message(String(left), 800);
        s.get(S.audio).play('ui-tick');
      }
    } else if (v.phase === 'waiting' && this.me >= 0) {
      // in sala: quanti siamo e quando si parte
      const lobby = this.match ? this.match.lobbyT : v.t;
      const n = 1 + this.remotes.size;
      const left = n < FFA_RULES.minPlayers || lobby < 0 ? -1 : Math.ceil(lobby);
      const key = left * 100 + n;
      if (key !== this.lastLobbyShown) {
        this.lastLobbyShown = key;
        s.get(S.hud).message(left < 0 ? t('ffa.waiting', { code: this.code }) : t(this.isHost ? 'ffa.startingHost' : 'ffa.starting', { n, s: left }), 600000);
      }
    }

    if (!this.match) return;
    if (this.match.tick(dt)) this.syncFromMatch();
    else {
      this.view.t = this.match.t;
      this.broadcastAcc += dt;
      if (this.broadcastAcc > 1) this.broadcast();
    }
  }

  exit(): void {
    const s = this.game.services;
    this.link?.close();
    this.link = null;
    this.match = null;
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.board?.dispose();
    this.board = null;
    this.markers?.dispose();
    this.markers = null;
    this.offTarget?.();
    this.offTarget = null;
    this.offCombat?.();
    this.offCombat = null;
    this.offDomains?.();
    this.offDomains = null;
    s.get(S.shield).enabled = true;
    s.get(S.shield).reset();
    s.get(S.targets).clear();
    const combat = s.get(S.combat);
    for (const c of [...combat.list()]) if (/^p\d+$/.test(c.id)) combat.remove(c.id);
    combat.setRules(DEFAULT_RULES);
    const spells = s.get(S.spells);
    spells.clear();
    spells.onLocalCast = null;
    spells.onLocalRelease = null;
    spells.remoteCastFilter = null;
    spells.mode = 'sandbox';
    spells.casterId = 'local';
    spells.enabled = true;
    const melee = s.tryGet(S.melee);
    if (melee) melee.onRemoteStrike = null;
    s.get(S.player).despawn();
    s.get(S.player).canMove = true;
    const hud = s.get(S.hud);
    hud.setDuel(null);
    hud.matchEnd(null);
    hud.setRoom(null);
    hud.message('', 1);
    this.me = -1;
    this.view = emptyView();
    this.names.clear();
    this.seatList.length = 0;
  }
}

function seatOf(id: string): number {
  const m = /^p(\d+)$/.exec(id);
  return m ? Number(m[1]) : -1;
}

function emptyView(): FfaSnapshot {
  return { phase: 'waiting', round: 1, hp: [], alive: [], score: [], t: 0, winner: -1 };
}

function fromPayload(p: FfaMatchPayload): FfaSnapshot {
  return { phase: p.phase, round: p.round, hp: [...p.hp], alive: [...p.alive], score: [...p.score], t: p.t, winner: p.winner };
}
