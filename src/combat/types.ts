// Tipi del nucleo di combattimento: combattente, aure, eventi.
// Nucleo PURO (ispirato a src/sim di world-of-claudecraft, MIT): niente three, DOM, rete o Math.random.
// Lo stato vive sui combattenti; i sistemi sono funzioni. Il tempo arriva da fuori (tick a passo fisso).

/** Scuola di magia di un colpo: le aure e le debolezze possono filtrare per scuola. */
export type School = 'physical' | 'fire' | 'frost' | 'storm' | 'air' | 'arcane' | 'nature' | 'time';
export const SCHOOLS: readonly School[] = ['physical', 'fire', 'frost', 'storm', 'air', 'arcane', 'nature', 'time'];

/**
 * Tipo di aura: UN solo meccanismo per tutti gli stati temporanei.
 *  · dot / hot: danno / cura ogni `tickInterval` secondi (`value` per tick e per stack)
 *  · slow: rallenta di `value` (0..1) per stack · haste: velocità +`value` (0.3 = +30%)
 *  · root: fermo sul posto (può ancora lanciare) · stun: niente movimento né lanci
 *  · silence: niente lanci · absorb: scudo che assorbe `value` danni
 *  · vulnerable: subisce +`value` danni (solo dalla scuola `vsSchool`, se indicata)
 *  · manaRegen: rigenerazione mana +`value` (0.5 = +50%)
 */
export type AuraKind = 'dot' | 'hot' | 'slow' | 'haste' | 'root' | 'stun' | 'silence' | 'absorb' | 'vulnerable' | 'manaRegen';
export const AURA_KINDS: readonly AuraKind[] = ['dot', 'hot', 'slow', 'haste', 'root', 'stun', 'silence', 'absorb', 'vulnerable', 'manaRegen'];

/** Aure di controllo: soggette ai ritorni decrescenti (ogni nuova applicazione dura meno). */
export type ControlKind = 'stun' | 'root' | 'silence';
export function isControl(kind: AuraKind): kind is ControlKind {
  return kind === 'stun' || kind === 'root' || kind === 'silence';
}

/** Aura come dato (dentro gli incantesimi). Numeri già risolti (la carica è già applicata). */
export interface AuraSpec {
  /** id stabile: la stessa aura dallo stesso lanciatore si rinnova invece di sommarsi */
  id: string;
  kind: AuraKind;
  /** secondi */
  duration: number;
  value: number;
  /** dot/hot: secondi tra un tick e l'altro */
  tickInterval?: number;
  /** stack massimi (1 = non si accumula) */
  maxStacks?: number;
  /** raggiunti i `maxStacks`, l'aura si consuma e applica questa (es. Gelo ×3 → Congelato) */
  atMaxStacks?: AuraSpec;
  /** una sola copia per bersaglio anche da lanciatori diversi */
  unique?: boolean;
  /** vulnerable: vale solo contro questa scuola */
  vsSchool?: School;
  /** si rompe quando il bersaglio subisce almeno questi danni diretti in un colpo (es. congelamento) */
  breakOnDamage?: number;
  school?: School;
}

/** Aura attiva su un combattente. */
export interface Aura {
  id: string;
  kind: AuraKind;
  sourceId: string;
  school: School;
  duration: number;
  remaining: number;
  /** valore per stack */
  value: number;
  stacks: number;
  maxStacks: number;
  tickInterval: number;
  tickTimer: number;
  vsSchool: School | null;
  breakOnDamage: number;
  atMaxStacks: AuraSpec | null;
  /** id dell'incantesimo che l'ha applicata (per i numeri volanti dei dot) */
  spellId: string;
}

/** Stato dei ritorni decrescenti per un tipo di controllo. */
export interface DrState {
  /** 0 = prossima applicazione piena, 1 = metà, 2 = un quarto, 3 = immune */
  level: number;
  /** tempo oltre il quale il livello torna a 0 */
  resetAt: number;
}

/** Cariche di un incantesimo (es. 2 usi immagazzinati che si ricaricano uno alla volta). */
export interface ChargeState {
  count: number;
  /** tempo a cui torna la prossima carica (Infinity se piene) */
  nextAt: number;
}

export interface Combatant {
  id: string;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  /** mana al secondo a regime */
  manaRegen: number;
  /** secondi dall'ultima spesa di mana (regola del ritardo: rigenera piano subito dopo aver speso) */
  sinceManaSpend: number;
  alive: boolean;
  auras: Aura[];
  /** tempo di fine ricarica per incantesimo */
  cooldowns: Map<string, number>;
  charges: Map<string, ChargeState>;
  /** fine della ricarica globale */
  gcdUntil: number;
  dr: Record<ControlKind, DrState>;
}

/** Colpo in ingresso alla pipeline del danno. */
export interface DamageInput {
  amount: number;
  school: School;
  sourceId: string;
  spellId: string;
  /** true per i tick dei dot: non rompe il congelamento, non rallenta il caricamento */
  periodic?: boolean;
  /** danno già calcolato altrove (es. riferito dalla vittima in rete): niente modificatori né assorbimento */
  raw?: boolean;
}

export interface DamageResult {
  /** vita tolta davvero */
  dealt: number;
  absorbed: number;
  killed: boolean;
}

export type AuraRemoveReason = 'expired' | 'replaced' | 'consumed' | 'broken' | 'death' | 'cleared';

export type DeniedReason = 'dead' | 'stunned' | 'silenced' | 'cooldown' | 'gcd' | 'mana';

export type CombatEvent =
  | { type: 'damage'; targetId: string; sourceId: string; spellId: string; school: School; amount: number; absorbed: number; periodic: boolean; hp: number; killed: boolean }
  | { type: 'heal'; targetId: string; sourceId: string; spellId: string; amount: number; periodic: boolean; hp: number }
  | { type: 'aura.applied'; targetId: string; sourceId: string; auraId: string; kind: AuraKind; stacks: number; duration: number; refreshed: boolean }
  | { type: 'aura.removed'; targetId: string; auraId: string; kind: AuraKind; reason: AuraRemoveReason }
  | { type: 'aura.immune'; targetId: string; auraId: string; kind: AuraKind }
  | { type: 'death'; targetId: string; sourceId: string };

/** Dove i sistemi scrivono gli eventi (un array, svuotato da chi lo possiede). */
export type EventSink = CombatEvent[];
