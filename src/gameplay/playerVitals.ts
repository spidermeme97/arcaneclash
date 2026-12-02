// Vita del giocatore nella sandbox, SOLO quando ci sono nemici (modulo A). Il giocatore diventa il bersaglio
// 'local' (come nell'allenamento e nel duello): i colpi degli incantesimi veri dei nemici passano dal nucleo
// di combattimento (vittima autorevole), lo scudo direzionale para. A zero cade e dopo PLAYER_RESPAWN_S
// rinasce al punto di vista più lontano dai nemici, con un attimo di protezione.
// Il ciclo caduto → in piedi è puro e testato (src/combat/playerLife.ts).
import type { GameContext } from '../game/context';
import { S } from '../game/context';
import type { Hit } from './targets';
import { DEFAULT_SHIELD } from './shield';
import { hitstop } from './hitstop';
import type { HudMeter, MeterState } from '../systems/ui/meters';
import { t } from '../systems/ui/i18n';
import { PLAYER_RESPAWN_S, createPlayerLife, playerFell, playerHittable, tickPlayerLife } from '../combat';

const HP_COLOR = '#e0574a';
/** sotto questa frazione di vita la barra pulsa */
const LOW_HP = 0.3;

export class PlayerVitals {
  private life = createPlayerLife();
  private untarget: (() => void) | null = null;
  private offCombat: (() => void) | null = null;
  private meter: HudMeter | null = null;
  private lastHp = -1;
  private lastMax = -1;
  private hpText = '';
  /** stato della barra riusato a ogni frame */
  private readonly meterState: MeterState = { value: 1, text: '', pulse: false, dim: false };
  active = false;

  /** `respawnIndex` sceglie il punto di vista dove rinascere (il più lontano dai nemici). */
  constructor(private game: GameContext, private respawnIndex: () => number) {}

  /** Il giocatore è in piedi (i nemici lo cercano). */
  get alive(): boolean {
    return this.active ? !this.life.down : true;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    const s = this.game.services;
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    const shield = s.get(S.shield);
    const combat = s.get(S.combat);
    const id = spells.casterId;
    combat.ensure(id);
    combat.reset(id);
    this.life = createPlayerLife();
    this.untarget = s.get(S.targets).add({
      id,
      authoritative: true,
      radius: 0.45,
      halfHeight: 0.9,
      center: (out) => player.center(out),
      warded: () => spells.isWarded(id),
      shieldBlocks: (v) => playerHittable(this.life) && shield.blocks(v),
      onShieldHit: (hit, splash) => this.shieldHit(hit, splash),
      reflects: () => playerHittable(this.life) && shield.inPerfectWindow(),
      onHit: (hit) => this.hit(hit),
      push: (dv) => {
        if (!this.life.down) player.knockback(dv);
      },
      teleport: (c) => {
        if (!this.life.down) player.warpTo(c.clone().setY(c.y - 0.9));
      },
    });
    this.offCombat = this.game.events.on('combat', (e) => {
      if (e.type === 'death' && e.targetId === s.get(S.spells).casterId) this.fall();
    });
    this.meter = s.get(S.hud).meters.get('player-hp', { label: t('enemies.hp'), color: HP_COLOR, order: 0, icon: 'm-heart' });
    this.meter.el.classList.add('player-hp');
    this.meter.setLabel(t('enemies.hp'));
    this.meter.show(true);
    this.lastHp = -1;
  }

  stop(): void {
    if (!this.active) return;
    const s = this.game.services;
    if (this.life.down) this.standUp(false);
    this.active = false;
    this.untarget?.();
    this.untarget = null;
    this.offCombat?.();
    this.offCombat = null;
    this.meter?.show(false);
    s.get(S.combat).reset(s.get(S.spells).casterId);
  }

  /** Vita piena (tasto R): se era a terra si rialza dove si trova. */
  reset(): void {
    if (!this.active) return;
    const s = this.game.services;
    if (this.life.down) this.standUp(false);
    s.get(S.combat).reset(s.get(S.spells).casterId);
    this.life = createPlayerLife();
  }

  private hit(hit: Hit): void {
    if (!playerHittable(this.life)) return;
    const s = this.game.services;
    const player = s.get(S.player);
    if (hit.knockback.lengthSq() > 0) player.knockback(hit.knockback);
    const res = s.get(S.combat).hit(s.get(S.spells).casterId, hit);
    if (res.dealt > 0) {
      s.get(S.render).hurt(Math.min(0.8, res.dealt / 40));
      s.get(S.audio).play('hurt');
      player.addTrauma(0.35);
      if (res.dealt >= 18) hitstop(this.game.loop, 60);
    }
  }

  /** Colpo parato dallo scudo: stamina; dai danni ad area passa una piccola parte (come nel duello). */
  private shieldHit(hit: Hit, splash: boolean): void {
    if (!playerHittable(this.life)) return;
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
    if (splash && !res.perfect && hit.damage > 0) s.get(S.combat).hit(s.get(S.spells).casterId, hit, false);
  }

  private fall(): void {
    if (!this.active || !playerFell(this.life)) return;
    const s = this.game.services;
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    spells.clear();
    spells.enabled = false;
    player.canMove = false;
    s.get(S.shield).enabled = false;
    s.get(S.shield).reset();
    player.addTrauma(0.7);
    s.get(S.render).hurt(1);
    s.get(S.audio).play('boom-small', { volume: 0.7 });
    s.get(S.hud).message(t('enemies.fallen'), PLAYER_RESPAWN_S * 1000);
  }

  /** In piedi: al punto di vista più lontano dai nemici (`teleport`) o dove si trova. */
  private standUp(teleport: boolean): void {
    const s = this.game.services;
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    if (teleport) player.teleport(s.get(S.world).anchors, this.respawnIndex());
    s.get(S.combat).reset(spells.casterId);
    spells.enabled = true;
    player.canMove = true;
    s.get(S.shield).enabled = true;
  }

  fixedUpdate(dt: number): void {
    if (!this.active) return;
    if (tickPlayerLife(this.life, dt)) {
      this.standUp(true);
      const s = this.game.services;
      s.get(S.hud).message(t('enemies.respawn'), 1200);
      s.get(S.audio).play('magic');
    }
  }

  /** Barra della vita (il DOM cambia solo se cambia il numero). */
  update(): void {
    if (!this.active || !this.meter) return;
    const s = this.game.services;
    const me = s.get(S.combat).get(s.get(S.spells).casterId);
    if (!me) return;
    const hp = Math.max(0, Math.ceil(me.hp));
    if (hp !== this.lastHp || me.maxHp !== this.lastMax) {
      this.lastHp = hp;
      this.lastMax = me.maxHp;
      this.hpText = `${hp}/${me.maxHp}`;
    }
    const frac = me.maxHp > 0 ? me.hp / me.maxHp : 0;
    const st = this.meterState;
    st.value = frac;
    st.text = this.hpText;
    st.pulse = !this.life.down && frac < LOW_HP;
    st.dim = this.life.down;
    this.meter.set(st);
  }
}
