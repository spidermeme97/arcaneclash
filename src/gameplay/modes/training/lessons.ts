// Il percorso di allenamento: una lezione per incantesimo, poi una prova finale mista.
// Solo dati (testi in i18n). Le coordinate sono nel mondo "training" (content/worlds/training.ts).
import type { I18nKey } from '../../../systems/ui/i18n';
import type { TrainingKindId } from './kinds';

export type Goal =
  /** distruggi tutti i bersagli */
  | { type: 'destroy' }
  /** porta i bersagli dentro il cerchio (centro, raggio) */
  | { type: 'zone'; at: [number, number]; radius: number }
  /** solleva i bersagli oltre questa altezza da terra */
  | { type: 'lift'; height: number }
  /** fai fiorire ogni seme lanciando l'incantesimo entro `radius` */
  | { type: 'bloom'; spell: string; radius: number }
  /** para `count` colpi con lo scudo; ogni colpo preso fa ripartire il conto */
  | { type: 'block'; count: number }
  /** parata perfetta seguita da un contrattacco, `count` volte */
  | { type: 'parry'; count: number }
  /** esegui ognuno di questi gesti di movimento (con mouse e tastiera vale lanciare la magia collegata) */
  | { type: 'gesture'; ids: readonly string[] }
  /** percorso: attraversa le porte in ordine, ognuna col suo movimento */
  | { type: 'course'; gates: readonly Gate[] }
  /** arriva nel cerchio senza farti colpire dalle torrette (se ti colpiscono riparti) */
  | { type: 'dodge'; at: [number, number]; radius: number }
  /** movimenti: corsa, scatto laterale, scivolata */
  | { type: 'moves'; ids: readonly ('sprint' | 'dash' | 'slide')[] }
  /** fai crollare la struttura, poi riavvolgi il tempo */
  | { type: 'rewind'; at: [number, number]; radius: number }
  /**
   * lista di cose da fare con le meccaniche di combattimento (pugni, Scintilla, armi, Intonazione, Santuario).
   * Ogni voce ha nome e istruzioni per tastiera e per webcam in i18n (`train.ar.item.<id>`, `.kbm`, `.hands`).
   * Voci: strike, echo, dash, spark-N, weapon-<arma>, chant, chant-strong, minimal-circle, domain, sure-hit-N.
   * I fantocci di queste prove non si rompono: si può provare quanto si vuole.
   */
  | { type: 'checklist'; ids: readonly string[] };

/** Porta del percorso: run = basta passarci, slide = passaci scivolando, jump = saltando, dash = scattando. */
export type GateKind = 'run' | 'slide' | 'jump' | 'dash';
export interface Gate {
  at: [number, number];
  kind: GateKind;
}

export interface Spawn {
  kind: TrainingKindId;
  at: [number, number];
  /** altezza da terra (per chi fluttua) */
  y?: number;
  /** torrette: ritardo del primo colpo (s), per alternare più torrette */
  delay?: number;
}

export interface Lesson {
  id: string;
  /** incantesimo da usare (null = scelta libera, prova finale) */
  spell: string | null;
  /** combo da scoprire (id `combo-…`): la scheda mostra i due incantesimi da unire */
  combo?: string;
  /** prova delle rune: con mani o touch contano solo i colpi lanciati disegnando la runa */
  rune?: boolean;
  /** comando da usare quando la prova non riguarda un incantesimo (scudo, gesti) */
  control?: I18nKey;
  title: I18nKey;
  goalText: I18nKey;
  tip: I18nKey;
  /** suggerimento mostrato dopo un tentativo sbagliato o dopo un po' di tempo */
  help: I18nKey;
  /** la barra Risonanza parte piena (prova del Santuario) */
  resonance?: boolean;
  /** dove si mette il giocatore e dove guarda */
  stand: [number, number];
  look: [number, number];
  spawns: Spawn[];
  goal: Goal;
}

export const SPELL_LESSONS: readonly Lesson[] = [
  {
    id: 'fire', spell: 'fireball', title: 'train.fire.title', goalText: 'train.fire.goal', tip: 'train.fire.tip', help: 'train.fire.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'straw', at: [-4, 2] }, { kind: 'straw', at: [0, -1] }, { kind: 'straw', at: [4, 2] }],
    goal: { type: 'destroy' },
  },
  {
    id: 'lightning', spell: 'lightning', title: 'train.lightning.title', goalText: 'train.lightning.goal', tip: 'train.lightning.tip', help: 'train.lightning.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'iron', at: [-3.5, 1] }, { kind: 'iron', at: [3.5, 1] }],
    goal: { type: 'destroy' },
  },
  {
    id: 'frost', spell: 'frost', title: 'train.frost.title', goalText: 'train.frost.goal', tip: 'train.frost.tip', help: 'train.frost.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'spirit', at: [-4, 2], y: 1.6 }, { kind: 'spirit', at: [4, 0], y: 2.2 }],
    goal: { type: 'destroy' },
  },
  {
    id: 'wind', spell: 'wind', title: 'train.wind.title', goalText: 'train.wind.goal', tip: 'train.wind.tip', help: 'train.wind.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'lantern', at: [-2.5, 4], y: 1.3 }, { kind: 'lantern', at: [0, 3], y: 1.5 }, { kind: 'lantern', at: [2.5, 4], y: 1.2 }],
    goal: { type: 'zone', at: [0, -6], radius: 3.4 },
  },
  {
    id: 'singularity', spell: 'singularity', title: 'train.singularity.title', goalText: 'train.singularity.goal', tip: 'train.singularity.tip', help: 'train.singularity.help',
    stand: [0, 13], look: [0, 0],
    spawns: [
      { kind: 'crystal', at: [-5, 1], y: 1.4 }, { kind: 'crystal', at: [-2.5, -2], y: 2 }, { kind: 'crystal', at: [0, 2], y: 1.2 },
      { kind: 'crystal', at: [2.5, -1.5], y: 1.8 }, { kind: 'crystal', at: [5, 1.5], y: 1.5 },
    ],
    goal: { type: 'destroy' },
  },
  {
    id: 'tornado', spell: 'tornado', title: 'train.tornado.title', goalText: 'train.tornado.goal', tip: 'train.tornado.tip', help: 'train.tornado.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'cloth', at: [-3, 0] }, { kind: 'cloth', at: [3, -1] }],
    goal: { type: 'lift', height: 3.5 },
  },
  {
    id: 'growth', spell: 'growth', title: 'train.growth.title', goalText: 'train.growth.goal', tip: 'train.growth.tip', help: 'train.growth.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'seed', at: [-6, 3] }, { kind: 'seed', at: [0, -2] }, { kind: 'seed', at: [6, 3] }],
    goal: { type: 'bloom', spell: 'growth', radius: 3 },
  },
  {
    id: 'gestures', spell: null, control: 'train.ctl.gestures', title: 'train.gestures.title', goalText: 'train.gestures.goal', tip: 'train.gestures.tip', help: 'train.gestures.help',
    stand: [0, 13], look: [0, 0],
    spawns: [],
    goal: { type: 'gesture', ids: ['thrust', 'sweep', 'pull', 'rise'] },
  },
  {
    id: 'steam', spell: null, combo: 'combo-steam', title: 'train.steam.title', goalText: 'train.steam.goal', tip: 'train.steam.tip', help: 'train.steam.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'magma', at: [-4.5, 1] }, { kind: 'magma', at: [4.5, -1] }],
    goal: { type: 'destroy' },
  },
  {
    id: 'shatter', spell: null, combo: 'combo-shatter', title: 'train.shatter.title', goalText: 'train.shatter.goal', tip: 'train.shatter.tip', help: 'train.shatter.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'glacier', at: [-4.5, 0] }, { kind: 'glacier', at: [4.5, 1] }],
    goal: { type: 'destroy' },
  },
  {
    id: 'firestorm', spell: null, combo: 'combo-firestorm', title: 'train.firestorm.title', goalText: 'train.firestorm.goal', tip: 'train.firestorm.tip', help: 'train.firestorm.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'thorn', at: [-7, -1] }, { kind: 'thorn', at: [7, -2] }],
    goal: { type: 'destroy' },
  },
  {
    id: 'shield', spell: null, control: 'train.ctl.shield', title: 'train.shield.title', goalText: 'train.shield.goal', tip: 'train.shield.tip', help: 'train.shield.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'turret', at: [0, -2] }, { kind: 'turret', at: [-12, 10], delay: 1.4 }],
    goal: { type: 'block', count: 4 },
  },
  {
    id: 'parry', spell: null, control: 'train.ctl.parry', title: 'train.parry.title', goalText: 'train.parry.goal', tip: 'train.parry.tip', help: 'train.parry.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'turret', at: [0, -4] }],
    goal: { type: 'parry', count: 2 },
  },
  {
    id: 'twohands', spell: null, control: 'train.ctl.twohands', title: 'train.twohands.title', goalText: 'train.twohands.goal', tip: 'train.twohands.tip', help: 'train.twohands.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'iron', at: [-3, -2] }, { kind: 'turret', at: [4, -4] }],
    goal: { type: 'gesture', ids: ['bow', 'clap'] },
  },
  {
    id: 'ward', spell: 'ward', title: 'train.ward.title', goalText: 'train.ward.goal', tip: 'train.ward.tip', help: 'train.ward.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'turret', at: [0, -2] }],
    goal: { type: 'block', count: 3 },
  },
  {
    id: 'time', spell: 'time', title: 'train.time.title', goalText: 'train.time.goal', tip: 'train.time.tip', help: 'train.time.help',
    stand: [-14, 12], look: [-22, -2],
    spawns: [],
    goal: { type: 'rewind', at: [-22, -4], radius: 7 },
  },
  {
    id: 'final', spell: null, title: 'train.final.title', goalText: 'train.final.goal', tip: 'train.final.tip', help: 'train.final.help',
    stand: [0, 13], look: [0, 0],
    spawns: [
      { kind: 'straw', at: [-6, 1] }, { kind: 'iron', at: [-2, -2] }, { kind: 'spirit', at: [2, -1], y: 1.8 },
      { kind: 'straw', at: [6, 1] }, { kind: 'iron', at: [4, 3] }, { kind: 'magma', at: [0, -6] },
    ],
    goal: { type: 'destroy' },
  },
];

export const PARKOUR_LESSONS: readonly Lesson[] = [
  {
    id: 'moves', spell: null, control: 'train.ctl.moves', title: 'train.moves.title', goalText: 'train.moves.goal', tip: 'train.moves.tip', help: 'train.moves.help',
    stand: [0, 13], look: [0, 0],
    spawns: [],
    goal: { type: 'moves', ids: ['sprint', 'dash', 'slide'] },
  },
  {
    id: 'pk-run', spell: null, control: 'train.ctl.course', title: 'train.pk-run.title', goalText: 'train.pk-run.goal', tip: 'train.pk-run.tip', help: 'train.pk-run.help',
    stand: [0, 20], look: [0, 0],
    spawns: [],
    goal: { type: 'course', gates: [{ at: [-4, 12], kind: 'run' }, { at: [4, 5], kind: 'run' }, { at: [-4, -2], kind: 'run' }, { at: [3, -9], kind: 'run' }, { at: [0, -15], kind: 'run' }] },
  },
  {
    id: 'pk-slide', spell: null, control: 'train.ctl.course', title: 'train.pk-slide.title', goalText: 'train.pk-slide.goal', tip: 'train.pk-slide.tip', help: 'train.pk-slide.help',
    stand: [0, 20], look: [0, 0],
    spawns: [],
    goal: { type: 'course', gates: [{ at: [0, 12], kind: 'slide' }, { at: [-3, 4], kind: 'run' }, { at: [-3, -3], kind: 'slide' }, { at: [2, -10], kind: 'slide' }] },
  },
  {
    id: 'pk-jump', spell: null, control: 'train.ctl.course', title: 'train.pk-jump.title', goalText: 'train.pk-jump.goal', tip: 'train.pk-jump.tip', help: 'train.pk-jump.help',
    stand: [0, 20], look: [0, 0],
    spawns: [],
    goal: { type: 'course', gates: [{ at: [0, 12], kind: 'jump' }, { at: [0, 5], kind: 'jump' }, { at: [-3, -2], kind: 'run' }, { at: [-3, -9], kind: 'jump' }] },
  },
  {
    id: 'pk-dash', spell: null, control: 'train.ctl.course', title: 'train.pk-dash.title', goalText: 'train.pk-dash.goal', tip: 'train.pk-dash.tip', help: 'train.pk-dash.help',
    stand: [0, 20], look: [0, 0],
    spawns: [],
    goal: { type: 'course', gates: [{ at: [0, 12], kind: 'dash' }, { at: [-5, 5], kind: 'dash' }, { at: [1, -2], kind: 'dash' }, { at: [-2, -9], kind: 'run' }] },
  },
  {
    id: 'pk-dodge', spell: null, control: 'train.ctl.course', title: 'train.pk-dodge.title', goalText: 'train.pk-dodge.goal', tip: 'train.pk-dodge.tip', help: 'train.pk-dodge.help',
    stand: [-4, 20], look: [-4, 0],
    spawns: [{ kind: 'turret', at: [9, 6] }, { kind: 'turret', at: [9, -6], delay: 0.9 }],
    goal: { type: 'dodge', at: [-4, -12], radius: 2.6 },
  },
  {
    id: 'pk-final', spell: null, control: 'train.ctl.course', title: 'train.pk-final.title', goalText: 'train.pk-final.goal', tip: 'train.pk-final.tip', help: 'train.pk-final.help',
    stand: [0, 20], look: [0, 0],
    spawns: [],
    goal: { type: 'course', gates: [{ at: [-3, 13], kind: 'run' }, { at: [3, 7], kind: 'slide' }, { at: [3, 1], kind: 'jump' }, { at: [-3, -4], kind: 'dash' }, { at: [-3, -10], kind: 'slide' }, { at: [3, -15], kind: 'jump' }, { at: [8, -19], kind: 'run' }] },
  },
];

export const RUNE_LESSONS: readonly Lesson[] = [
  {
    id: 'runes', spell: null, control: 'train.ctl.runes', title: 'train.runes.title', goalText: 'train.runes.goal', tip: 'train.runes.tip', help: 'train.runes.help',
    stand: [0, 13], look: [0, 0],
    spawns: [],
    goal: { type: 'gesture', ids: ['rune-triangle', 'rune-zigzag', 'rune-circle', 'rune-spiral'] },
  },
  {
    id: 'rn-triangle', spell: 'fireball', rune: true, title: 'train.rn-triangle.title', goalText: 'train.rn-triangle.goal', tip: 'train.rn-triangle.tip', help: 'train.rn-triangle.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'straw', at: [-4, 2] }, { kind: 'straw', at: [4, 0] }],
    goal: { type: 'destroy' },
  },
  {
    id: 'rn-zigzag', spell: 'lightning', rune: true, title: 'train.rn-zigzag.title', goalText: 'train.rn-zigzag.goal', tip: 'train.rn-zigzag.tip', help: 'train.rn-zigzag.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'iron', at: [-3.5, 1] }, { kind: 'iron', at: [3.5, -1] }],
    goal: { type: 'destroy' },
  },
  {
    id: 'rn-circle', spell: 'singularity', rune: true, title: 'train.rn-circle.title', goalText: 'train.rn-circle.goal', tip: 'train.rn-circle.tip', help: 'train.rn-circle.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'crystal', at: [-3, 0], y: 1.4 }, { kind: 'crystal', at: [-1, -2], y: 2 }, { kind: 'crystal', at: [1.5, 1], y: 1.2 }, { kind: 'crystal', at: [3.5, -1.5], y: 1.8 }],
    goal: { type: 'destroy' },
  },
  {
    id: 'rn-spiral', spell: 'tornado', rune: true, title: 'train.rn-spiral.title', goalText: 'train.rn-spiral.goal', tip: 'train.rn-spiral.tip', help: 'train.rn-spiral.help',
    stand: [0, 13], look: [0, 0],
    spawns: [{ kind: 'cloth', at: [-3, 0] }, { kind: 'cloth', at: [3, -1] }],
    goal: { type: 'lift', height: 3.5 },
  },
  {
    id: 'rn-final', spell: null, rune: true, title: 'train.rn-final.title', goalText: 'train.rn-final.goal', tip: 'train.rn-final.tip', help: 'train.rn-final.help',
    stand: [0, 13], look: [0, 0],
    spawns: [
      { kind: 'straw', at: [-6, 1] }, { kind: 'iron', at: [-2, -2] }, { kind: 'straw', at: [3, -1] }, { kind: 'iron', at: [6, 2] },
    ],
    goal: { type: 'destroy' },
  },
];

/** Le arti del combattimento: pugni e Vigore, Scintilla, armi, Intonazione, Cerchio Minimo, Santuario. */
/** un fantoccio proprio davanti, a portata di pugno (le prove partono da [0, 12.6]) */
const near: Spawn[] = [{ kind: 'straw', at: [0, 10.6] }];
export const ARTS_LESSONS: readonly Lesson[] = [
  {
    id: 'ar-strike', spell: null, control: 'train.ctl.ar-strike', title: 'train.ar-strike.title', goalText: 'train.ar-strike.goal', tip: 'train.ar-strike.tip', help: 'train.ar-strike.help',
    stand: [0, 12.6], look: [0, 9], spawns: near,
    goal: { type: 'checklist', ids: ['strike', 'echo', 'dash'] },
  },
  {
    id: 'ar-spark', spell: null, control: 'train.ctl.ar-strike', title: 'train.ar-spark.title', goalText: 'train.ar-spark.goal', tip: 'train.ar-spark.tip', help: 'train.ar-spark.help',
    stand: [0, 12.6], look: [0, 9], spawns: near,
    goal: { type: 'checklist', ids: ['spark-1', 'spark-2'] },
  },
  {
    id: 'ar-weapons', spell: null, control: 'train.ctl.ar-weapons', title: 'train.ar-weapons.title', goalText: 'train.ar-weapons.goal', tip: 'train.ar-weapons.tip', help: 'train.ar-weapons.help',
    stand: [0, 12.6], look: [0, 9], spawns: near,
    goal: { type: 'checklist', ids: ['weapon-void-blade', 'weapon-pilgrim-chain', 'weapon-granite-gauntlet'] },
  },
  {
    id: 'ar-chant', spell: null, control: 'train.ctl.ar-chant', title: 'train.ar-chant.title', goalText: 'train.ar-chant.goal', tip: 'train.ar-chant.tip', help: 'train.ar-chant.help',
    stand: [0, 13], look: [0, 0], spawns: [{ kind: 'straw', at: [-3, 2] }, { kind: 'straw', at: [3, 2] }],
    goal: { type: 'checklist', ids: ['chant', 'chant-strong'] },
  },
  {
    id: 'ar-circle', spell: null, control: 'train.ctl.ar-circle', title: 'train.ar-circle.title', goalText: 'train.ar-circle.goal', tip: 'train.ar-circle.tip', help: 'train.ar-circle.help',
    stand: [0, 13], look: [0, 0], spawns: [],
    goal: { type: 'checklist', ids: ['minimal-circle'] },
  },
  {
    id: 'ar-domain', spell: null, control: 'train.ctl.ar-domain', title: 'train.ar-domain.title', goalText: 'train.ar-domain.goal', tip: 'train.ar-domain.tip', help: 'train.ar-domain.help',
    stand: [0, 13], look: [0, 6], resonance: true,
    spawns: [{ kind: 'straw', at: [-5, 8] }, { kind: 'straw', at: [5, 8] }, { kind: 'straw', at: [0, 5] }],
    goal: { type: 'checklist', ids: ['domain', 'sure-hit-1', 'sure-hit-2', 'sure-hit-3'] },
  },
];

export type CourseId = 'spells' | 'parkour' | 'runes' | 'arts';

/** Gli allenamenti del menu: magie, percorso a ostacoli, rune, arti del combattimento. */
export const COURSES: Record<CourseId, readonly Lesson[]> = {
  spells: SPELL_LESSONS,
  parkour: PARKOUR_LESSONS,
  runes: RUNE_LESSONS,
  arts: ARTS_LESSONS,
};

export function isCourseId(v: unknown): v is CourseId {
  return v === 'spells' || v === 'parkour' || v === 'runes' || v === 'arts';
}

/** Voci della lista di una prova "checklist" (per i controlli automatici delle traduzioni). */
export function checklistItems(l: Lesson): readonly string[] {
  return l.goal.type === 'checklist' ? l.goal.ids : [];
}

/** Tutte le prove (per i controlli automatici). */
export const LESSONS: readonly Lesson[] = [...SPELL_LESSONS, ...PARKOUR_LESSONS, ...RUNE_LESSONS, ...ARTS_LESSONS];


/** Valutazione finale in stelle (1–3) dal tempo totale, dai colpi sprecati e dal numero di prove. */
export function stars(seconds: number, wasted: number, lessons: number): 1 | 2 | 3 {
  const score = seconds + wasted * 8;
  const n = Math.max(1, lessons);
  if (score < n * 30) return 3;
  if (score < n * 56) return 2;
  return 1;
}
