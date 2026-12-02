// Sistema del corpo a corpo ("Presa & Impatto"): il ponte tra le regole pure (src/combat/melee.ts e
// vigor.ts) e il gioco. Consuma solo intenti:
//   · { type: 'action', id: 'melee' }        → colpo (tasto T / tasto centrale del mouse)
//   · { type: 'action', id: 'weapon-next' }  → arma successiva (tasto B)
//   · { type: 'gesture', id: 'jab' }         → colpo con la mano (pugno chiuso spinto verso la webcam)
// Il colpo è un cono davanti al giocatore contro i bersagli (S.targets) con un Hit normale: funziona su
// creature, nemici e manichini; un piccolo pieces.explode nel punto d'impatto smuove i pezzi distruttibili.
// Vigore: costa per colpi e scatto (aggancio `canDash` del controller), si vede nella barra `vigor`.
// Scintilla: indicatore discreto attorno al mirino; vale anche per gli incantesimi caricati
// (rilascio appena la carica è piena → potenza ×2,5 con addPowerModifier).
import * as THREE from 'three';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { FrameContext } from '../../kernel/loop';
import type { WeaponDefinition } from '../../sdk';
import type { HandSlot, InputFrame } from '../../systems/input/intents';
import type { HudMeter } from '../../systems/ui/meters';
import { h } from '../../systems/ui/dom';
import { loc, t } from '../../systems/ui/i18n';
import type { Hit, Target } from '../targets';
import { hitstop } from '../hitstop';
import {
  type CombatEvent,
  type MeleeEvent,
  type MeleeWeaponStats,
  type StrikeKind,
  SPARK_MULT,
  VIGOR_DASH_COST,
  breakShields,
  chargeSpark,
  coneHit,
  confirmImpact,
  createMelee,
  createVigor,
  nullifyOneAura,
  pressMelee,
  resetMelee,
  resetVigor,
  ruleApplies,
  sparkProgress,
  spendVigor,
  strikePhase,
  tickMelee,
  tickVigor,
  vigorFraction,
  vigorAllows,
  drainVigor,
  VIGOR_SPRINT_PER_S,
} from '../../combat';
import { WeaponModel } from './weaponModel';

/** modalità in cui il corpo a corpo è attivo (nel duello il colpo viaggia in rete: vedi onRemoteStrike) */
const MELEE_MODES = new Set(['sandbox', 'training', 'duel', 'ffa']);
/** altezza del punto da cui parte il colpo (m sopra i piedi) */
const STRIKE_HEIGHT = 1.35;
/** bersagli colpiti al massimo da un colpo */
const MAX_TARGETS = 3;
/** dopo un jab, per quanto (s) uno Strappo della stessa mano è solo il pugno che torna indietro */
const JAB_PULL_GUARD_S = 0.8;
/** id dell'aura/incantesimo usati nei colpi (numeri volanti, eventi) */
const MELEE_SPELL_PREFIX = 'melee-';
/** secondi tra due avvisi "senza fiato" */
const WINDED_HINT_S = 1.5;

/** Ordina le armi per il giro con B. */
function byOrder(a: WeaponDefinition, b: WeaponDefinition): number {
  return a.order - b.order || a.id.localeCompare(b.id);
}

export class MeleeSystem {
  readonly vigor = createVigor();
  readonly state = createMelee();
  /** arma in mano (null finché i contenuti non ne hanno nessuna) */
  weapon: WeaponDefinition | null = null;
  private stats: MeleeWeaponStats | null = null;
  private events: MeleeEvent[] = [];
  private combatOut: CombatEvent[] = [];
  /** tempo del corpo a corpo (passo fisso: si ferma con la pausa e rallenta col fermo-immagine) */
  private time = 0;
  /** orologio reale per i gesti e la Scintilla dei lanci */
  private clock = 0;
  private strikeCount = 0;
  /** id del colpo in corso (i colpi su più bersagli e l'Eco hanno id diversi) */
  private strikeId = '';
  private lastJab: Record<HandSlot, number> = { main: -Infinity, off: -Infinity };
  private fullAt: Record<HandSlot, number> = { main: -Infinity, off: -Infinity };
  private castSparkPending = false;
  /** duello: un colpo ha raggiunto un bersaglio remoto (non autorevole qui): lo si manda alla vittima */
  onRemoteStrike: ((targetId: string, hit: Hit) => void) | null = null;
  private windedHintAt = -Infinity;
  private hintShown = false;
  private meter: HudMeter | null = null;
  private readonly model = new WeaponModel();
  private indicator: HTMLDivElement | null = null;
  private lastIndicator = { k: -2, open: false };
  // temporanei riusati
  private origin = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private center = new THREE.Vector3();
  private point = new THREE.Vector3();
  private kb = new THREE.Vector3();
  private hitList: Array<{ target: Target; dist: number }> = [];

  constructor(private game: GameContext) {}

  /** Collega tutto (dopo che tutti i servizi esistono): regole di gioco e interfaccia. */
  attach(): void {
    this.connect();
    this.mountUi();
  }

  /** Interfaccia: modello in prima persona, barra del vigore, indicatore della Scintilla. */
  mountUi(): void {
    const s = this.game.services;
    s.get(S.render).camera.add(this.model.group);
    this.indicator = h('div', { class: 'melee-spark hidden' }, h('div', { class: 'melee-spark-ring' }));
    this.game.uiRoot.append(this.indicator);
    this.meter = s.get(S.hud).meters.get('vigor', { label: t('melee.vigor'), color: '#f2b84b', order: 20, icon: 'm-vigor' });
    this.meter.show(false);
  }

  /** Regole: scatto col vigore, reset, Scintilla sui lanci caricati, armi dai contenuti. */
  connect(): void {
    const s = this.game.services;
    const player = s.get(S.player);
    // scatto: parte solo con abbastanza vigore, e lo spende
    player.canDash = () => {
      if (!this.active()) return true;
      if (vigorAllows(this.vigor, VIGOR_DASH_COST)) return true;
      this.windedHint(true);
      return false;
    };
    // corsa: senza fiato si cammina
    player.canSprint = () => {
      if (!this.active() || !this.vigor.winded) return true;
      this.windedHint();
      return false;
    };
    this.game.events.on('player.dash', () => {
      if (this.active()) spendVigor(this.vigor, VIGOR_DASH_COST);
    });
    this.game.events.on('mode.changed', () => this.reset());
    this.game.events.on('scene.reset', () => this.reset());
    // Scintilla sui lanci caricati: rilascio appena la carica è piena
    s.get(S.spells).addPowerModifier((c) => {
      if (!c.local || c.spell.cast.mode !== 'charge' || c.charge < 1 || !this.active()) return 1;
      if (!chargeSpark(this.fullAt.main, this.clock) && !chargeSpark(this.fullAt.off, this.clock)) return 1;
      this.castSparkPending = true;
      return SPARK_MULT;
    });
    this.game.content.weapons.onChange(() => this.pickWeapon(this.weapon?.id ?? null));
    this.pickWeapon(null);
  }

  /** Il corpo a corpo è attivo ora (modalità giusta, giocatore in gioco). */
  active(): boolean {
    const s = this.game.services;
    const mode = s.get(S.modes).current?.id;
    return !!mode && MELEE_MODES.has(mode) && s.get(S.player).spawned && s.get(S.spells).enabled;
  }

  reset(): void {
    resetMelee(this.state);
    resetVigor(this.vigor);
    this.events.length = 0;
    this.fullAt.main = this.fullAt.off = -Infinity;
    this.lastJab.main = this.lastJab.off = -Infinity;
  }

  /** Arma successiva (giro ordinato). */
  nextWeapon(): void {
    const list = this.game.content.weapons.list().sort(byOrder);
    if (list.length === 0) return;
    const i = this.weapon ? list.findIndex((w) => w.id === this.weapon!.id) : -1;
    this.setWeapon(list[(i + 1) % list.length]!);
    const s = this.game.services;
    s.get(S.hud).message(loc(this.weapon!.name), 900);
    s.get(S.audio).play('ui-confirm', { volume: 0.6, pitch: 0.9 });
  }

  private pickWeapon(id: string | null): void {
    const list = this.game.content.weapons.list().sort(byOrder);
    const w = (id && list.find((x) => x.id === id)) || list[0] || null;
    if (w) this.setWeapon(w);
  }

  private setWeapon(w: WeaponDefinition): void {
    this.weapon = w;
    this.stats = w;
    resetMelee(this.state);
    this.model.setWeapon(w);
  }

  // ───────────── intenti (ogni frame, PRIMA dei lanci) ─────────────
  handleInput(frame: InputFrame, realDt: number): void {
    this.clock += realDt;
    const spells = this.game.services.get(S.spells);
    // carica piena: da quando? (per la Scintilla sui lanci caricati)
    for (const hand of HANDS) {
      if (spells.charge(hand) >= 1) {
        if (this.fullAt[hand] === -Infinity) this.fullAt[hand] = this.clock;
      } else this.fullAt[hand] = -Infinity;
    }
    if (!this.active() || !this.game.services.get(S.input).gameplayEnabled) return;
    const evs = frame.events;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i]!;
      if (e.type === 'action' && e.phase === 'begin') {
        if (e.id === 'melee') this.press(false);
        else if (e.id === 'weapon-next') this.nextWeapon();
      } else if (e.type === 'gesture') {
        if (e.id === 'jab') {
          this.lastJab[e.hand] = this.clock;
          this.press(true);
          // il pugno chiuso aveva iniziato a caricare un incantesimo: il colpo ne prende il posto
          evs.push({ type: 'cast', phase: 'cancel', source: 'hands', hand: e.hand });
        } else if (e.id === 'pull' && this.clock - this.lastJab[e.hand] < JAB_PULL_GUARD_S) {
          // il pugno che torna indietro dopo un jab non è uno Strappo: l'intento si consuma qui
          evs.splice(i, 1);
          i--;
        }
      }
    }
  }

  private press(hands: boolean): void {
    if (!this.stats) return;
    // senza fiato niente colpi: si aspetta di riprendere fiato
    if (this.vigor.winded) {
      this.windedHint(true);
      return;
    }
    this.state.hands = hands;
    pressMelee(this.state, this.stats, this.vigor, this.time, this.events);
    this.flushEvents();
  }

  // ───────────── passo fisso ─────────────
  fixedUpdate(dt: number): void {
    this.time += dt;
    tickVigor(this.vigor, dt);
    if (this.active() && this.game.services.get(S.player).sprinting) drainVigor(this.vigor, VIGOR_SPRINT_PER_S, dt);
    if (!this.stats) return;
    tickMelee(this.state, this.stats, this.vigor, this.time, this.events);
    this.flushEvents();
  }

  private flushEvents(): void {
    const evs = this.events;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i]!;
      if (e.type === 'swing') this.onSwing(e.kind, e.step, e.spark, e.winded);
      else if (e.type === 'impact') {
        const connected = this.strike(e.damage, e.knockback, e.kind, e.spark, false);
        confirmImpact(this.state, connected, this.time);
      } else this.strike(e.damage, e.knockback, 'heavy', false, true);
    }
    evs.length = 0;
  }

  private onSwing(kind: StrikeKind, step: number, spark: boolean, winded: boolean): void {
    const s = this.game.services;
    const player = s.get(S.player);
    this.strikeId = `${MELEE_SPELL_PREFIX}${++this.strikeCount}`;
    this.model.swing(kind, step);
    s.get(S.audio).play('whoosh', { position: player.position, volume: kind === 'heavy' ? 0.7 : 0.45, pitch: (kind === 'heavy' ? 0.8 : 1.25) * (winded ? 0.8 : 1) });
    if (spark) {
      this.model.pulse(1);
      s.get(S.hud).message(t('melee.spark'), 700);
    }
    if (winded) this.windedHint();
  }

  /**
   * Colpo nel cono davanti al giocatore. Ritorna true se ha preso qualcosa (bersaglio o pezzi):
   * solo allora si apre la finestra della Scintilla e il terzo colpo arma l'Eco.
   */
  private strike(damage: number, knockback: number, kind: StrikeKind, spark: boolean, echo: boolean): boolean {
    const w = this.weapon;
    const stats = this.stats;
    if (!w || !stats || !this.active()) return false;
    const s = this.game.services;
    const player = s.get(S.player);
    const targets = s.get(S.targets);
    const casterId = s.get(S.spells).casterId;
    const origin = this.origin.copy(player.position);
    origin.y += STRIKE_HEIGHT;
    const cp = Math.cos(player.pitch);
    const dir = this.dir.set(-Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp).normalize();

    // bersagli nel cono, i più vicini prima
    const list = this.hitList;
    list.length = 0;
    for (const t of targets.list()) {
      if (t.id === casterId || t.id === player.id) continue;
      t.center(this.center);
      const d = coneHit(this.center.x - origin.x, this.center.y - origin.y, this.center.z - origin.z, dir.x, dir.y, dir.z, w.reach, w.arc, t.radius + t.halfHeight * 0.3);
      if (d >= 0) list.push({ target: t, dist: d });
    }
    list.sort((a, b) => a.dist - b.dist);
    if (list.length > MAX_TARGETS) list.length = MAX_TARGETS;

    const rule = ruleApplies(stats, kind);
    const id = echo ? `${this.strikeId}-eco` : this.strikeId;
    let connected = false;
    for (const { target } of list) {
      target.center(this.center);
      // punto d'impatto: sulla superficie rivolta verso il giocatore
      const p = this.point.copy(this.center).sub(origin);
      const len = p.length() || 1;
      p.multiplyScalar(Math.max(0, len - target.radius) / len).add(origin);
      const kbv = this.kb.copy(dir).setY(0).normalize().multiplyScalar(knockback);
      kbv.y = knockback * 0.25;
      const hit: Hit = {
        castId: id,
        spellId: `${MELEE_SPELL_PREFIX}${w.id}`,
        casterId,
        damage,
        knockback: kbv.clone(),
        slowSeconds: 0,
        point: p.clone(),
        charge: 1,
        crit: spark,
      };
      // lo Scudo a bolla e lo scudo direzionale parano i colpi, tranne il pesante del Guanto Granitico
      const pierce = rule && stats.rule === 'breakShield';
      if (!pierce && (target.warded() || target.shieldBlocks?.(dir))) {
        if (targets.applyBlocked(target, hit, false)) s.get(S.vfx).burst('ward-hit', p, { count: 0.8 });
        s.get(S.audio).play('ward', { position: p, volume: 0.5 });
        continue;
      }
      if (rule) this.applyRule(target, stats.rule!);
      if (targets.apply(target, hit)) connected = true;
      else if (!target.authoritative) {
        connected = true; // qui solo visivo: il danno lo applica la vittima
        this.onRemoteStrike?.(target.id, hit);
      }
    }

    // pezzi distruttibili nel punto d'impatto (muri, staccionate, cristalli...)
    const ray = s.get(S.physics).raycast(origin, dir, w.reach, player.character?.body ?? null);
    if (ray) {
      const pieces = s.get(S.pieces);
      const heavy = kind === 'heavy' || echo;
      const moved = pieces.explode(ray.point, heavy ? 1.2 : 0.8, (heavy ? 6 : 3.5) * (spark ? 1.6 : 1), 0.25, 0);
      if (moved > 0) {
        connected = true;
        if (list.length === 0) this.point.set(ray.point.x, ray.point.y, ray.point.z);
      }
    }
    if (connected) this.feedback(kind, spark, echo);
    return connected;
  }

  /** Regola dell'arma sul bersaglio (solo se questo client ne decide il danno). */
  private applyRule(target: Target, rule: NonNullable<MeleeWeaponStats['rule']>): void {
    if (!target.authoritative) return;
    const combat = this.game.services.get(S.combat);
    const unit = combat.get(target.id);
    if (!unit) return;
    const out = this.combatOut;
    out.length = 0;
    const done = rule === 'nullify' ? nullifyOneAura(unit, out) !== null : breakShields(unit, out) > 0;
    for (const e of out) this.game.events.emit('combat', e);
    out.length = 0;
    if (done) {
      const s = this.game.services;
      s.get(S.hud).message(t(rule === 'nullify' ? 'melee.nullified' : 'melee.shieldBroken'), 700);
      s.get(S.audio).play('crack', { position: this.point, volume: 0.6 });
    }
  }

  /** Lampo, scossa, fermo-immagine e suono dell'impatto (più forti per pesante, Eco e Scintilla). */
  private feedback(kind: StrikeKind, spark: boolean, echo: boolean): void {
    const s = this.game.services;
    const vfx = s.get(S.vfx);
    const audio = s.get(S.audio);
    const player = s.get(S.player);
    const p = this.point;
    const heavy = kind === 'heavy';
    const glow = this.weapon?.glow ?? '#ffd27a';
    vfx.burst('sparks', p, { count: spark ? 2.2 : heavy ? 1.2 : 0.7, color: spark ? '#fff2a8' : glow });
    vfx.burst('dust', p, { count: heavy ? 0.7 : 0.35 });
    if (echo) {
      vfx.shockwave(p, 1.4, glow, 0.35);
      audio.play('boom-small', { position: p, volume: 0.55, pitch: 1.3 });
    } else {
      audio.play(heavy ? 'punch-heavy' : 'punch-light', { position: p, volume: heavy ? 0.8 : 0.7 });
    }
    if (spark) {
      vfx.flashLight(p, '#ffe08a', 6, 8, 0.25);
      vfx.shockwave(p, 2, '#fff2a8', 0.3);
      audio.play('spark', { position: p, volume: 0.9 });
      const reduce = this.game.settings.get().reduceFlashes;
      const render = s.get(S.render);
      render.flash(reduce ? 0.05 : 0.18, '#fff2c0');
      // impact frame: due disegni a due toni, come nelle tavole d'azione (mai con "riduci i lampi")
      if (!reduce) render.impact(2, '#fff2c0');
      render.distort(p, 2.6, 0.9, 0.35);
    }
    this.model.pulse(spark ? 1 : 0.5);
    player.addTrauma(spark ? 0.32 : heavy || echo ? 0.18 : 0.08);
    hitstop(this.game.loop, spark ? 90 : heavy ? 55 : echo ? 40 : 28);
  }

  private windedHint(refused = false): void {
    // un colpo rifiutato fa sempre un piccolo suono sordo (si capisce subito che non è partito)
    if (refused) {
      this.game.services.get(S.audio).play('ui-tick', { volume: 0.5, pitch: 0.55 });
      // la barra del vigore lampeggia: è lei che dice perché
      const el = this.meter?.el;
      if (el) {
        el.classList.remove('vigor-refused');
        void el.offsetWidth;
        el.classList.add('vigor-refused');
      }
    }
    if (this.clock - this.windedHintAt < WINDED_HINT_S) return;
    this.windedHintAt = this.clock;
    this.game.services.get(S.hud).message(t('melee.winded'), 700);
  }

  // ───────────── presentazione (ogni frame) ─────────────
  update(ctx: FrameContext): void {
    const s = this.game.services;
    const player = s.get(S.player);
    const on = this.active();
    // barra del vigore: mai nascosta dalle impostazioni grafiche (è un'informazione di gioco)
    if (this.meter) {
      this.meter.show(on);
      if (on) this.meter.set({ value: vigorFraction(this.vigor), text: `${Math.round(this.vigor.value)}`, dim: this.vigor.winded });
    }
    if (on && !this.hintShown) {
      this.hintShown = true;
      const touch = document.documentElement.classList.contains('touch-on');
      this.game.events.emit('toast', { text: t(touch ? 'melee.hint.touch' : 'melee.hint'), short: t('melee.hint.short'), ms: 6000 });
    }
    if (this.castSparkPending) {
      this.castSparkPending = false;
      s.get(S.hud).message(t('melee.castSpark'), 800);
      s.get(S.audio).play('spark', { volume: 0.8 });
      if (!this.game.settings.get().reduceFlashes) s.get(S.render).impact(2, '#fff2c0');
    }
    // modello in prima persona: a mani nude con le mani 3D lo fa già la tua mano vera
    const handsBare = player.inputMode === 'hands' && this.weapon?.model === 'fist';
    this.model.group.visible = on && player.view === 'first' && !handsBare;
    if (this.model.group.visible) this.model.update(strikePhase(this.state, this.time), ctx.time, 0, ctx.realDt);
    this.updateIndicator(on);
  }

  /** Anello discreto attorno al mirino: si stringe verso la finestra della Scintilla e si accende quando è aperta. */
  private updateIndicator(on: boolean): void {
    if (!this.indicator) return;
    let k = on ? sparkProgress(this.state, this.time) : -1;
    // carica piena di un incantesimo: la finestra del rilascio perfetto è aperta
    if (on && k < 0 && (chargeSpark(this.fullAt.main, this.clock) || chargeSpark(this.fullAt.off, this.clock))) k = 1;
    const open = k >= 1;
    const q = Math.round(k * 20) / 20;
    if (q === this.lastIndicator.k && open === this.lastIndicator.open) return;
    this.lastIndicator.k = q;
    this.lastIndicator.open = open;
    this.indicator.classList.toggle('hidden', q < 0);
    this.indicator.classList.toggle('open', open);
    if (q >= 0) this.indicator.style.setProperty('--k', String(q));
  }
}

const HANDS: readonly HandSlot[] = ['main', 'off'];
