// Servizio di combattimento: il ponte tra il nucleo puro (src/combat) e il gioco.
// Tiene i combattenti (giocatore, avversario, bot), traduce i colpi degli incantesimi in danno + aure
// e pubblica ogni evento del nucleo sul bus ('combat'): HUD, numeri volanti, suoni e modalità ascoltano.
import type { GameContext } from '../game/context';
import type { SpellDefinition, AuraInput } from '../sdk';
import { evalScalar } from '../sdk';
import type { Hit } from './targets';
import {
  type AuraSpec,
  type CastCheck,
  type CastCost,
  type Combatant,
  type CombatantOptions,
  type CombatEvent,
  type CombatRules,
  type DamageResult,
  type School,
  DEFAULT_RULES,
  applyAura,
  auraById,
  chargesAvailable,
  checkCast,
  commitCast,
  cooldownRemaining,
  createCombatant,
  dealDamage,
  isRooted,
  isSilenced,
  isStunned,
  moveSpeedMult,
  removeAuras,
  resetCombatant,
  spendMana,
  startCooldown,
  tickCombatant,
} from '../combat';

/** rallentamento "vecchio stile" (hit.slowSeconds) tradotto in aura */
const LEGACY_SLOW: Omit<AuraSpec, 'duration'> = { id: 'slowed', kind: 'slow', value: 0.55, unique: true, school: 'frost' };
const NO_DAMAGE: DamageResult = { dealt: 0, absorbed: 0, killed: false };
/** per quanto (s) si ricorda la potenza di un lancio */
const CAST_POWER_TTL = 40;

/** Trasforma l'aura-dato di un incantesimo in un'aura con i numeri risolti per la carica. */
export function resolveAura(a: AuraInput, charge: number, spellSchool: School): AuraSpec {
  const c = { charge, elapsed: 0 };
  return {
    id: a.id,
    kind: a.kind,
    duration: evalScalar(a.duration, c),
    value: evalScalar(a.value, c),
    tickInterval: a.tickInterval,
    maxStacks: a.maxStacks,
    atMaxStacks: a.atMaxStacks ? resolveAura(a.atMaxStacks, charge, spellSchool) : undefined,
    unique: a.unique,
    vsSchool: a.vsSchool,
    breakOnDamage: a.breakOnDamage,
    school: a.school ?? spellSchool,
  };
}

export function castCostOf(spell: SpellDefinition): CastCost {
  return { id: spell.id, mana: spell.mana, cooldown: spell.cooldown, charges: spell.charges, offGcd: spell.offGcd };
}

export class CombatSystem {
  rules: CombatRules = { ...DEFAULT_RULES };
  /** tempo del combattimento (passo fisso) */
  time = 0;
  private units = new Map<string, Combatant>();
  private out: CombatEvent[] = [];
  private costs = new WeakMap<SpellDefinition, CastCost>();
  /** potenza dei lanci (castId → moltiplicatore del danno), con il tempo in cui è stata decisa */
  private castPower = new Map<string, { mult: number; at: number }>();

  constructor(private game: GameContext) {}

  // ───────── combattenti ─────────
  ensure(id: string, o?: CombatantOptions): Combatant {
    let c = this.units.get(id);
    if (!c) {
      c = createCombatant(id, o);
      this.units.set(id, c);
    }
    return c;
  }

  get(id: string): Combatant | undefined {
    return this.units.get(id);
  }

  list(): Combatant[] {
    return [...this.units.values()];
  }

  remove(id: string): void {
    this.units.delete(id);
  }

  /** Vita e mana pieni, niente aure né ricariche (nuovo round). */
  reset(id: string): void {
    const c = this.units.get(id);
    if (c) resetCombatant(c);
  }

  clear(): void {
    this.units.clear();
    this.out.length = 0;
  }

  setRules(r: Partial<CombatRules>): void {
    this.rules = { ...DEFAULT_RULES, ...r };
  }

  // ───────── lanci ─────────
  private cost(spell: SpellDefinition): CastCost {
    let c = this.costs.get(spell);
    if (!c) {
      c = castCostOf(spell);
      this.costs.set(spell, c);
    }
    return c;
  }

  check(casterId: string, spell: SpellDefinition): CastCheck {
    return checkCast(this.ensure(casterId), this.cost(spell), this.time, this.rules);
  }

  /** Spende mana, ricarica globale e (se `armCooldown`) la ricarica dell'incantesimo. */
  commit(casterId: string, spell: SpellDefinition, armCooldown = true): void {
    commitCast(this.ensure(casterId), this.cost(spell), this.time, this.rules, armCooldown);
  }

  /** Controlla e, se si può, spende. Ritorna il motivo del rifiuto o null. */
  tryCast(casterId: string, spell: SpellDefinition): CastCheck {
    const r = this.check(casterId, spell);
    if (r.ok) this.commit(casterId, spell);
    return r;
  }

  startCooldown(casterId: string, spell: SpellDefinition, seconds?: number): void {
    startCooldown(this.ensure(casterId), this.cost(spell), this.time, seconds);
  }

  /** 0 = pronto, 1 = appena lanciato. Con le cariche: la ricarica della prossima carica, solo se a zero. */
  cooldownFraction(casterId: string, spell: SpellDefinition): number {
    const c = this.ensure(casterId);
    const cost = this.cost(spell);
    const left = cooldownRemaining(c, cost, this.time);
    return spell.cooldown > 0 ? Math.min(1, left / spell.cooldown) : 0;
  }

  charges(casterId: string, spell: SpellDefinition): number {
    return chargesAvailable(this.ensure(casterId), this.cost(spell), this.time);
  }

  /** Mana per i canalizzati: false se non basta (il canale va chiuso). */
  drainMana(casterId: string, amount: number): boolean {
    if (!this.rules.mana || amount <= 0) return true;
    return spendMana(this.ensure(casterId), amount);
  }

  /** C'è abbastanza mana per questo incantesimo? (per la barra: icona spenta) */
  affordable(casterId: string, spell: SpellDefinition): boolean {
    if (!this.rules.mana || spell.mana <= 0) return true;
    return this.ensure(casterId).mana >= spell.mana;
  }

  // ───────── stato per movimento e HUD ─────────
  moveSpeed(id: string): number {
    const c = this.units.get(id);
    return c ? moveSpeedMult(c) : 1;
  }
  rooted(id: string): boolean {
    const c = this.units.get(id);
    return !!c && isRooted(c);
  }
  stunned(id: string): boolean {
    const c = this.units.get(id);
    return !!c && isStunned(c);
  }
  silenced(id: string): boolean {
    const c = this.units.get(id);
    return !!c && isSilenced(c);
  }

  // ───────── colpi ─────────
  /**
   * Un incantesimo ha colpito un combattente (solo sul client autorevole per quel bersaglio).
   * Scuola, aure e bonus vengono dalla definizione dell'incantesimo; il danno dal colpo.
   * `withAuras` false per ciò che passa attraverso uno scudo (danno sì, stati no).
   */
  hit(targetId: string, hit: Hit, withAuras = true): DamageResult {
    const target = this.units.get(targetId);
    if (!target || !target.alive) return NO_DAMAGE;
    const spell = this.game.content.spells.get(hit.spellId);
    const school = (spell?.school ?? 'arcane') as School;
    let amount = hit.damage * this.powerOf(hit.castId);
    if (spell?.bonusVs) {
      const bonus = spell.bonusVs;
      if (target.auras.some((a) => a.kind === bonus.kind)) {
        amount *= bonus.mult;
        if (bonus.consume) removeAuras(target, bonus.kind as AuraSpec['kind'], 'consumed', this.out);
      }
    }
    const res = amount > 0 ? dealDamage(target, { amount, school, sourceId: hit.casterId, spellId: hit.spellId }, this.out) : NO_DAMAGE;
    if (target.alive && spell && withAuras) {
      const charge = hit.charge ?? 1;
      for (const a of spell.auras) applyAura(target, resolveAura(a, charge, school), hit.casterId, spell.id, this.time, this.out);
    }
    if (target.alive && withAuras && hit.slowSeconds > 0 && !spell?.auras.some((a) => a.kind === 'slow' || a.kind === 'root')) {
      applyAura(target, { ...LEGACY_SLOW, duration: hit.slowSeconds }, hit.casterId, hit.spellId, this.time, this.out);
    }
    this.flush();
    return res;
  }

  /**
   * Potenza di un lancio: moltiplica il danno di tutti i colpi con quel castId (colpo perfetto, intonazione,
   * classe, difficoltà dei bot...). La decide SpellSystem all'inizio del lancio con i suoi modificatori.
   */
  setCastPower(castId: string, mult: number): void {
    if (mult === 1) return;
    this.castPower.set(castId, { mult, at: this.time });
  }

  powerOf(castId: string): number {
    return this.castPower.get(castId)?.mult ?? 1;
  }

  /** Danno già calcolato altrove (riferito in rete dalla vittima): niente modificatori. */
  damageRaw(targetId: string, amount: number, sourceId: string, spellId: string, periodic = false): DamageResult {
    const target = this.units.get(targetId);
    if (!target) return NO_DAMAGE;
    const r = dealDamage(target, { amount, school: 'arcane', sourceId, spellId, raw: true, periodic }, this.out);
    this.flush();
    return r;
  }

  /** Applica un'aura direttamente (es. effetti di gioco, test). */
  applyAura(targetId: string, spec: AuraSpec, sourceId: string, spellId = spec.id): void {
    const target = this.units.get(targetId);
    if (!target) return;
    applyAura(target, spec, sourceId, spellId, this.time, this.out);
    this.flush();
  }

  aura(targetId: string, auraId: string) {
    const c = this.units.get(targetId);
    return c ? auraById(c, auraId) : null;
  }

  fixedUpdate(dt: number): void {
    this.time += dt;
    // le potenze dei lanci vecchi non servono più (un lancio dura al massimo qualche decina di secondi)
    if (this.castPower.size > 0) for (const [k, v] of this.castPower) if (this.time - v.at > CAST_POWER_TTL) this.castPower.delete(k);
    for (const c of this.units.values()) tickCombatant(c, dt, this.out);
    this.flush();
  }

  private flush(): void {
    if (this.out.length === 0) return;
    // copia: un ascoltatore può causare altri eventi (che finiscono nel prossimo flush)
    const evs = this.out.splice(0, this.out.length);
    for (const e of evs) this.game.events.emit('combat', e);
  }
}
