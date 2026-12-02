// SDK dei contenuti: l'UNICA superficie che i file in content/ possono importare.
// Incantesimi, temi, mondi, gesti e associazioni sono dati validati da questi schemi.
import { z } from 'zod';
import { AURA_KINDS, SCHOOLS } from './combat/types';

// ───────────────────────────── tipi base ─────────────────────────────
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'colore esadecimale #rrggbb');
const localized = z.object({ it: z.string(), en: z.string() });
const vec2 = z.tuple([z.number(), z.number()]);

/** Un parametro numerico può essere fisso o dipendere dal contesto di lancio (es. carica). */
export interface CastScalarContext {
  /** 0..1 */
  charge: number;
  /** secondi da quando l'incantesimo è attivo (per effetti canalizzati) */
  elapsed: number;
}
export type Scalar = number | ((c: CastScalarContext) => number);
export const scalar = z.custom<Scalar>((v) => typeof v === 'number' || typeof v === 'function', {
  message: 'numero o funzione (c) => numero',
});
export function evalScalar(s: Scalar, c: CastScalarContext): number {
  return typeof s === 'function' ? s(c) : s;
}

// ───────────────────────────── incantesimi ─────────────────────────────
/** Ogni effetto è { type, ...parametri }. I parametri sono validati dalla primitiva registrata. */
export const effectSpecSchema = z.looseObject({ type: z.string() });
export type EffectParam = Scalar | string | boolean | null | undefined | number[] | EffectSpec[];
/** Effetto come dato: { type, ...parametri }. I parametri numerici possono essere funzioni della carica. */
export interface EffectSpec {
  type: string;
  [k: string]: EffectParam;
}

// ───────────────────────────── aure (stati temporanei) ─────────────────────────────
const school = z.enum(SCHOOLS as unknown as [string, ...string[]]);
const auraKind = z.enum(AURA_KINDS as unknown as [string, ...string[]]);

/** Aura come dato. `duration` e `value` possono dipendere dalla carica, come gli effetti. */
export interface AuraInput {
  id: string;
  kind: (typeof AURA_KINDS)[number];
  duration: Scalar;
  value: Scalar;
  tickInterval?: number;
  maxStacks?: number;
  atMaxStacks?: AuraInput;
  unique?: boolean;
  vsSchool?: (typeof SCHOOLS)[number];
  breakOnDamage?: number;
  school?: (typeof SCHOOLS)[number];
}
export const auraSchema: z.ZodType<AuraInput> = z.lazy(() =>
  z.object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    kind: auraKind,
    duration: scalar,
    value: scalar,
    tickInterval: z.number().positive().optional(),
    maxStacks: z.number().int().min(1).max(10).optional(),
    atMaxStacks: auraSchema.optional(),
    unique: z.boolean().optional(),
    vsSchool: school.optional(),
    breakOnDamage: z.number().min(0).optional(),
    school: school.optional(),
  }),
) as unknown as z.ZodType<AuraInput>;

export const spellSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: localized,
  description: localized.optional(),
  /** id dell'icona disegnata (src/systems/ui/gameIcons.ts o icons.ts), mai un'emoji */
  icon: z.string(),
  color: hex,
  /** posizione nella ruota/barra (1..9) */
  slot: z.number().int().min(1).max(20),
  cooldown: z.number().min(0),
  /** scuola del danno: le aure di vulnerabilità e le debolezze la guardano */
  school: school.default('arcane'),
  /** mana spesi al lancio (contano solo dove il mana è attivo, come nel duello) */
  mana: z.number().min(0).max(100).default(0),
  /** usi immagazzinati: con 2 cariche si lancia due volte di fila, poi si ricaricano una alla volta (`cooldown` ciascuna) */
  charges: z.number().int().min(1).max(5).default(1),
  /** punti del grimorio (1 = leggera, 3 = molto forte): il grimorio ne ha un budget (src/combat/rules.ts) */
  cost: z.number().int().min(1).max(3).default(2),
  /** fuori dalla ricarica globale (Scudo, combo) */
  offGcd: z.boolean().default(false),
  /** aure applicate a ogni bersaglio colpito da questo incantesimo (bruciatura, rallentamento…) */
  auras: z.array(auraSchema).default([]),
  /** colpo più forte (`mult`) contro un bersaglio con quest'aura; `consume` la toglie (es. Frantumazione sul Congelato) */
  bonusVs: z.object({ kind: auraKind, mult: z.number().min(1).max(5), consume: z.boolean().default(false) }).optional(),
  cast: z.object({
    /** instant: parte alla pressione · charge: si carica tenendo, parte al rilascio · channel: attivo finché tieni */
    mode: z.enum(['instant', 'charge', 'channel']),
    maxCharge: z.number().positive().default(1),
    minCharge: z.number().min(0).default(0),
    maxDuration: z.number().positive().default(4),
    /** canalizzati: mana al secondo mentre tieni (il canale si chiude quando finisce il mana) */
    manaPerSecond: z.number().min(0).default(0),
  }),
  aim: z.object({
    /** ray: direzione dal mago · point: punto colpito nel mondo · self: sul mago */
    kind: z.enum(['ray', 'point', 'self']),
    maxDistance: z.number().positive().default(80),
  }),
  modes: z.array(z.enum(['sandbox', 'duel'])).default(['sandbox', 'duel']),
  /**
   * Gesto di movimento che lancia questo incantesimo direttamente (senza sceglierlo):
   * thrust = Spinta, pull = Strappo, rise = Alzata, sweep = Spazzata (vedi content/gestures/motions.ts);
   * a due mani: bow = Arco (due pizzichi insieme, si carica e si rilascia), clap = Battito (due palmi che si avvicinano veloci).
   * `holdS`: per gli incantesimi canalizzati, quanto dura il canale lanciato col gesto.
   */
  gesture: z
    .object({
      id: z.enum(['thrust', 'pull', 'rise', 'sweep', 'bow', 'clap']),
      holdS: z.number().positive().default(0.8),
    })
    .optional(),
  /**
   * Runa disegnata nell'aria con l'indice che lancia questo incantesimo a piena potenza
   * (vedi content/gestures/runes.ts): circle, triangle, zigzag, spiral.
   */
  rune: z.enum(['circle', 'triangle', 'zigzag', 'spiral']).optional(),
  /** si lancia solo col suo gesto (es. le magie a due mani): non sta nella barra né nella ruota */
  gestureOnly: z.boolean().default(false),
  /**
   * Combo di elementi: questo incantesimo non sta nella barra; parte da solo quando lanci `first`
   * e poi `then` sullo stesso punto (entro `radius` metri) in meno di `windowS` secondi.
   * `delayS`: attesa prima dell'effetto (il tempo che il secondo colpo arrivi).
   */
  combo: z
    .object({
      first: z.string(),
      then: z.string(),
      windowS: z.number().positive().default(1.6),
      radius: z.number().positive().default(5),
      delayS: z.number().min(0).max(2).default(0.3),
    })
    .optional(),
  effects: z.array(effectSpecSchema).min(1),
});
export type SpellDefinition = z.infer<typeof spellSchema>;
export type SpellInput = Omit<z.input<typeof spellSchema>, 'auras'> & { effects: EffectSpec[]; auras?: AuraInput[] };
export function defineSpell(def: SpellInput): SpellInput {
  return def;
}

// ───────────────────────────── temi ─────────────────────────────
export const themeSchema = z.object({
  id: z.string(),
  name: localized,
  sky: z.object({
    top: hex,
    horizon: hex,
    bottom: hex,
    sunColor: hex,
    sunSize: z.number().min(0).max(1),
    cloudColor: hex,
    cloudCover: z.number().min(0).max(1),
    stars: z.number().min(0).max(1),
    /** il disco nel cielo è una luna (alone freddo, niente bagliore caldo) */
    moon: z.boolean().optional(),
    /** foschia all'orizzonte che fonde il cielo con la nebbia (0..1) */
    haze: z.number().min(0).max(1).optional(),
  }),
  sun: z.object({
    elevation: z.number(),
    azimuth: z.number(),
    color: hex,
    intensity: z.number().min(0),
    /** morbidezza del bordo delle ombre (raggio PCF in texel) */
    shadowSoftness: z.number().min(0).max(8).optional(),
    /** quanto sono scure le ombre (0 = invisibili, 1 = piene) */
    shadowIntensity: z.number().min(0).max(1).optional(),
  }),
  ambient: z.object({
    sky: hex,
    ground: hex,
    intensity: z.number().min(0),
    /** intensità della luce ambiente dal cielo (environment map PMREM) */
    env: z.number().min(0).optional(),
  }),
  fog: z.object({ color: hex, near: z.number(), far: z.number() }),
  palette: z.object({
    grassBase: hex,
    grassTip: hex,
    grassDry: hex,
    terrainLow: hex,
    terrainHigh: hex,
    path: hex,
    rock: hex,
    brick: z.array(hex).min(1),
    stone: z.array(hex).min(1),
    wood: hex,
    roof: z.array(hex).min(1),
    /** materiali dei pezzi aggiunti dopo: facoltativi, con un default */
    glass: z.array(hex).min(1).optional(),
    hay: z.array(hex).min(1).optional(),
    plaster: z.array(hex).min(1).optional(),
    bark: hex,
    leaves: z.array(hex).min(1),
    flowers: z.array(hex).min(1),
    scorch: hex,
    ice: hex,
    robe: z.tuple([hex, hex]),
    skin: hex,
  }),
  materials: z.object({ roughness: z.number().min(0).max(1), flatShading: z.boolean() }),
  post: z.object({
    exposure: z.number().positive(),
    bloomStrength: z.number().min(0),
    bloomRadius: z.number().min(0),
    bloomThreshold: z.number().min(0),
    saturation: z.number().min(0),
    contrast: z.number().min(0),
    warmth: z.number(),
    vignette: z.number().min(0).max(1),
    grain: z.number().min(0).max(1),
    /** viraggio delle ombre e delle luci (split toning) */
    shadowTint: hex.optional(),
    highlightTint: hex.optional(),
    /** stile acquerello: grana della carta, bordi di pigmento, posterizzazione, tremolio del tratto */
    paper: z.number().min(0).max(1).optional(),
    edgeDarken: z.number().min(0).max(1).optional(),
    posterize: z.number().min(0).max(32).optional(),
    wobble: z.number().min(0).max(1).optional(),
  }),
  vfx: z.object({ fire: z.tuple([hex, hex, hex]), frost: hex, arcane: hex, lightning: hex, nature: hex }),
  /** resa stilizzata del mondo (tutti facoltativi: valori predefiniti sensati) */
  look: z
    .object({
      /** luce "avvolgente" (0 = Lambert puro, 1 = morbidissima) */
      wrap: z.number().min(0).max(1).optional(),
      /** macchie di colore pittoriche su terreno, pietre, chiome (0..1) */
      mottle: z.number().min(0).max(1).optional(),
      /** controluce/bordo luminoso (0..1) */
      rim: z.number().min(0).max(1).optional(),
      /** traslucenza dell'erba e delle foglie controsole (0..1) */
      translucency: z.number().min(0).max(1).optional(),
      grassHeight: z.number().min(0.2).max(3).optional(),
      grassWind: z.number().min(0).max(3).optional(),
      foliageSway: z.number().min(0).max(3).optional(),
      /** moltiplicatore della luce emessa dagli incantesimi (la notte > 1) */
      spellLight: z.number().min(0).max(8).optional(),
      /** particelle d'atmosfera attorno al giocatore */
      motes: z.enum(['none', 'pollen', 'fireflies', 'petals']).optional(),
      moteColor: hex.optional(),
    })
    .optional(),
});
export type ThemeDefinition = z.infer<typeof themeSchema>;
export function defineTheme(def: ThemeDefinition): ThemeDefinition {
  return def;
}

// ───────────────────────────── mondi ─────────────────────────────
export const worldSchema = z.object({
  id: z.string(),
  name: localized,
  seed: z.union([z.number(), z.string()]),
  size: z.number().positive(),
  terrain: z.object({
    amplitude: z.number(),
    frequency: z.number().positive(),
    octaves: z.number().int().min(1).max(8),
    flatRadius: z.number().min(0),
  }),
  grass: z.object({ radius: z.number().positive(), density: z.number().min(0) }),
  flowers: z.object({ count: z.number().int().min(0) }),
  trees: z.object({ count: z.number().int().min(0), minRadius: z.number(), maxRadius: z.number() }),
  rocks: z.object({ count: z.number().int().min(0) }),
  structures: z.array(
    z.object({
      builder: z.string(),
      at: vec2,
      rotation: z.number().default(0),
      params: z.record(z.string(), z.unknown()).default({}),
    }),
  ),
  anchors: z
    .array(z.object({ name: localized, at: vec2, lookAt: vec2 }))
    .min(1),
  duelSpawns: z.tuple([vec2, vec2]).optional(),
  /** lastricato: dentro questo raggio dal centro il terreno è pavimentato (piazze di città) */
  paved: z.object({ radius: z.number().positive() }).optional(),
  /** creature che vivono nel mondo (solo sandbox): branchi attorno a un punto */
  creatures: z
    .array(z.object({ kind: z.string(), count: z.number().int().min(1).max(12), at: vec2, radius: z.number().positive() }))
    .default([]),
  /** il mondo compare nella scelta dei luoghi della sandbox (ordine e descrizione) */
  sandbox: z.object({ order: z.number(), description: localized }).optional(),
  /** limite massimo di pezzi distruttibili nel mondo */
  pieceBudget: z.number().int().positive().default(2500),
});
export type WorldDefinition = z.infer<typeof worldSchema>;
export function defineWorld(def: z.input<typeof worldSchema>): z.input<typeof worldSchema> {
  return def;
}

// ───────────────────────────── creature ─────────────────────────────
/**
 * Una creatura della sandbox: numeri, comportamento e aspetto. Il comportamento (branco, timido, gigante)
 * e i modelli (bison, stag, giant) sono nel codice; qui si sceglie quale e si regolano i numeri.
 */
export const creatureSchema = z.object({
  id: z.string(),
  name: localized,
  /** modello procedurale */
  model: z.enum(['bison', 'stag', 'giant']),
  behavior: z.enum(['herd', 'skittish', 'giant']),
  hp: z.number().positive(),
  /** dimensione del volume colpibile (m) */
  radius: z.number().positive(),
  height: z.number().positive(),
  /** scala del modello */
  scale: z.number().positive().default(1),
  walkSpeed: z.number().min(0),
  runSpeed: z.number().min(0),
  chargeSpeed: z.number().min(0).default(0),
  alertRadius: z.number().min(0).default(0),
  /** colpi ravvicinati che fanno caricare (0 = mai) */
  angerToCharge: z.number().min(0).default(0),
  wanderRadius: z.number().positive(),
  /** quanto lo spostano vento, tornado e singolarità (0 = per niente, 1 = come un manichino) */
  pushable: z.number().min(0).max(2).default(1),
  /** salta mentre scappa (cervo) */
  hops: z.boolean().default(false),
  colors: z.object({ body: hex, detail: hex, accent: hex }),
});
export type CreatureDefinition = z.infer<typeof creatureSchema>;
export function defineCreature(def: z.input<typeof creatureSchema>): z.input<typeof creatureSchema> {
  return def;
}

// ───────────────────────────── associazioni input ─────────────────────────────
export const kbmBindingsSchema = z.object({
  id: z.string(),
  forward: z.array(z.string()),
  back: z.array(z.string()),
  left: z.array(z.string()),
  right: z.array(z.string()),
  turnLeft: z.array(z.string()),
  turnRight: z.array(z.string()),
  jump: z.array(z.string()),
  sprint: z.array(z.string()),
  /** scatto/scivolata nella direzione in cui ti muovi (in avanti se sei fermo) */
  dash: z.array(z.string()).default(['KeyC']),
  /** "Mouse0" = sinistro, "Mouse2" = destro */
  cast: z.array(z.string()),
  cancel: z.array(z.string()),
  /** tieni premuto per alzare lo scudo */
  shield: z.array(z.string()).default(['Mouse2']),
  wheel: z.array(z.string()),
  slots: z.array(z.string()),
  reset: z.array(z.string()),
  teleport: z.array(z.string()),
  view: z.array(z.string()),
  pause: z.array(z.string()),
  mute: z.array(z.string()),
  debug: z.array(z.string()),
  record: z.array(z.string()),
  /**
   * Azioni dei moduli (dominio, corpo a corpo, intonazione...): id → tasti. Ognuna produce un evento
   * { type: 'action', id, phase: 'begin' | 'end' } quando il tasto viene premuto e rilasciato.
   */
  actions: z.record(z.string(), z.array(z.string())).default({}),
});
export type KbmBindings = z.infer<typeof kbmBindingsSchema>;
export function defineKbmBindings(b: z.input<typeof kbmBindingsSchema>): z.input<typeof kbmBindingsSchema> {
  return b;
}

export const handBindingsSchema = z.object({
  id: z.string(),
  /** sequenza che aggancia/sgancia il controllo con le mani */
  engage: z.string(),
  /** sequenze che producono l'intento "lancia" (begin/release) */
  trigger: z.string(),
  /** sequenza che alza lo scudo con la mano libera nella modalità classica (pugno) */
  shield: z.string().default('shield'),
  /** sequenza che alza lo scudo con qualsiasi mano nella modalità a mani libere (spinta del palmo) */
  guard: z.string().default('guard'),
  /** sequenza "corri" (tre dita alzate): finché è attiva il mago corre in avanti */
  run: z.string().default('run'),
  /** come si sceglie l'incantesimo: strategia intercambiabile */
  selector: z.discriminatedUnion('type', [
    z.object({ type: z.literal('radial'), sequence: z.string() }),
    z.object({ type: z.literal('finger-count'), holdMs: z.number().default(400) }),
  ]),
  /** punto della mano usato come cursore */
  cursor: z.enum(['palm', 'index-tip']),
  /**
   * Rotazione della visuale quando il cursore della mano principale è vicino ai bordi.
   * La velocità cresce da `speed` a `maxSpeed` restando nella zona per `rampS` secondi.
   */
  edgePan: z.object({
    enabled: z.boolean(),
    zone: z.number().min(0).max(0.5),
    speed: z.number(),
    maxSpeed: z.number().default(3.4),
    rampS: z.number().min(0).default(0.7),
  }),
  /** ms di mira "all'indietro" usati al rilascio: aprire la mano sposta il palmo, la mira resta quella di prima */
  releaseAimLagMs: z.number().min(0).max(300).default(110),
  /**
   * Mira più ferma mentre si lancia (pizzico/pugno). Non aiuta a colpire i bersagli: rende solo più stabile
   * la propria mano, che chiudendosi sposta il palmo. `anchorLagMs`: all'inizio del gesto la mira torna a
   * dove puntava la mano prima di chiudersi; `sensitivity`: durante la carica la mano sposta la mira solo di
   * questa frazione (1 = come sempre); `smoothMs`: smorzamento della mira durante la carica.
   */
  castAim: z
    .object({
      anchorLagMs: z.number().min(0).max(300).default(150),
      sensitivity: z.number().min(0.1).max(1).default(0.5),
      smoothMs: z.number().min(0).max(300).default(60),
    })
    .default({ anchorLagMs: 150, sensitivity: 0.5, smoothMs: 60 }),
});
export type HandBindings = z.infer<typeof handBindingsSchema>;
export function defineHandBindings(b: z.input<typeof handBindingsSchema>): z.input<typeof handBindingsSchema> {
  return b;
}

// ───────────────────────────── gesti ─────────────────────────────
export type { HandFeatures } from './systems/gestures/features';
export type { PoseDefinition, SequenceDefinition, SequenceContext } from './systems/gestures/recognizers';
export { definePose, defineSequence } from './systems/gestures/recognizers';

// ── modulo A: nemici (aggiungi qui sotto) ──
// ───────────────────────────── nemici della sandbox ─────────────────────────────
const range01 = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).refine(([a, b]) => a <= b, 'min ≤ max');
const posRange = z.tuple([z.number().min(0), z.number().min(0)]).refine(([a, b]) => a <= b, 'min ≤ max');
/**
 * Un livello di difficoltà dei maghi nemici: TUTTI i numeri che fanno la difficoltà stanno qui (reazione,
 * mira, schivata, scudo, cadenza, distanza, quanti). Il comportamento è il cervello puro in
 * src/combat/enemyAi.ts; le regole comuni (rinascita, gittata, durata di schivata e scudo) in rules.ts.
 */
export const enemyProfileSchema = z.object({
  id: z.string(),
  name: localized,
  /** ordine nella scelta (facile → difficile) */
  order: z.number(),
  /** quanti nemici insieme */
  count: z.number().int().min(1).max(8),
  /** quanti possono caricare un lancio nello stesso momento (gli altri aspettano il turno) */
  maxAttackers: z.number().int().min(1).default(1),
  hp: z.number().positive(),
  moveSpeed: z.number().min(0),
  /** tempo di reazione ai tuoi lanci (s, min–max) */
  reactionS: posRange,
  /** errore di mira: deviazione standard dell'angolo (gradi) */
  aimErrorDeg: z.number().min(0).max(45),
  /** anticipo del bersaglio in movimento (0 = mira dove sei, 1 = dove sarai) */
  lead: z.number().min(0).max(1).default(0),
  /** pausa tra due lanci (s, min–max) */
  castIntervalS: posRange,
  /** carica visibile prima di ogni lancio (s): il tempo che hai per reagire */
  windupS: z.number().min(0.15),
  dodgeChance: z.number().min(0).max(1),
  /** 0 = non alza mai lo scudo */
  shieldChance: z.number().min(0).max(1).default(0),
  /** true = para al momento giusto (poco prima dell'impatto) e contrattacca */
  parry: z.boolean().default(false),
  /** distanza preferita dal giocatore (m, min–max) */
  preferredRange: posRange,
  /** quanto gira attorno al giocatore (0 = fermo o dritto verso di te, 1 = di continuo) */
  strafe: z.number().min(0).max(1).default(0),
  /** sotto questa frazione di vita si ritira (0 = mai) */
  retreatBelow: z.number().min(0).max(1).default(0),
  /** moltiplicatore del danno dei suoi lanci */
  power: z.number().positive().default(1),
  /** repertorio: incantesimi (id) con peso e carica */
  spells: z.array(z.object({ id: z.string(), weight: z.number().positive(), charge: range01 })).min(1),
  /** due lanci in fila (es. gelo poi fulmine) */
  combo: z.object({ first: z.string(), then: z.string(), gapS: z.number().min(0) }).nullable().default(null),
  colors: z.object({ robe: hex, trim: hex }),
  /** apre il Santuario quando ha la Risonanza piena (e risponde al tuo) */
  domain: z.boolean().default(false),
  /** probabilità di colpire a pugni quando sei a portata (0 = mai) */
  melee: z.number().min(0).max(1).default(0),
});
export type EnemyProfile = z.infer<typeof enemyProfileSchema>;
export function defineEnemyProfile(def: z.input<typeof enemyProfileSchema>): z.input<typeof enemyProfileSchema> {
  return def;
}

// ── modulo B: santuario (aggiungi qui sotto) ──

// ── modulo C: corpo a corpo (aggiungi qui sotto) ──
// ───────────────────────────── armi del corpo a corpo ─────────────────────────────
/** Un colpo dell'arma: danno, spinta (m/s), costo in vigore, carica e recupero in secondi. */
const strikeSchema = z.object({
  damage: z.number().min(0).max(200),
  knockback: z.number().min(0).max(40),
  vigor: z.number().min(0).max(100),
  windup: z.number().min(0.02).max(1.5),
  recovery: z.number().min(0.05).max(2),
});

/**
 * Arma del corpo a corpo come dato (content/weapons/*.ts). La combo è sempre leggero, leggero, pesante;
 * Scintilla ed Eco valgono per tutte le armi. `rule`: `nullify` toglie un'aura benefica al contatto,
 * `breakShield` fa rompere gli scudi al colpo pesante (e passa attraverso lo Scudo a bolla).
 */
export const weaponSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: localized,
  description: localized.optional(),
  /** id dell'icona disegnata (src/systems/ui/gameIcons.ts o icons.ts), mai un'emoji */
  icon: z.string(),
  color: hex,
  /** posizione nel giro delle armi (tasto B) */
  order: z.number().int().default(0),
  category: z.enum(['fist', 'blade', 'blunt', 'chain']),
  /** portata in metri */
  reach: z.number().min(0.8).max(6),
  /** semiampiezza del cono del colpo in gradi */
  arc: z.number().min(5).max(80).default(35),
  /** velocità: divide i tempi dei colpi (0,8 = più lenta) */
  speed: z.number().min(0.3).max(2).default(1),
  /** moltiplicatore del costo in vigore */
  vigorMult: z.number().min(0).max(3).default(1),
  light: strikeSchema,
  heavy: strikeSchema,
  rule: z.enum(['nullify', 'breakShield']).optional(),
  /** modello in prima persona (procedurale) */
  model: z.enum(['fist', 'blade', 'chain', 'gauntlet']),
  /** colore del bagliore / della scia */
  glow: hex.default('#ffd27a'),
});
export type WeaponDefinition = z.infer<typeof weaponSchema>;
export function defineWeapon(def: z.input<typeof weaponSchema>): z.input<typeof weaponSchema> {
  return def;
}

// ── modulo D: segni e classi (aggiungi qui sotto) ──
/** soglie condivise delle pose (per i segni in content/gestures/signs.ts) */
export type { PoseParams } from './systems/gestures/recognizers';
/**
 * Classe (loadout) del giocatore nella sandbox: quali incantesimi può usare e modificatori semplici.
 * Aggiungere una classe = creare content/classes/nome.ts con `defineClass`.
 */
export const playerClassSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: localized,
  description: localized,
  /** icona dell'interfaccia (id di src/systems/ui/icons.ts, es. lightning, ward) */
  icon: z.string().default('star'),
  /** ordine nella scelta */
  order: z.number().default(0),
  /** incantesimi disponibili (id) oppure 'all' */
  spells: z.union([z.literal('all'), z.array(z.string()).min(1)]),
  modifiers: z
    .object({
      /** moltiplicatore della vita massima */
      maxHp: z.number().min(0.5).max(2).default(1),
      /** moltiplicatore della potenza degli incantesimi */
      power: z.number().min(0.5).max(2).default(1),
      /** vita rigenerata al secondo */
      regen: z.number().min(0).max(10).default(0),
    })
    .default({ maxHp: 1, power: 1, regen: 0 }),
});
export type PlayerClassDefinition = z.infer<typeof playerClassSchema>;
export function defineClass(def: z.input<typeof playerClassSchema>): z.input<typeof playerClassSchema> {
  return def;
}

/**
 * Patto: rinunci a qualcosa (scudo, respiro) in cambio di potenza. Vale nella sandbox e nel duello.
 * Aggiungere un patto = creare content/vows/nome.ts con `defineVow`.
 */
export const vowSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: localized,
  description: localized,
  icon: z.string().default('vow'),
  order: z.number().default(0),
  forbids: z.array(z.enum(['shield', 'breath'])).default([]),
  power: z.number().min(0.7).max(1.6).default(1),
  patience: z.object({ waitS: z.number().min(0.5).max(10), mult: z.number().min(1).max(1.6), penalty: z.number().min(0.7).max(1) }).optional(),
});
export type VowDefinition = z.infer<typeof vowSchema>;
export function defineVow(def: z.input<typeof vowSchema>): z.input<typeof vowSchema> {
  return def;
}
