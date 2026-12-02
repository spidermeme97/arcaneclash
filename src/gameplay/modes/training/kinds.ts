// Tipi di bersaglio dell'allenamento: punti vita, debolezze, immunità e come reagiscono alle spinte.
// Logica pura (niente three): si testa da sola e decide cosa succede a ogni colpo.

export type TrainingKindId =
  | 'straw' | 'iron' | 'spirit' | 'lantern' | 'crystal' | 'cloth' | 'seed' | 'turret'
  | 'magma' | 'glacier' | 'thorn';

export interface TrainingKind {
  id: TrainingKindId;
  hp: number;
  /** incantesimi che fanno danno doppio */
  weak: readonly string[];
  /** incantesimi che non fanno nulla (si mostra "Immune") */
  immune: readonly string[];
  /** incantesimi che lo curano invece di ferirlo */
  heals?: readonly string[];
  /** incantesimi che non feriscono ma "preparano" la combo (si mostra "Pronto!", non è un errore) */
  primes?: readonly string[];
  /** si sposta quando viene spinto (vento, tornado, singolarità) */
  pushable: boolean;
  /** fluttua a mezz'aria (non cade a terra) */
  floats: boolean;
  /** raggio e mezza altezza del volume colpibile */
  radius: number;
  halfHeight: number;
  /** distrutto solo da una condizione di posizione (zona, altezza), non dal danno */
  positional?: boolean;
}

const ALL_DAMAGING = ['fireball', 'lightning', 'frost', 'singularity'] as const;
const except = (...keep: string[]) => ALL_DAMAGING.filter((s) => !keep.includes(s));
/** tutto ciò che fa danno, combo comprese: i golem rispondono solo alla loro combo */
const ALL_WITH_COMBOS = [...ALL_DAMAGING, 'combo-steam', 'combo-shatter', 'combo-firestorm'] as const;
const onlyCombo = (combo: string) => ALL_WITH_COMBOS.filter((s) => s !== combo);

export const KINDS: Record<TrainingKindId, TrainingKind> = {
  // paglia: tutto la ferisce, il fuoco di più
  straw: { id: 'straw', hp: 30, weak: ['fireball'], immune: [], pushable: false, floats: false, radius: 0.55, halfHeight: 0.95 },
  // ferro: il fuoco non lo scalfisce, il fulmine sì
  iron: { id: 'iron', hp: 40, weak: ['lightning'], immune: ['fireball', 'frost'], pushable: false, floats: false, radius: 0.6, halfHeight: 1.1 },
  // spirito di fuoco: il fuoco lo nutre, il fulmine lo attraversa, il gelo lo spegne
  spirit: { id: 'spirit', hp: 30, weak: ['frost'], immune: ['lightning'], heals: ['fireball'], pushable: false, floats: true, radius: 0.6, halfHeight: 0.6 },
  // lanterna: si sposta solo col vento, va portata nel cerchio
  lantern: { id: 'lantern', hp: 1, weak: [], immune: [...ALL_DAMAGING], pushable: true, floats: true, radius: 0.5, halfHeight: 0.5, positional: true },
  // cristalli: troppo piccoli e sparsi per un colpo singolo; solo la singolarità li raccoglie e li rompe
  crystal: { id: 'crystal', hp: 12, weak: ['singularity'], immune: except('singularity'), pushable: true, floats: true, radius: 0.4, halfHeight: 0.4 },
  // fantoccio di stoffa: va sollevato dal tornado
  cloth: { id: 'cloth', hp: 1, weak: [], immune: [...ALL_DAMAGING], pushable: true, floats: false, radius: 0.5, halfHeight: 0.9, positional: true },
  // seme magico: non si colpisce, si fa fiorire con Crescita
  seed: { id: 'seed', hp: 1, weak: [], immune: [...ALL_DAMAGING], pushable: false, floats: false, radius: 0.6, halfHeight: 0.4, positional: true },
  // torretta: spara palle di fuoco; non va distrutta, va parata
  turret: { id: 'turret', hp: 1, weak: [], immune: [...ALL_DAMAGING], pushable: false, floats: false, radius: 0.7, halfHeight: 1.2, positional: true },
  // golem di magma: la roccia rovente si spacca solo con lo shock termico (Gelo poi Fuoco = Vapore)
  magma: { id: 'magma', hp: 24, weak: ['combo-steam'], immune: onlyCombo('combo-steam'), primes: ['frost', 'fireball'], pushable: false, floats: false, radius: 0.8, halfHeight: 1.15 },
  // statua di ghiaccio: prima la si gela fino al cuore, poi il fulmine la frantuma (Gelo poi Fulmine)
  glacier: { id: 'glacier', hp: 24, weak: ['combo-shatter'], immune: onlyCombo('combo-shatter'), primes: ['frost', 'lightning'], pushable: false, floats: false, radius: 0.75, halfHeight: 1.15 },
  // rovo antico: troppo umido per il fuoco da solo, il vento lo attizza (Vento poi Fuoco = Tempesta di fuoco)
  thorn: { id: 'thorn', hp: 24, weak: ['combo-firestorm'], immune: onlyCombo('combo-firestorm'), primes: ['wind', 'fireball'], pushable: false, floats: false, radius: 0.85, halfHeight: 1.1 },
};

export type HitVerdict = 'weak' | 'normal' | 'immune' | 'heal' | 'prime';

export interface HitResult {
  verdict: HitVerdict;
  /** variazione dei punti vita (negativa = danno) */
  delta: number;
}

/** Cosa succede quando l'incantesimo `spellId` con danno base `damage` colpisce un bersaglio di tipo `kind`. */
export function resolveHit(kind: TrainingKind, spellId: string, damage: number): HitResult {
  if (kind.heals?.includes(spellId)) return { verdict: 'heal', delta: Math.max(4, damage * 0.5) };
  if (kind.primes?.includes(spellId)) return { verdict: 'prime', delta: 0 };
  if (kind.immune.includes(spellId)) return { verdict: 'immune', delta: 0 };
  // anche un colpo leggero (es. esplosione di bordo) deve fare qualcosa a un bersaglio debole
  if (kind.weak.includes(spellId)) return { verdict: 'weak', delta: -Math.max(12, damage * 2) };
  return { verdict: 'normal', delta: -damage };
}

/** Punti vita dopo il colpo, tra 0 e il massimo. */
export function applyHp(kind: TrainingKind, hp: number, r: HitResult): number {
  return Math.max(0, Math.min(kind.hp, hp + r.delta));
}
