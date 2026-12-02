// Duello 1 contro 1, al meglio di 3 round, tra due browser (via server) o contro il rivale (bot).
// Autorità: l'host (indice 0) decide fasi, punti e vita; ogni client decide se È STATO colpito
// (vittima autorevole) e lo comunica all'host. Detriti e distruzione sono cosmetici e locali.
//
// Vita, mana e aure stanno nei combattenti del nucleo (S.combat, id 'p0'/'p1'): ogni client fa girare
// la pipeline del danno sul PROPRIO mago (scudi, vulnerabilità, bruciature che ticchettano) e riferisce
// all'host il danno finale; l'host lo applica tale e quale (damageRaw) al combattente-specchio.
import * as THREE from 'three';
import type { GameContext } from '../../../game/context';
import { S } from '../../../game/context';
import type { GameMode } from '../modes';
import type { FrameContext } from '../../../kernel/loop';
import type { DuelLink } from '../../../net/link';
import { connectDuel, type RoomLink } from '../../../net/connect';
import type { GamePayload, MatchPayload } from '../../../net/protocol';
import { PROTOCOL_VERSION } from '../../../net/protocol';
import type { MaterialLibrary } from '../../../adapters/render/materials';
import type { Hit } from '../../targets';
import { RemoteAvatar } from './remoteAvatar';
import { coneBlocks, DEFAULT_SHIELD } from '../../shield';
import { ShieldModel } from '../../../systems/player/shieldModel';
import { hitstop } from '../../hitstop';
import { BotLink, DEFAULT_BOT_SPELLS, botSpellsFrom, type BotSpell } from './bot';
import { t } from '../../../systems/ui/i18n';
import { log } from '../../../kernel/log';
import { DUEL_RULES, DEFAULT_RULES } from '../../../combat/rules';
import type { CombatEvent } from '../../../combat/types';
import type { AuraView, DuelHud } from '../../../systems/ui/hud';
import { placeMarker, type MarkerPlace } from '../../../systems/ui/offscreen';

export interface DuelParams {
  kind: 'create' | 'join' | 'quick' | 'bot';
  code?: string;
}

export interface DuelUi {
  waiting(text: string, extra?: string): void;
  ready(): void;
  failed(text: string): void;
}

type Phase = MatchPayload['phase'];

const COUNTDOWN = 3;
const ROUND_END = 3;

export class DuelMode implements GameMode {
  readonly id = 'duel';
  private link: DuelLink | null = null;
  private remote: RemoteAvatar | null = null;
  private phase: Phase = 'waiting';
  private phaseT = 0;
  private round = 1;
  /** vita come la conosce questo client (host: dai combattenti; ospite: dall'host per l'avversario) */
  private hp: [number, number] = [100, 100];
  private score: [number, number] = [0, 0];
  private winner = -1;
  private sendAcc = 0;
  private broadcastAcc = 0;
  private oppName = '';
  private offTargets: Array<() => void> = [];
  private peerPresent = false;
  private lastCountdownShown = -1;
  /** scudo dell'avversario (solo visivo + blocco dei proiettili lato nostro) */
  private remoteShield: ShieldModel | null = null;
  private remoteShieldDir = new THREE.Vector3();
  private remoteShieldUp = false;
  private remoteShieldWide = false;
  private tmpV = new THREE.Vector3();
  private offCombat: (() => void) | null = null;
  /** ascolto degli eventi del Santuario (per mandarli all'avversario) */
  private offDomains: (() => void) | null = null;
  /** stato dell'avversario remoto per il HUD (mana e aure arrivano col suo 'ps') */
  private oppMana: number | null = null;
  private oppAuras: AuraView[] = [];
  private hitSeq = 0;
  private kind: DuelParams['kind'] = 'bot';
  /** codice e link della stanza (vuoti col bot e nella partita rapida) */
  private roomCode = '';
  private roomUrl = '';
  private markerTmp = new THREE.Vector3();
  private marker: MarkerPlace = { x: 0, y: 0, onScreen: false, angle: 0 };

  constructor(private game: GameContext, private materials: MaterialLibrary, private ui: DuelUi) {}

  private get my(): number {
    return this.link?.index ?? 0;
  }
  private get other(): number {
    return 1 - this.my;
  }
  private get botLink(): BotLink | null {
    return this.link instanceof BotLink ? this.link : null;
  }
  private get isHost(): boolean {
    return this.my === 0;
  }

  async enter(params?: unknown): Promise<void> {
    const p = (params ?? { kind: 'bot' }) as DuelParams;
    this.kind = p.kind;
    const s = this.game.services;
    const world = s.get(S.world);
    const arena = this.game.content.worlds.require('arena');
    world.build(arena);
    s.get(S.rewind).clear();
    s.get(S.vfx).clear();
    const theme = s.get(S.theme).current;
    if (theme) s.get(S.theme).apply(theme.id);
    s.get(S.combat).setRules(DUEL_RULES);

    this.reset();
    if (p.kind === 'bot') {
      const player = s.get(S.player);
      const spells = s.get(S.spells);
      this.link = new BotLink(
        {
          heightAt: (x, z) => world.heightAt(x, z),
          playerCenter: (out) => player.center(out),
          playerCharging: () => spells.chargeLevel,
          // il bot obbedisce alle stesse regole: mana, ricariche, stordimento
          canCast: (spellId) => {
            const def = this.game.content.spells.get(spellId);
            return !!def && s.get(S.combat).tryCast('p1', def).ok;
          },
          speedScale: () => s.get(S.combat).moveSpeed('p1'),
          stunned: () => s.get(S.combat).stunned('p1'),
        },
        arena.duelSpawns![1],
        0.55,
        this.botGrimoire(),
      );
      this.oppName = t('duel.rival');
      this.wire();
    } else {
      this.ui.waiting(t('duel.connecting'));
      let ws: RoomLink;
      try {
        ws = await connectDuel();
      } catch (err) {
        log.warn('duel', 'server non raggiungibile', err);
        this.ui.failed(t('duel.serverDown'));
        return;
      }
      this.link = ws;
      this.oppName = t('duel.opponent');
      this.wire();
      if (p.kind === 'create') void ws.create();
      else if (p.kind === 'join') void ws.join(p.code ?? '');
      else void ws.quick();
    }
  }

  /** Il bot porta il grimorio di una scelta rapida a caso (solo le magie che sa usare). */
  private botGrimoire(): BotSpell[] {
    const content = this.game.content.spells;
    const presets = this.game.services.get(S.grimoire).presets();
    const g = presets.length ? presets[Math.floor(Math.random() * presets.length)]!.grimoire : null;
    const ids = g ? [...g.main, ...g.side] : [];
    const info = ids
      .map((id) => content.get(id))
      .filter((d): d is NonNullable<typeof d> => !!d && d.modes.includes('duel'))
      .map((d) => ({ id: d.id, castMode: d.cast.mode, aim: d.aim.kind, effectTypes: d.effects.map((e) => e.type) }));
    const pool = botSpellsFrom(info);
    return pool.length >= 2 ? pool : [...DEFAULT_BOT_SPELLS];
  }

  private reset(): void {
    this.phase = 'waiting';
    this.phaseT = 0;
    this.round = 1;
    this.hp = [100, 100];
    this.score = [0, 0];
    this.winner = -1;
    this.peerPresent = false;
    this.oppMana = null;
    this.oppAuras = [];
  }

  private wire(): void {
    const link = this.link!;
    link.events = {
      onRoom: (code, index) => {
        link.index = index;
        this.setupArena();
        const url = `${location.origin}${location.pathname}?duel=${code}`;
        if (!link.isBot && (this.kind === 'create' || this.kind === 'join')) {
          this.roomCode = code;
          this.roomUrl = url;
          this.game.services.get(S.hud).setRoom(code, url, !this.peerPresent);
        }
        if (!link.isBot && index === 0) {
          this.ui.waiting(t('duel.waiting', { code }), url);
          void navigator.clipboard?.writeText(url).then(() => this.game.events.emit('toast', { text: t('toast.copied') })).catch(() => {});
        }
      },
      onQueued: () => this.ui.waiting(t('duel.searching')),
      onPeerJoined: () => {
        this.peerPresent = true;
        this.ui.ready();
        if (this.roomCode) this.game.services.get(S.hud).setRoom(this.roomCode, this.roomUrl, false);
        link.send({ k: 'hello', name: this.game.settings.get().playerName, version: PROTOCOL_VERSION });
        if (this.isHost) this.startCountdown(true);
      },
      onPeerLeft: () => {
        this.peerPresent = false;
        this.ui.failed(t('duel.peerLeft'));
      },
      onPayload: (pl) => this.onPayload(pl),
      onError: (code) => this.ui.failed(`${t('duel.serverDown')} (${code})`),
      onClose: () => this.ui.failed(t('duel.serverDown')),
    };
  }

  /** Crea giocatore, avatar remoto e bersagli quando conosciamo il nostro indice. */
  private setupArena(): void {
    const s = this.game.services;
    const world = s.get(S.world);
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    const targets = s.get(S.targets);
    const scene = s.get(S.render).scene;
    const spawns = this.game.content.worlds.require('arena').duelSpawns!;
    const mine = spawns[this.my]!;
    const theirs = spawns[this.other]!;
    const myPos = new THREE.Vector3(mine[0], world.heightAt(mine[0], mine[1]), mine[1]);
    const theirPos = new THREE.Vector3(theirs[0], world.heightAt(theirs[0], theirs[1]), theirs[1]);
    player.spawn(myPos, Math.atan2(-(theirPos.x - myPos.x), -(theirPos.z - myPos.z)));
    player.canMove = true;

    spells.clear();
    spells.mode = 'duel';
    spells.casterId = `p${this.my}`;
    spells.enabled = false;
    spells.selected = 'fireball';
    spells.onLocalCast = (m) => this.link?.send({ k: 'cast', m });
    spells.onLocalRelease = (id) => this.link?.send({ k: 'rel', id });
    // ── upgrade: Santuario e corpo a corpo viaggiano in rete ──
    const domains = s.tryGet(S.domains);
    this.offDomains?.();
    this.offDomains =
      domains?.listen((e) => {
        const me = `p${this.my}`;
        if (e.type === 'domain.activated' && e.id === me) {
          const st = domains.stateOf(me);
          if (st) this.link?.send({ k: 'dom', a: 'open', p: [st.cx, st.cy, st.cz] });
        } else if (e.type === 'circle.started' && e.id === me) {
          this.link?.send({ k: 'dom', a: 'circle', p: [player.position.x, player.position.y, player.position.z] });
        }
      }) ?? null;
    const melee = s.tryGet(S.melee);
    if (melee) {
      melee.onRemoteStrike = (_targetId, hit) => {
        if (this.phase !== 'fight') return;
        this.link?.send({ k: 'mel', id: hit.castId.slice(0, 64), dmg: Math.min(120, hit.damage), kb: [hit.knockback.x, hit.knockback.y, hit.knockback.z], crit: !!hit.crit });
      };
    }
    // un lancio dalla rete deve partire vicino all'avversario (un client modificato non spara "in faccia")
    spells.remoteCastFilter = (m) => {
      if (!this.remote) return false;
      const c = this.remote.center(this.tmpV);
      const dx = m.origin[0] - c.x;
      const dy = m.origin[1] - c.y;
      const dz = m.origin[2] - c.z;
      return dx * dx + dy * dy + dz * dz < 4 * 4;
    };

    this.remote?.dispose(scene);
    this.remote = new RemoteAvatar(this.materials, scene, '#7a2d2d', '#e0c46a');
    if (!this.remoteShield) {
      this.remoteShield = new ShieldModel('#ffb08a', 0.75);
      scene.add(this.remoteShield.mesh);
    }
    this.remoteShieldUp = false;
    this.remoteShieldWide = false;
    const shield = s.get(S.shield);
    shield.reset();
    this.remote.teleport(theirPos, Math.atan2(-(myPos.x - theirPos.x), -(myPos.z - theirPos.z)));

    targets.clear();
    this.offTargets.forEach((f) => f());
    const myId = `p${this.my}`;
    const otherId = `p${this.other}`;
    const combat = s.get(S.combat);
    combat.remove('p0');
    combat.remove('p1');
    combat.ensure(myId);
    combat.ensure(otherId);
    this.offCombat?.();
    this.offCombat = this.game.events.on('combat', (e) => this.onCombat(e));
    this.offTargets = [
      targets.add({
        id: myId,
        authoritative: true,
        radius: 0.45,
        halfHeight: 0.9,
        center: (out) => player.center(out),
        warded: () => spells.isWarded(myId),
        shieldBlocks: (v) => shield.blocks(v),
        onShieldHit: (hit, splash) => this.localShieldHit(hit, splash),
        onHit: (hit) => this.localHit(hit),
        push: (dv) => player.knockback(dv),
        teleport: (c) => player.warpTo(c.clone().setY(c.y - 0.9)),
      }),
      targets.add({
        id: otherId,
        // contro il bot siamo noi a decidere i suoi danni
        authoritative: !!this.link?.isBot,
        radius: 0.45,
        halfHeight: 0.9,
        center: (out) => this.remote!.center(out),
        push: (dv) => this.botLink?.knock(dv, 0),
        teleport: (c) => this.botLink?.warp(c),
        warded: () => spells.isWarded(otherId) || !!this.remote?.warded,
        shieldBlocks: (v) =>
          this.remoteShieldUp && coneBlocks(this.remoteShieldDir, v, this.remoteShieldWide ? DEFAULT_SHIELD.wideConeCos : DEFAULT_SHIELD.coneCos),
        onHit: (hit) => {
          // contro il bot siamo autorevoli: rinculo qui, danno e aure dal nucleo (il rallentamento è un'aura)
          if (this.phase !== 'fight') return;
          this.botLink?.knock(hit.knockback, 0);
          s.get(S.combat).hit(otherId, hit);
        },
      }),
    ];
    this.refreshHud();
  }

  // ───────── colpi ─────────
  private localHit(hit: Hit): void {
    if (this.phase !== 'fight') return;
    const s = this.game.services;
    const player = s.get(S.player);
    if (hit.knockback.lengthSq() > 0) player.knockback(hit.knockback);
    // danno, scudi assorbenti e aure (rallentamento, bruciatura…) dal nucleo; il resto in onCombat
    const res = s.get(S.combat).hit(`p${this.my}`, hit);
    if (res.dealt > 0) {
      s.get(S.render).hurt(Math.min(0.8, res.dealt / 40));
      s.get(S.audio).play('hurt');
      player.addTrauma(0.35);
      if (res.dealt >= 18) hitstop(this.game.loop, 60);
    }
  }

  /** Colpo parato dal nostro scudo: consuma stamina; dai danni ad area passa una piccola parte. */
  private localShieldHit(hit: Hit, splash: boolean): void {
    if (this.phase !== 'fight') return;
    const s = this.game.services;
    const shield = s.get(S.shield);
    const player = s.get(S.player);
    // per l'area hit.damage è già ridotto: il costo in stamina usa il danno pieno stimato
    const res = shield.absorb(splash ? hit.damage / DEFAULT_SHIELD.splashThrough : hit.damage);
    player.shieldHit(res.perfect);
    this.game.events.emit('shield.blocked', { perfect: res.perfect, broke: res.broke });
    if (res.perfect) {
      s.get(S.hud).message(t('shield.perfect'), 700);
      s.get(S.audio).play('ui-confirm', { volume: 0.8 });
      hitstop(this.game.loop, 80);
    }
    if (hit.knockback.lengthSq() > 0) player.knockback(hit.knockback);
    // ciò che passa (solo area, non sulla parata perfetta) è danno vero, ma senza aure
    if (splash && !res.perfect && hit.damage > 0) s.get(S.combat).hit(`p${this.my}`, hit, false);
  }

  /**
   * Eventi del nucleo. Il danno sul NOSTRO mago (diretto o di un dot) va all'host; l'host tiene il conto
   * della vita di entrambi e chiude il round quando uno cade.
   */
  private onCombat(e: CombatEvent): void {
    if (e.type !== 'damage' || this.phase !== 'fight') return;
    const myId = `p${this.my}`;
    const otherId = `p${this.other}`;
    if (e.targetId === myId) {
      if (e.periodic && e.amount > 0) this.game.services.get(S.render).hurt(Math.min(0.3, e.amount / 30));
      if (this.isHost) this.onHpChanged(this.my, e.amount, e.killed);
      else if (e.amount > 0) this.link?.send({ k: 'hit', castId: `d${++this.hitSeq}`, dmg: Math.min(200, e.amount), kb: [0, 0, 0], slow: 0 });
    } else if (e.targetId === otherId && this.isHost) {
      this.onHpChanged(this.other, e.amount, e.killed);
    }
  }

  /** Hai colpito l'avversario: segno sul mirino e suono. */
  private confirmHit(dmg: number): void {
    const s = this.game.services;
    s.get(S.hud).hitMarker(dmg >= 20);
    s.get(S.audio).play('ui-tick', { volume: 0.9, pitch: dmg >= 20 ? 1.6 : 1.3 });
  }

  /** Solo host: un combattente ha perso vita (già applicata nel nucleo). */
  private onHpChanged(index: number, dmg: number, killed: boolean): void {
    if (!this.isHost || this.phase !== 'fight' || dmg <= 0) return;
    this.hp[index] = this.game.services.get(S.combat).get(`p${index}`)?.hp ?? Math.max(0, this.hp[index]! - dmg);
    if (index === this.other) {
      this.confirmHit(dmg);
      this.remote?.flinch(Math.min(1, dmg / 25));
    }
    this.game.events.emit('player.damaged', { playerId: `p${index}`, amount: dmg, hp: this.hp[index]! });
    if (killed || this.hp[index]! <= 0) {
      const w = 1 - index;
      this.score[w]!++;
      this.winner = w;
      this.setPhase(this.score[w]! >= 2 ? 'matchEnd' : 'roundEnd');
    } else {
      this.broadcast();
    }
    this.refreshHud();
  }

  private onPayload(p: GamePayload): void {
    const spells = this.game.services.get(S.spells);
    switch (p.k) {
      case 'hello':
        this.oppName = p.name || this.oppName;
        this.refreshHud();
        break;
      case 'ps':
        this.remote?.push(p.p, p.yaw, p.ch);
        if (!this.link?.isBot) {
          this.oppMana = p.mn ?? null;
          this.oppAuras = (p.au ?? []).map(([id, kind, stacks, remaining]) => ({ id, kind, stacks, remaining, duration: remaining }));
        }
        if (this.remote) this.remote.warded = p.w;
        this.remoteShieldUp = !!p.sd;
        this.remoteShieldWide = !!p.sd && !!p.sw;
        if (p.sd) this.remoteShieldDir.set(p.sd[0], p.sd[1], p.sd[2]).normalize();
        break;
      case 'cast':
        if (this.phase === 'fight') {
          // potenza del lancio (Intonazione, Scintilla...): prima del lancio, così vale per tutti i suoi colpi
          if (p.m.pw !== undefined) this.game.services.get(S.combat).setCastPower(p.m.castId, p.m.pw);
          spells.castRemote({ ...p.m, casterId: `p${this.other}` });
        }
        break;
      case 'dom': {
        if (this.phase !== 'fight') break;
        const domains = this.game.services.tryGet(S.domains);
        if (p.a === 'open') domains?.mirrorActivate(`p${this.other}`, { x: p.p[0], y: p.p[1], z: p.p[2] });
        else domains?.mirrorCircle(`p${this.other}`);
        break;
      }
      case 'mel':
        // colpo corpo a corpo dell'avversario: lo applichiamo a noi (come un incantesimo che ci prende)
        if (this.phase === 'fight') {
          const player = this.game.services.get(S.player);
          this.localHit({
            castId: `p${this.other}-${p.id}`,
            spellId: 'melee-remote',
            casterId: `p${this.other}`,
            damage: p.dmg,
            knockback: new THREE.Vector3(p.kb[0], p.kb[1], p.kb[2]),
            slowSeconds: 0,
            point: player.center(new THREE.Vector3()),
            charge: 1,
            crit: p.crit,
          });
        }
        break;
      case 'rel':
        spells.releaseCast(p.id);
        break;
      case 'hit':
        // danno già calcolato dalla vittima: l'host lo applica tale e quale al combattente-specchio
        if (this.isHost && this.phase === 'fight') this.game.services.get(S.combat).damageRaw(`p${this.other}`, p.dmg, `p${this.my}`, 'remote');
        break;
      case 'match':
        if (!this.isHost) this.applyMatch(p);
        break;
      case 'rematch':
        if (this.isHost && this.phase === 'matchEnd') this.restartMatch();
        break;
    }
  }

  // ───────── fasi (host) ─────────
  private startCountdown(resetHp: boolean): void {
    if (resetHp) this.hp = [100, 100];
    this.setPhase('countdown');
  }

  private restartMatch(): void {
    this.score = [0, 0];
    this.round = 1;
    this.startCountdown(true);
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.phaseT = 0;
    this.onPhaseEnter(phase);
    if (this.isHost) this.broadcast();
  }

  private broadcast(): void {
    this.link?.send({ k: 'match', phase: this.phase, round: this.round, hp: [...this.hp], score: [...this.score], t: this.phaseT, winner: this.winner });
  }

  /** Solo ospite: applica lo stato dell'host. */
  private applyMatch(m: MatchPayload): void {
    const changed = m.phase !== this.phase || m.round !== this.round;
    const prevHp = this.hp[this.my]!;
    const prevOther = this.hp[this.other]!;
    this.round = m.round;
    this.hp = [...m.hp];
    // lo specchio dell'avversario segue l'host (la nostra vita la decide il nostro client)
    const mirror = this.game.services.get(S.combat).get(`p${this.other}`);
    if (mirror) mirror.hp = Math.max(0, Math.min(mirror.maxHp, m.hp[this.other]!));
    this.score = [...m.score];
    this.winner = m.winner;
    if (changed) {
      this.phase = m.phase;
      this.phaseT = m.t;
      this.onPhaseEnter(m.phase);
    }
    if (this.hp[this.my]! < prevHp) this.game.services.get(S.render).hurt(0.2);
    if (this.hp[this.other]! < prevOther) {
      this.confirmHit(prevOther - this.hp[this.other]!);
      // l'ospite non vede il danno inflitto come evento: la Risonanza la accredita qui
      this.game.services.tryGet(S.domains)?.credit(`p${this.my}`, 'dealt', prevOther - this.hp[this.other]!);
      this.remote?.flinch(1);
    }
    this.refreshHud();
  }

  private onPhaseEnter(phase: Phase): void {
    const s = this.game.services;
    const hud = s.get(S.hud);
    const spells = s.get(S.spells);
    const player = s.get(S.player);
    spells.enabled = phase === 'fight';
    player.canMove = phase === 'fight' || phase === 'waiting';
    const shield = s.get(S.shield);
    shield.enabled = phase === 'fight' || phase === 'waiting';
    if (phase === 'countdown') shield.reset();
    const combat = s.get(S.combat);
    // nuovo round: vita e mana pieni, niente aure; fine round: si fermano dot e rallentamenti
    if (phase === 'countdown') {
      combat.reset('p0');
      combat.reset('p1');
      this.hp = [100, 100];
    } else if (phase === 'roundEnd' || phase === 'matchEnd') {
      for (const c of combat.list()) c.auras.length = 0;
    }
    if (phase === 'countdown') {
      this.lastCountdownShown = -1;
      // ognuno rimette il proprio mago al punto di partenza
      this.respawnLocal();
      spells.clear();
      s.get(S.pieces).restoreAll();
      s.get(S.world).scorch.clear();
      hud.message(t('duel.round', { n: this.round }), 1000);
    } else if (phase === 'fight') {
      hud.message(t('duel.fight'), 900);
      s.get(S.audio).play('engage');
    } else if (phase === 'roundEnd') {
      hud.message(this.winner === this.my ? t('duel.youWin') : t('duel.youLose'), 2500);
    } else if (phase === 'matchEnd') {
      hud.message('', 0);
      this.showMatchEnd(false);
    }
    if (phase !== 'matchEnd') hud.matchEnd(null);
    this.refreshHud();
  }

  /** fine partita: pannello con Rivincita (tocco, clic o R) e Torna al menu */
  private showMatchEnd(waiting: boolean): void {
    this.game.services.get(S.hud).matchEnd({
      title: this.winner === this.my ? t('duel.matchWin') : t('duel.matchLose'),
      onRematch: () => this.requestRematch(),
      waiting,
    });
  }

  /** l'host riparte subito; l'ospite chiede la rivincita all'host */
  private requestRematch(): void {
    if (this.phase !== 'matchEnd') return;
    if (this.isHost) this.restartMatch();
    else {
      this.link?.send({ k: 'rematch' });
      this.showMatchEnd(true);
    }
  }

  private respawnLocal(): void {
    const s = this.game.services;
    const world = s.get(S.world);
    const spawns = this.game.content.worlds.require('arena').duelSpawns!;
    const mine = spawns[this.my]!;
    const theirs = spawns[this.other]!;
    const myPos = new THREE.Vector3(mine[0], world.heightAt(mine[0], mine[1]), mine[1]);
    const theirPos = new THREE.Vector3(theirs[0], world.heightAt(theirs[0], theirs[1]), theirs[1]);
    s.get(S.player).teleport([{ name: { it: '', en: '' }, position: myPos, yaw: Math.atan2(-(theirPos.x - myPos.x), -(theirPos.z - myPos.z)) }], 0);
  }

  /** stato del HUD riusato a ogni frame (niente allocazioni per frame) */
  private hudState: DuelHud = {
    myName: '', oppName: '', myHp: 100, oppHp: 100, score: [0, 0], myIndex: 0, round: 1,
    myMana: 1, oppMana: null, myAuras: [], oppAuras: [], oppCharge: 0,
  };

  private refreshHud(): void {
    const combat = this.game.services.get(S.combat);
    const me = combat.get(`p${this.my}`);
    const opp = combat.get(`p${this.other}`);
    const local = !!this.link?.isBot;
    const st = this.hudState;
    st.myName = this.game.settings.get().playerName;
    st.oppName = this.oppName;
    // la nostra vita la sa il nostro combattente; quella dell'avversario l'host (o il bot locale)
    st.myHp = me ? me.hp : this.hp[this.my]!;
    st.oppHp = local && opp ? opp.hp : this.hp[this.other]!;
    st.score = this.score;
    st.myIndex = this.my;
    st.round = this.round;
    st.myMana = me ? me.mana / me.maxMana : 1;
    st.oppMana = local && opp ? opp.mana / opp.maxMana : this.oppMana;
    st.myAuras = me ? me.auras : [];
    st.oppAuras = local && opp ? opp.auras : this.oppAuras;
    st.oppCharge = this.remote?.charge ?? 0;
    this.game.services.get(S.hud).setDuel(st);
  }

  // ───────── ciclo ─────────
  update(ctx: FrameContext): void {
    const dt = ctx.realDt;
    this.link?.update?.(dt);
    const s = this.game.services;
    const player = s.get(S.player);
    const input = s.get(S.input);
    this.remote?.update(dt);
    if (this.remote && this.remoteShield) {
      // lo scudo dell'avversario: davanti a lui, rivolto dove punta
      const rs = this.remoteShield;
      rs.setRaised(this.remoteShieldUp);
      rs.setSize(this.remoteShieldWide ? 1.75 : 1);
      const c = this.remote.center(this.tmpV);
      rs.mesh.position.copy(c).addScaledVector(this.remoteShieldDir, 0.75);
      rs.mesh.lookAt(this.tmpV.copy(rs.mesh.position).add(this.remoteShieldDir));
      rs.update(dt);
    }

    // eventi locali della modalità
    for (const e of input.frame.events) {
      if (e.type === 'view') player.toggleView();
      if (e.type === 'reset' && this.phase === 'matchEnd') this.requestRematch();
    }

    // stato del giocatore a 20 Hz
    this.sendAcc += dt;
    if (this.link && player.spawned && this.sendAcc >= 0.05) {
      this.sendAcc = 0;
      const p = player.position;
      const sh = s.get(S.shield);
      const sd: [number, number, number] | undefined = sh.raised ? [sh.facing.x, sh.facing.y, sh.facing.z] : undefined;
      const me = s.get(S.combat).get(`p${this.my}`);
      const mn = me ? Math.max(0, Math.min(1, me.mana / me.maxMana)) : undefined;
      const au = me?.auras.slice(0, 8).map((a) => [a.id.slice(0, 24), a.kind, a.stacks, Math.min(60, Math.max(0, Math.round(a.remaining * 10) / 10))] as [string, string, number, number]);
      this.link.send({ k: 'ps', p: [p.x, p.y, p.z], yaw: player.yaw, pitch: player.pitch, ch: player.charge, w: s.get(S.spells).isWarded(`p${this.my}`), sd, sw: sh.raised && sh.wide, mn, au });
    }

    if (player.fellOut) this.respawnLocal();
    this.updateEnemyMarker();
    // mana, aure e carica dell'avversario cambiano di continuo: il HUD si aggiorna ogni frame (scrive solo se cambia)
    this.refreshHud();

    this.phaseT += dt;
    if (this.phase === 'countdown') {
      const left = Math.ceil(COUNTDOWN - this.phaseT);
      if (left !== this.lastCountdownShown && left > 0) {
        this.lastCountdownShown = left;
        s.get(S.hud).message(String(left), 800);
        s.get(S.audio).play('ui-tick');
      }
    }
    if (!this.isHost) return;
    if (this.phase === 'countdown' && this.phaseT >= COUNTDOWN) this.setPhase('fight');
    else if (this.phase === 'roundEnd' && this.phaseT >= ROUND_END) {
      this.round++;
      this.startCountdown(true);
    }
    this.broadcastAcc += dt;
    if (this.broadcastAcc > 1 && this.peerPresent) {
      this.broadcastAcc = 0;
      this.broadcast();
    }
  }

  exit(): void {
    const s = this.game.services;
    this.link?.close();
    this.link = null;
    this.remote?.dispose(s.get(S.render).scene);
    this.remote = null;
    if (this.remoteShield) {
      s.get(S.render).scene.remove(this.remoteShield.mesh);
      this.remoteShield.dispose();
      this.remoteShield = null;
    }
    s.get(S.shield).enabled = true;
    s.get(S.shield).reset();
    this.offTargets.forEach((f) => f());
    this.offTargets = [];
    this.offCombat?.();
    this.offCombat = null;
    s.get(S.targets).clear();
    const combat = s.get(S.combat);
    combat.remove('p0');
    combat.remove('p1');
    combat.setRules(DEFAULT_RULES);
    const spells = s.get(S.spells);
    spells.clear();
    spells.onLocalCast = null;
    spells.onLocalRelease = null;
    this.offDomains?.();
    this.offDomains = null;
    const meleeSys = s.tryGet(S.melee);
    if (meleeSys) meleeSys.onRemoteStrike = null;
    spells.remoteCastFilter = null;
    spells.mode = 'sandbox';
    spells.casterId = 'local';
    spells.enabled = true;
    s.get(S.player).despawn();
    s.get(S.player).canMove = true;
    s.get(S.hud).setDuel(null);
    s.get(S.hud).matchEnd(null);
    s.get(S.hud).setRoom(null);
    s.get(S.hud).setEnemyMarker(null);
    this.roomCode = '';
    this.roomUrl = '';
  }

  /** segno sopra il nemico, o freccia sul bordo che punta verso di lui quando non è inquadrato */
  private updateEnemyMarker(): void {
    const hud = this.game.services.get(S.hud);
    const show = !!this.remote && (this.peerPresent || !!this.link?.isBot) && this.phase !== 'waiting' && this.phase !== 'matchEnd';
    if (!show) return hud.setEnemyMarker(null);
    const render = this.game.services.get(S.render);
    const cam = render.camera;
    const v = this.remote!.center(this.markerTmp);
    v.y += 1.25; // sopra il cappello
    v.applyMatrix4(cam.matrixWorldInverse);
    const camX = v.x;
    const camY = v.y;
    const behind = v.z > 0;
    v.applyMatrix4(cam.projectionMatrix);
    const el = render.renderer.domElement;
    hud.setEnemyMarker(placeMarker(v.x, v.y, camX, camY, behind, el.clientWidth, el.clientHeight, 34, this.marker));
  }
}

