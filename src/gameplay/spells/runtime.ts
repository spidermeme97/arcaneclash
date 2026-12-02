// Runtime degli incantesimi: selezione, ricarica, carica, canalizzazione, lancio locale e remoto.
// Gestisce il ciclo di vita UNA volta per tutti; gli incantesimi sono solo dati + primitive.
//
// Due mani: la mano principale (`main`) e la mano libera (`off`) hanno ciascuna il proprio incantesimo
// selezionato, la propria carica e il proprio canale. La ricarica (cooldown) è per incantesimo e condivisa:
// conviene lanciare due incantesimi DIVERSI con le due mani (fuoco + gelo…), non lo stesso due volte.
//
// Le REGOLE del lancio (ricariche, cariche, ricarica globale, mana, stordito/silenziato) non stanno qui:
// le decide il nucleo di combattimento (src/combat, via S.combat) sul combattente `casterId`.
// Qui restano il ciclo di vita (carica, canale, rilascio), la coda di lancio e la rete.
import { clearNails } from '../effects/arcana';
import type { MarkHandle } from '../../systems/vfx/vfx';
import * as THREE from 'three';
import type { EffectSpec, SpellDefinition } from '../../sdk';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import { Rng } from '../../kernel/rng';
import { log } from '../../kernel/log';
import type { HandSlot, InputFrame, Vec2 } from '../../systems/input/intents';
import type { LoopHandle } from '../../adapters/audio/audio';
import type { OrbHandle } from '../../systems/vfx/vfx';
import type { Aim } from '../../systems/player/controller';
import type { EffectRegistry } from '../effects/registry';
import type { ActiveEffect, CastInfo, EffectContext } from '../effects/types';
import { ComboTracker, type ComboRule } from '../combos';
import type { DeniedReason } from '../../combat/types';
import { CAST_QUEUE_WINDOW_S } from '../../combat/rules';

export interface CastMessage {
  castId: string;
  spellId: string;
  casterId: string;
  charge: number;
  origin: [number, number, number];
  dir: [number, number, number];
  point: [number, number, number] | null;
  /** potenza del lancio (moltiplicatore del danno), se diversa da 1 */
  pw?: number;
}

interface Charging {
  spell: SpellDefinition;
  start: number;
  loop: LoopHandle;
  orb: OrbHandle;
}

interface Running {
  effect: ActiveEffect;
  cast: CastInfo;
}

/** Lancio negato per pochi decimi (ricarica/GCD): parte da solo appena pronto (coda di WoC). */
interface QueuedCast {
  spellId: string;
  hand: HandSlot;
  /** 'cast' = incantesimo istantaneo della barra; 'gesture' = gesto di movimento o runa */
  kind: 'cast' | 'gesture';
  gestureId: string;
  strength: number;
  ndc: Vec2;
  expires: number;
}

/** Stato di una mano che lancia. */
interface CasterSlot {
  hand: HandSlot;
  selected: string | null;
  charging: Charging | null;
  /** id del lancio canalizzato in corso da questa mano */
  channel: string | null;
  /** canale lanciato da un gesto: si chiude da solo a questo tempo */
  channelEndAt: number;
  wheelOpen: boolean;
}

let castCounter = 0;
/** distanza (m) del punto di combo quando il mirino non colpisce niente */
const COMBO_SKY_DISTANCE = 40;
const UP = new THREE.Vector3(0, 1, 0);

/** Cosa sa un modificatore della potenza di un lancio. */
export interface CastPowerContext {
  spell: SpellDefinition;
  castId: string;
  casterId: string;
  charge: number;
  /** lanciato dal giocatore di questo client */
  local: boolean;
}

export class SpellSystem {
  /** telegrafo del punto di mira (incantesimi "a punto") e vettore riusato */
  private aimMark: MarkHandle | null = null;
  private markTmp = new THREE.Vector3();
  mode: 'sandbox' | 'duel' = 'sandbox';
  casterId = 'local';
  /** false durante menu, conti alla rovescia, morte */
  enabled = true;
  onLocalCast: ((m: CastMessage) => void) | null = null;
  /**
   * Modificatori della potenza dei lanci: ognuno ritorna un moltiplicatore del danno (1 = nessun effetto).
   * Li registrano i moduli (colpo perfetto, intonazione, classi, difficoltà dei bot) con addPowerModifier.
   */
  private powerModifiers: Array<(c: CastPowerContext) => number> = [];
  /** chiamata quando un lancio consuma il contrattacco della parata perfetta */
  onRiposte: ((hand: HandSlot) => void) | null = null;
  /** chiamata quando scatta una combo di elementi */
  onCombo: ((spell: SpellDefinition) => void) | null = null;
  private combos = new ComboTracker();
  /** combo riconosciute che aspettano che il secondo colpo arrivi */
  private pendingCombos: Array<{ spell: SpellDefinition; at: number; hand: HandSlot; ndc: Vec2 }> = [];
  /** chiamata quando un gesto non porta a nessun incantesimo (es. runa non riconosciuta) */
  onGestureFailed: ((gestureId: string) => void) | null = null;
  /** chiamata quando un gesto di movimento lancia il suo incantesimo */
  onGesture: ((gestureId: string, spellId: string, hand: HandSlot) => void) | null = null;
  /** fino a quando (tempo del sistema) il prossimo lancio locale è un contrattacco */
  private riposteUntil = -Infinity;
  onLocalRelease: ((castId: string) => void) | null = null;
  /** notifiche per il HUD (lancio negato: ricarica, mana, stordito…) */
  onDenied: ((hand: HandSlot, spellId: string, reason: DeniedReason) => void) | null = null;
  /** controllo aggiuntivo sui lanci remoti (es. origine vicina all'avversario); false = scartato */
  remoteCastFilter: ((m: CastMessage) => boolean) | null = null;
  /** ultimo lancio remoto per (lanciatore, incantesimo): limita la raffica di un client modificato */
  private remoteLast = new Map<string, number>();

  private time = 0;
  private queued: QueuedCast | null = null;
  private readonly slots: Record<HandSlot, CasterSlot> = {
    main: { hand: 'main', selected: null, charging: null, channel: null, channelEndAt: Infinity, wheelOpen: false },
    off: { hand: 'off', selected: null, charging: null, channel: null, channelEndAt: Infinity, wheelOpen: false },
  };
  private channels = new Map<string, CastInfo>();
  /** lanci canalizzati locali → mano che li tiene (per la ricarica a fine canale) */
  private channelHand = new Map<string, HandSlot>();
  private running: Running[] = [];
  private wards = new Set<string>();
  private aimTmp: Aim | null = null;
  private pointTmp = new THREE.Vector3();

  /** modulo D (classi): filtro degli incantesimi disponibili, impostato da fuori; null = tutti */
  spellFilter: ((s: SpellDefinition) => boolean) | null = null;
  /** grimorio: ordine degli incantesimi nella ruota (più basso = prima); null = per `slot` */
  spellOrder: ((s: SpellDefinition) => number) | null = null;
  /** grimorio: quanti incantesimi stanno nell'anello interno della ruota (le principali); 0 = automatico */
  mainCount = 0;

  constructor(
    private game: GameContext,
    private effects: EffectRegistry,
  ) {}

  // ───────────── selezione ─────────────
  /** Incantesimi disponibili nella modalità corrente, ordinati per slot. */
  available(): SpellDefinition[] {
    return this.game.content.spells
      .list()
      // le combo di elementi non si scelgono: partono da sole
      .filter((s) => s.modes.includes(this.mode) && !s.combo && !s.gestureOnly && (!this.spellFilter || this.spellFilter(s)))
      .sort((a, b) => (this.spellOrder ? this.spellOrder(a) - this.spellOrder(b) : 0) || a.slot - b.slot);
  }

  /** Incantesimo selezionato della mano principale (compatibilità con modalità e HUD). */
  get selected(): string | null {
    return this.slots.main.selected;
  }
  set selected(id: string | null) {
    this.slots.main.selected = id;
  }

  current(hand: HandSlot = 'main'): SpellDefinition | null {
    const list = this.available();
    const want = this.slots[hand].selected;
    const found = list.find((s) => s.id === want);
    if (found) return found;
    // la mano libera, se non ha scelto, parte dal secondo incantesimo (così le due mani differiscono)
    return (hand === 'off' ? list[1] : list[0]) ?? list[0] ?? null;
  }

  select(id: string, hand: HandSlot = 'main'): void {
    const slot = this.slots[hand];
    if (slot.selected === id) return;
    slot.selected = id;
    this.cancelCharge(hand);
    this.game.events.emit('spell.selected', { spellId: id });
    this.game.services.get(S.audio).play('ui-tick');
  }

  selectIndex(i: number, hand: HandSlot = 'main'): void {
    const s = this.available()[i];
    if (s) this.select(s.id, hand);
  }

  private get combat() {
    return this.game.services.get(S.combat);
  }

  cooldownFraction(id: string): number {
    const s = this.game.content.spells.get(id);
    return s ? this.combat.cooldownFraction(this.casterId, s) : 0;
  }

  /** Cariche pronte dell'incantesimo (per il numerino sulla barra). */
  chargesOf(id: string): number {
    const s = this.game.content.spells.get(id);
    return s ? this.combat.charges(this.casterId, s) : 0;
  }

  /** Il mago ha mana a sufficienza per questo incantesimo? */
  affordable(id: string): boolean {
    const s = this.game.content.spells.get(id);
    return !s || this.combat.affordable(this.casterId, s);
  }

  /**
   * Regole di lancio del nucleo. Se il rifiuto è per ricarica o GCD e manca poco, mette il lancio in coda
   * (niente suono di errore: partirà da solo). Ritorna true se si può lanciare subito.
   */
  private gate(spell: SpellDefinition, hand: HandSlot, queue: Omit<QueuedCast, 'expires' | 'spellId' | 'hand'> | null): boolean {
    const r = this.combat.check(this.casterId, spell);
    if (r.ok) return true;
    if (queue && (r.reason === 'cooldown' || r.reason === 'gcd') && r.wait <= CAST_QUEUE_WINDOW_S) {
      this.queued = { ...queue, spellId: spell.id, hand, expires: this.time + r.wait + 0.05 };
      return false;
    }
    this.deny(hand, spell.id, r.reason);
    return false;
  }

  /** Colpito mentre carichi: la carica di ogni mano torna indietro di `fraction` del massimo. */
  pushback(fraction: number): void {
    for (const hand of ['main', 'off'] as const) {
      const c = this.slots[hand].charging;
      if (c) c.start = Math.min(this.time, c.start + fraction * c.spell.cast.maxCharge);
    }
  }

  /** Stordito: perdi cariche e canali in corso. */
  interrupt(): void {
    this.queued = null;
    for (const hand of ['main', 'off'] as const) this.cancelCharge(hand, true);
  }

  /** 0..1 carica della mano indicata. */
  charge(hand: HandSlot): number {
    const c = this.slots[hand].charging;
    if (!c) return 0;
    return Math.min(1, (this.time - c.start) / c.spell.cast.maxCharge);
  }

  /** Carica della mano principale (compatibilità). */
  get chargeLevel(): number {
    return this.charge('main');
  }

  /** La mano sta tenendo un incantesimo canalizzato. */
  channeling(hand: HandSlot): boolean {
    return this.slots[hand].channel !== null;
  }

  isWarded(casterId: string): boolean {
    return this.wards.has(casterId);
  }

  setWard(casterId: string, on: boolean): void {
    if (on) this.wards.add(casterId);
    else this.wards.delete(casterId);
  }

  // ───────────── input (ogni frame) ─────────────
  handleInput(frame: InputFrame): void {
    const hud = this.game.services.get(S.hud);
    for (const e of frame.events) {
      switch (e.type) {
        case 'select':
          this.selectIndex(e.index, e.hand ?? 'main');
          break;
        case 'select-delta': {
          const list = this.available();
          const i = list.findIndex((s) => s.id === this.current()?.id);
          const next = list[(i + e.delta + list.length) % list.length];
          if (next) this.select(next.id);
          break;
        }
        case 'wheel': {
          const hand = e.hand ?? 'main';
          const slot = this.slots[hand];
          const list = this.available();
          if (e.phase === 'open') {
            slot.wheelOpen = true;
            this.cancelCharge(hand);
            hud.wheel.open(list, this.current(hand)?.id ?? null);
          } else if (e.phase === 'update') {
            hud.wheel.point(e.dir);
          } else if (e.phase === 'confirm') {
            const id = hud.wheel.close();
            slot.wheelOpen = false;
            if (id) this.select(id, hand);
            this.game.services.get(S.audio).play('ui-confirm');
          } else {
            hud.wheel.close();
            slot.wheelOpen = false;
          }
          break;
        }
        case 'gesture':
          if (!this.enabled || this.slots[e.hand].wheelOpen) break;
          if (e.phase === 'begin') this.chargeGesture(e.id, e.hand);
          else this.castGesture(e.id, e.hand, e.strength, frame);
          break;
        case 'cast': {
          const hand = e.hand;
          if (!this.enabled || this.slots[hand].wheelOpen) break;
          if (e.phase === 'begin') this.begin(hand, frame);
          else if (e.phase === 'release') this.release(hand, frame);
          else this.cancelCharge(hand, true);
          break;
        }
      }
    }
    this.updateLocalAim(frame, 'main');
    this.updateLocalAim(frame, 'off');
  }

  private aimOf(frame: InputFrame, hand: HandSlot): Vec2 {
    return hand === 'off' && frame.offAim ? frame.offAim : frame.aim;
  }

  private begin(hand: HandSlot, frame: InputFrame): void {
    const spell = this.current(hand);
    if (!spell) return;
    const slot = this.slots[hand];
    if (slot.charging || slot.channel) return;
    // lo stesso incantesimo canalizzato dall'altra mano: non si raddoppia
    const other = this.slots[hand === 'main' ? 'off' : 'main'];
    if (spell.cast.mode === 'channel' && other.channel && this.channels.get(other.channel)?.spellId === spell.id) {
      this.deny(hand, spell.id, 'cooldown');
      return;
    }
    const check = this.combat.check(this.casterId, spell);
    // un incantesimo a carica può iniziare a caricarsi mentre finisce la ricarica: si controlla al rilascio
    const earlyCharge = !check.ok && spell.cast.mode === 'charge' && (check.reason === 'cooldown' || check.reason === 'gcd') && check.wait < spell.cast.maxCharge;
    if (!check.ok && !earlyCharge) {
      if (spell.cast.mode === 'instant') this.gate(spell, hand, { kind: 'cast', gestureId: '', strength: 1, ndc: { ...this.aimOf(frame, hand) } });
      else this.deny(hand, spell.id, check.reason);
      return;
    }
    const player = this.game.services.get(S.player);
    if (spell.cast.mode === 'instant') {
      this.castLocal(spell, 1, false, hand, this.aimOf(frame, hand));
    } else if (spell.cast.mode === 'charge') {
      const audio = this.game.services.get(S.audio);
      const vfx = this.game.services.get(S.vfx);
      const orb = vfx.orb(spell.color, 0.05);
      orb.setPosition(player.castOrigin(hand));
      slot.charging = { spell, start: this.time, loop: audio.loop('charge'), orb };
    } else {
      const id = this.castLocal(spell, 1, true, hand, this.aimOf(frame, hand));
      slot.channel = id;
      this.channelHand.set(id, hand);
    }
  }

  /** Incantesimo associato a un gesto di movimento, tra quelli ammessi nella modalità corrente. */
  spellForGesture(id: string): SpellDefinition | null {
    for (const s of this.game.content.spells.list()) {
      if (!s.modes.includes(this.mode) || s.combo || (this.spellFilter && !this.spellFilter(s))) continue;
      if (s.gesture?.id === id || (s.rune && id === `rune-${s.rune}`)) return s;
    }
    return null;
  }

  /**
   * Gesto di movimento: lancia subito il suo incantesimo con forza `strength` (0..1),
   * annullando l'eventuale carica della stessa mano. I canalizzati durano `gesture.holdS`.
   */
  private castGesture(id: string, hand: HandSlot, strength: number, frame: InputFrame): void {
    const spell = this.spellForGesture(id);
    if (!spell) {
      // runa non riconosciuta (o senza incantesimo in questa modalità): lo diciamo, così si capisce cosa correggere
      if (id.startsWith('rune')) this.onGestureFailed?.(id);
      return;
    }
    const slot = this.slots[hand];
    this.cancelCharge(hand, true);
    if (!this.gate(spell, hand, { kind: 'gesture', gestureId: id, strength, ndc: { ...this.aimOf(frame, hand) } })) return;
    const other = this.slots[hand === 'main' ? 'off' : 'main'];
    if (spell.cast.mode === 'channel' && other.channel && this.channels.get(other.channel)?.spellId === spell.id) {
      this.deny(hand, spell.id, 'cooldown');
      return;
    }
    const charge = Math.max(spell.cast.minCharge / spell.cast.maxCharge, Math.min(1, strength));
    if (spell.cast.mode === 'channel') {
      const castId = this.castLocal(spell, charge, true, hand, this.aimOf(frame, hand));
      slot.channel = castId;
      slot.channelEndAt = this.time + (spell.gesture?.holdS ?? 0.8);
      this.channelHand.set(castId, hand);
    } else {
      this.castLocal(spell, charge, false, hand, this.aimOf(frame, hand));
    }
    this.onGesture?.(id, spell.id, hand);
  }

  /**
   * Gesto che si carica (Arco a due mani): annulla le cariche di entrambe le mani e carica il suo
   * incantesimo sulla mano `hand`; parte al normale rilascio del grilletto di quella mano.
   */
  private chargeGesture(id: string, hand: HandSlot): void {
    const spell = this.spellForGesture(id);
    if (!spell || spell.cast.mode !== 'charge') return;
    this.cancelCharge('main');
    this.cancelCharge('off');
    const check = this.combat.check(this.casterId, spell);
    if (!check.ok && !((check.reason === 'cooldown' || check.reason === 'gcd') && check.wait < spell.cast.maxCharge)) {
      this.deny(hand, spell.id, check.reason);
      return;
    }
    const player = this.game.services.get(S.player);
    const vfx = this.game.services.get(S.vfx);
    const orb = vfx.orb(spell.color, 0.05);
    orb.setPosition(player.castOrigin(hand));
    this.slots[hand].charging = { spell, start: this.time, loop: this.game.services.get(S.audio).loop('charge'), orb };
    this.onGesture?.(id, spell.id, hand);
  }

  private release(hand: HandSlot, frame: InputFrame): void {
    const slot = this.slots[hand];
    if (slot.charging) {
      const { spell } = slot.charging;
      const charge = this.charge(hand);
      this.cancelCharge(hand);
      if (charge >= spell.cast.minCharge && this.gate(spell, hand, null)) this.castLocal(spell, charge, false, hand, this.aimOf(frame, hand));
    }
    if (slot.channel) this.endLocalChannel(hand);
  }

  private deny(hand: HandSlot, spellId: string, reason: DeniedReason): void {
    this.game.events.emit('spell.denied', { spellId, reason });
    this.game.services.get(S.audio).play('ui-tick', { volume: 0.5, pitch: reason === 'mana' ? 0.42 : 0.55 });
    this.onDenied?.(hand, spellId, reason);
  }

  /** Chiude il canale locale di una mano; la ricarica parte ORA (non all'inizio del canale). */
  private endLocalChannel(hand: HandSlot): void {
    const slot = this.slots[hand];
    const id = slot.channel;
    if (!id) return;
    const cast = this.channels.get(id);
    const spellId = cast?.spellId;
    this.releaseCast(id);
    this.onLocalRelease?.(id);
    this.channelHand.delete(id);
    slot.channel = null;
    slot.channelEndAt = Infinity;
    if (spellId) {
      const spell = this.game.content.spells.get(spellId);
      if (spell) this.combat.startCooldown(this.casterId, spell);
    }
  }

  private cancelCharge(hand: HandSlot, alsoChannel = false): void {
    const slot = this.slots[hand];
    if (slot.charging) {
      slot.charging.loop.stop();
      slot.charging.orb.dispose();
      slot.charging = null;
    }
    if (alsoChannel && slot.channel) this.endLocalChannel(hand);
  }

  /** Aggiorna mira e origine degli incantesimi canalizzati locali (seguono la mano/mirino). */
  private updateLocalAim(frame: InputFrame, hand: HandSlot): void {
    const player = this.game.services.get(S.player);
    if (!player.spawned) return;
    const slot = this.slots[hand];
    if (slot.charging) {
      const c = this.charge(hand);
      const origin = player.castOrigin(hand, this.pointTmp);
      slot.charging.orb.setPosition(origin);
      slot.charging.orb.setScale(0.04 + c * 0.16);
      slot.charging.loop.setIntensity(c);
      if (Math.random() < 0.4) this.game.services.get(S.vfx).burst('arcane-trail', origin, { color: slot.charging.spell.color });
      // incantesimi "a punto": anello a terra dove cadrà, che si riempie con la carica
      const sp = slot.charging.spell;
      if (sp.aim.kind === 'point') {
        const aim = (this.aimTmp = player.computeAim(this.aimOf(frame, hand), sp.aim.maxDistance, hand, this.aimTmp ?? undefined));
        const p = this.resolvePoint(aim.point, aim.cameraOrigin, aim.cameraDir, sp.aim.maxDistance, this.markTmp);
        this.aimMark ??= this.game.services.get(S.vfx).marks.acquire();
        this.aimMark.set(p.x, p.y, p.z, 1.2 + c * 1.6, sp.color, c, 0.8);
      }
    }
    player.setCharge(hand, slot.charging ? this.charge(hand) : slot.channel ? 0.7 : 0);
    if (slot.channel) {
      const cast = this.channels.get(slot.channel);
      if (cast) {
        const spell = this.game.content.spells.get(cast.spellId);
        const maxDist = spell?.aim.maxDistance ?? 80;
        const aim = (this.aimTmp = player.computeAim(this.aimOf(frame, hand), maxDist, hand, this.aimTmp ?? undefined));
        cast.origin.copy(aim.origin);
        cast.dir.copy(aim.dir);
        const p = this.resolvePoint(aim.point, aim.cameraOrigin, aim.cameraDir, maxDist, this.pointTmp);
        if (cast.point) cast.point.copy(p);
        else cast.point = p.clone();
      }
    }
  }

  private resolvePoint(point: THREE.Vector3 | null, camO: THREE.Vector3, camD: THREE.Vector3, maxDist: number, out = new THREE.Vector3()): THREE.Vector3 {
    if (point) return out.copy(point);
    const world = this.game.services.get(S.world);
    out.copy(camO).addScaledVector(camD, maxDist);
    out.y = world.heightAt(out.x, out.z);
    return out;
  }

  /** Dopo una parata perfetta: il prossimo lancio entro `seconds` parte a piena carica. */
  grantRiposte(seconds: number): void {
    this.riposteUntil = this.time + seconds;
  }

  /** C'è un contrattacco pronto? */
  get riposteReady(): boolean {
    return this.time < this.riposteUntil;
  }

  /** Lancia un incantesimo del giocatore locale. Ritorna l'id del lancio. */
  castLocal(spell: SpellDefinition, charge: number, held: boolean, hand: HandSlot = 'main', ndc?: Vec2): string {
    if (this.riposteReady) {
      this.riposteUntil = -Infinity;
      charge = 1;
      this.onRiposte?.(hand);
    }
    const player = this.game.services.get(S.player);
    const input = this.game.services.get(S.input);
    const aim = player.computeAim(ndc ?? this.aimOf(input.frame, hand), spell.aim.maxDistance, hand);
    const point =
      spell.aim.kind === 'self'
        ? player.position.clone()
        : spell.aim.kind === 'point'
          ? this.resolvePoint(aim.point, aim.cameraOrigin, aim.cameraDir, spell.aim.maxDistance)
          : aim.point;
    const castId = `${this.casterId}-${++castCounter}-${Math.floor(Math.random() * 1e6)}`;
    // costi e ricarica dal nucleo; i canalizzati ricaricano a fine canale (vedi endLocalChannel),
    // qui solo un blocco breve anti-raffica
    const combat = this.combat;
    if (spell.cast.mode === 'channel') {
      combat.commit(this.casterId, spell, false);
      combat.startCooldown(this.casterId, spell, Math.min(0.25, spell.cooldown));
    } else {
      combat.commit(this.casterId, spell);
    }
    const cast: CastInfo = {
      castId,
      spellId: spell.id,
      casterId: this.casterId,
      isLocal: true,
      color: spell.color,
      charge,
      origin: aim.origin,
      dir: aim.dir,
      point,
      held,
      maxDuration: spell.cast.mode === 'channel' ? spell.cast.maxDuration : 999,
    };
    this.start(spell, cast);
    this.onLocalCast?.({
      castId,
      spellId: spell.id,
      casterId: this.casterId,
      charge,
      origin: aim.origin.toArray() as [number, number, number],
      dir: aim.dir.toArray() as [number, number, number],
      point: point ? (point.toArray() as [number, number, number]) : null,
      pw: this.combat.powerOf(castId) !== 1 ? this.combat.powerOf(castId) : undefined,
    });
    player.addTrauma(0.08 + charge * 0.12);
    player.recoil(hand, 0.4 + charge * 0.6);
    // punto della combo: dove punta il mirino; senza bersaglio (cielo) una distanza fissa uguale per tutti
    // gli incantesimi, così due colpi mirati allo stesso modo combaciano anche se hanno gittate diverse
    if (!spell.combo) {
      const cp = aim.point ? this.pointTmp.copy(aim.point) : this.pointTmp.copy(aim.cameraOrigin).addScaledVector(aim.cameraDir, COMBO_SKY_DISTANCE);
      this.checkCombo(spell, cp, hand, ndc ?? this.aimOf(input.frame, hand));
    }
    this.game.services.get(S.vfx).burst('cast-flash', aim.origin, { color: spell.color });
    return castId;
  }

  private rulesCache: { at: number; mode: string; rules: ComboRule[] } | null = null;

  /** Il tasto di `spellId` chiuderebbe una combo adesso (per il bagliore sulla barra). */
  primed(spellId: string): boolean {
    // regole in cache per mezzo secondo: il HUD chiede ogni frame, niente allocazioni continue
    let c = this.rulesCache;
    if (!c || c.mode !== this.mode || this.time - c.at > 0.5 || this.time < c.at) c = this.rulesCache = { at: this.time, mode: this.mode, rules: this.comboRules() };
    return c.rules.length > 0 && this.combos.primes(spellId, this.time, c.rules);
  }

  /** Regole delle combo ammesse nella modalità corrente (ricalcolate: i contenuti si ricaricano al volo). */
  private comboRules(): ComboRule[] {
    const out: ComboRule[] = [];
    for (const s of this.game.content.spells.list()) {
      if (s.combo && s.modes.includes(this.mode)) out.push({ id: s.id, first: s.combo.first, then: s.combo.then, windowS: s.combo.windowS, radius: s.combo.radius });
    }
    return out;
  }

  /** Dopo un lancio locale: se chiude una combo, la mette in coda (parte dopo `delayS`). */
  private checkCombo(spell: SpellDefinition, point: THREE.Vector3, hand: HandSlot, ndc: Vec2): void {
    const rule = this.combos.record(spell.id, point, this.time, this.comboRules());
    if (!rule) return;
    const combo = this.game.content.spells.get(rule.id);
    if (!combo?.combo) return;
    this.pendingCombos.push({ spell: combo, at: this.time + combo.combo.delayS, hand, ndc: { x: ndc.x, y: ndc.y } });
  }

  /** Lancio ricevuto dalla rete (o dal bot). */
  castRemote(m: CastMessage): void {
    const spell = this.game.content.spells.get(m.spellId);
    if (!spell) {
      log.warn('spells', `incantesimo remoto sconosciuto: ${m.spellId}`);
      return;
    }
    // solo incantesimi ammessi nella modalità corrente (un client modificato non può mandare altro)
    if (!spell.modes.includes(this.mode)) {
      log.warn('spells', `incantesimo remoto non ammesso in ${this.mode}: ${m.spellId}`);
      return;
    }
    // ricarica rispettata (con margine per la latenza; i canalizzati ricaricano a fine canale)
    const key = `${m.casterId}:${m.spellId}`;
    // con le cariche due lanci possono arrivare quasi insieme: basta un intervallo minimo anti-raffica
    const minGap = spell.cast.mode === 'channel' ? 0.25 : spell.charges > 1 ? 0.15 : spell.cooldown * 0.75;
    const last = this.remoteLast.get(key);
    if (last !== undefined && this.time - last < minGap) {
      log.warn('spells', `lancio remoto troppo ravvicinato: ${m.spellId}`);
      return;
    }
    if (this.remoteCastFilter && !this.remoteCastFilter(m)) {
      log.warn('spells', `lancio remoto da un'origine non plausibile: ${m.spellId}`);
      return;
    }
    this.remoteLast.set(key, this.time);
    const cast: CastInfo = {
      castId: m.castId,
      spellId: m.spellId,
      casterId: m.casterId,
      isLocal: false,
      color: spell.color,
      charge: Math.max(0, Math.min(1, m.charge)),
      origin: new THREE.Vector3(...m.origin),
      dir: new THREE.Vector3(...m.dir).normalize(),
      point: m.point ? new THREE.Vector3(...m.point) : null,
      held: spell.cast.mode === 'channel',
      maxDuration: spell.cast.mode === 'channel' ? spell.cast.maxDuration : 999,
    };
    this.start(spell, cast);
  }

  releaseCast(castId: string): void {
    const c = this.channels.get(castId);
    if (c) c.held = false;
    this.channels.delete(castId);
  }

  /** Registra un modificatore della potenza dei lanci; ritorna la funzione per toglierlo. */
  addPowerModifier(fn: (c: CastPowerContext) => number): () => void {
    this.powerModifiers.push(fn);
    return () => {
      this.powerModifiers = this.powerModifiers.filter((f) => f !== fn);
    };
  }

  private start(spell: SpellDefinition, cast: CastInfo): void {
    if (cast.held) this.channels.set(cast.castId, cast);
    if (this.powerModifiers.length > 0) {
      let mult = 1;
      const pc: CastPowerContext = { spell, castId: cast.castId, casterId: cast.casterId, charge: cast.charge, local: cast.isLocal };
      for (const m of this.powerModifiers) mult *= Math.max(0, m(pc));
      // si combina con una potenza già nota (lancio remoto: arriva col messaggio del duello)
      this.combat.setCastPower(cast.castId, this.combat.powerOf(cast.castId) * mult);
    }
    const at = spell.aim.kind === 'ray' ? cast.origin.clone() : (cast.point ?? cast.origin).clone();
    this.spawnEffects(spell.effects as EffectSpec[], cast, at, UP.clone(), new Rng(cast.castId));
    this.game.events.emit('spell.cast', { spellId: spell.id, casterId: cast.casterId, charge: cast.charge, castId: cast.castId, point: cast.point ? [cast.point.x, cast.point.y, cast.point.z] : null });
  }

  private spawnEffects(specs: EffectSpec[], cast: CastInfo, at: THREE.Vector3, normal: THREE.Vector3, rng: Rng): void {
    const targets = this.game.services.get(S.targets);
    const ctx: EffectContext = {
      game: this.game,
      cast,
      at,
      normal,
      rng,
      spawn: (children, a, n) => this.spawnEffects(children, cast, a.clone(), n?.clone() ?? UP.clone(), rng),
      casterCenter: (out) => {
        const t = targets.get(cast.casterId);
        if (t) return t.center(out);
        const player = this.game.services.get(S.player);
        return cast.isLocal && player.spawned ? player.center(out) : out.copy(cast.origin);
      },
    };
    for (const spec of specs) {
      const prim = this.effects.get(spec.type);
      if (!prim) continue;
      try {
        const eff = prim.spawn(this.effects.params(spec) as never, ctx);
        if (eff) this.running.push({ effect: eff, cast });
      } catch (err) {
        log.error('spells', `effetto "${spec.type}" di "${cast.spellId}" fallito`, err);
      }
    }
  }

  fixedUpdate(dt: number): void {
    this.time += dt;
    this.updateQueue();
    this.drainChannels(dt);
    // combo in attesa: partono quando il secondo colpo è arrivato
    for (let i = this.pendingCombos.length - 1; i >= 0; i--) {
      const c = this.pendingCombos[i]!;
      if (this.time < c.at) continue;
      this.pendingCombos.splice(i, 1);
      if (!this.enabled || !this.game.services.get(S.player).spawned) continue;
      // la combo è un premio (niente mana né ricarica da controllare), ma non parte da storditi o silenziati
      const r = this.combat.check(this.casterId, c.spell);
      if (!r.ok && (r.reason === 'stunned' || r.reason === 'silenced' || r.reason === 'dead')) continue;
      this.castLocal(c.spell, 1, false, c.hand, c.ndc);
      this.onCombo?.(c.spell);
    }
    // canali lanciati da un gesto: si chiudono da soli
    if (this.time >= this.slots.main.channelEndAt) this.endLocalChannel('main');
    if (this.time >= this.slots.off.channelEndAt) this.endLocalChannel('off');
    for (let i = this.running.length - 1; i >= 0; i--) {
      const r = this.running[i]!;
      let alive = false;
      try {
        alive = r.effect.update(dt);
      } catch (err) {
        log.error('spells', `aggiornamento effetto fallito (${r.cast.spellId})`, err);
      }
      if (!alive) {
        r.effect.dispose?.();
        this.running.splice(i, 1);
        // canale locale finito da solo (durata massima): chiudilo e fai partire la ricarica
        const hand = r.cast.isLocal ? this.channelHand.get(r.cast.castId) : undefined;
        if (hand && !this.running.some((x) => x.cast.castId === r.cast.castId)) this.endLocalChannel(hand);
      }
    }
  }

  /** Coda di lancio: il lancio in attesa parte appena il nucleo lo permette (o scade). */
  private updateQueue(): void {
    const q = this.queued;
    if (!q) return;
    if (this.time > q.expires || !this.enabled || this.slots[q.hand].wheelOpen) {
      this.queued = null;
      return;
    }
    const spell = this.game.content.spells.get(q.spellId);
    if (!spell) {
      this.queued = null;
      return;
    }
    const r = this.combat.check(this.casterId, spell);
    if (!r.ok && (r.reason === 'cooldown' || r.reason === 'gcd')) return;
    this.queued = null;
    if (!r.ok) {
      this.deny(q.hand, spell.id, r.reason);
      return;
    }
    if (q.kind === 'gesture') {
      const slot = this.slots[q.hand];
      const charge = Math.max(spell.cast.minCharge / spell.cast.maxCharge, Math.min(1, q.strength));
      if (spell.cast.mode === 'channel') {
        const castId = this.castLocal(spell, charge, true, q.hand, q.ndc);
        slot.channel = castId;
        slot.channelEndAt = this.time + (spell.gesture?.holdS ?? 0.8);
        this.channelHand.set(castId, q.hand);
      } else this.castLocal(spell, charge, false, q.hand, q.ndc);
      this.onGesture?.(q.gestureId, spell.id, q.hand);
    } else {
      this.castLocal(spell, 1, false, q.hand, q.ndc);
    }
  }

  /** I canalizzati con `manaPerSecond` consumano mana mentre li tieni; a secco si chiudono. */
  private drainChannels(dt: number): void {
    for (const hand of ['main', 'off'] as const) {
      const id = this.slots[hand].channel;
      if (!id) continue;
      const spell = this.game.content.spells.get(this.channels.get(id)?.spellId ?? '');
      const mps = spell?.cast.manaPerSecond ?? 0;
      if (mps > 0 && !this.combat.drainMana(this.casterId, mps * dt)) {
        this.endLocalChannel(hand);
        this.deny(hand, spell!.id, 'mana');
      }
    }
  }

  /** Ferma tutto (cambio modalità, reset). */
  clear(): void {
    for (const hand of ['main', 'off'] as const) {
      this.cancelCharge(hand, true);
      this.slots[hand].wheelOpen = false;
    }
    for (const r of this.running) r.effect.dispose?.();
    this.running = [];
    clearNails();
    this.channels.clear();
    this.channelHand.clear();
    this.wards.clear();
    this.queued = null;
    this.pendingCombos.length = 0;
    this.combos.reset();
    // ricariche e cariche vivono sul combattente: si azzerano col reset del combattente
    const me = this.combat.get(this.casterId);
    if (me) {
      me.cooldowns.clear();
      me.charges.clear();
      me.gcdUntil = 0;
    }
    this.remoteLast.clear();
  }

  get activeEffects(): number {
    return this.running.length;
  }
}
