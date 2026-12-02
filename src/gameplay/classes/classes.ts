// Classi (loadout) nella sandbox: la classe scelta (impostazione `playerClass`) decide quali incantesimi
// sono disponibili (filtro di SpellSystem), la potenza dei lanci del giocatore (addPowerModifier), la vita
// massima e la rigenerazione del combattente del giocatore. Le regole sono pure (src/combat/loadout.ts),
// le classi sono dati (content/classes). Fuori dalla sandbox (allenamento, duello) non cambia niente.
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { PlayerClassDefinition, SpellDefinition } from '../../sdk';
import { log } from '../../kernel/log';
import { loc, t } from '../../systems/ui/i18n';
import { classAllows, classMaxHp, classPower, regenHp, setMaxHp, type ClassModifiers } from '../../combat';

/** id della classe predefinita (tutti gli incantesimi, nessun modificatore) */
export const DEFAULT_CLASS = 'free';

/** Classe "di riserva" se il registro è vuoto o l'id salvato non esiste più. */
const FALLBACK: PlayerClassDefinition = {
  id: DEFAULT_CLASS,
  name: { it: 'Libera', en: 'Free' },
  description: { it: '', en: '' },
  icon: 'star',
  order: 0,
  spells: 'all',
  modifiers: { maxHp: 1, power: 1, regen: 0 },
};

/** Classe con quell'id, o la predefinita. */
export function resolveClass(list: readonly PlayerClassDefinition[], id: string): PlayerClassDefinition {
  return list.find((c) => c.id === id) ?? list.find((c) => c.id === DEFAULT_CLASS) ?? FALLBACK;
}

/** Insieme degli incantesimi ammessi ('all' = tutti). Gli id sconosciuti si segnalano ma non rompono niente. */
export function allowedSpells(cls: PlayerClassDefinition, known?: (id: string) => boolean): 'all' | ReadonlySet<string> {
  if (cls.spells === 'all') return 'all';
  if (known) for (const id of cls.spells) if (!known(id)) log.warn('classes', `classe "${cls.id}": incantesimo "${id}" sconosciuto`);
  return new Set(cls.spells);
}

export class ClassSystem {
  readonly id = 'classes';
  readonly phase = 'gameplay' as const;
  /** dopo il combattimento (25): la vita massima e la rigenerazione si applicano sullo stato aggiornato */
  readonly order = 26;
  private cls: PlayerClassDefinition = FALLBACK;
  private allowed: 'all' | ReadonlySet<string> = 'all';
  private offPower: (() => void) | null = null;
  /** il filtro non alloca: è una funzione legata una volta sola */
  private readonly filter = (s: SpellDefinition): boolean => !this.inSandbox() || classAllows(this.allowed, s.id);

  constructor(private game: GameContext) {}

  get current(): PlayerClassDefinition {
    return this.cls;
  }

  get modifiers(): ClassModifiers {
    return this.cls.modifiers;
  }

  /** Vita massima del giocatore con questa classe (per chi crea il combattente, es. la vita della sandbox). */
  maxHp(base?: number): number {
    return classMaxHp(this.cls.modifiers, base);
  }

  install(): void {
    const g = this.game;
    const spells = g.services.get(S.spells);
    spells.spellFilter = this.filter;
    this.offPower = spells.addPowerModifier((c) => (c.local && this.inSandbox() ? classPower(this.cls.modifiers) : 1));
    this.select(g.settings.get().playerClass);
    g.settings.subscribe((s) => {
      if (s.playerClass !== this.cls.id) this.select(s.playerClass);
    });
    // le classi possono arrivare dopo (hot reload): si ricalcola
    g.content.classes.onChange(() => this.select(g.settings.get().playerClass));
    g.events.on('mode.changed', (e) => {
      if (e.mode !== 'sandbox') return;
      // ora la sandbox è attiva: l'incantesimo in mano deve essere della classe
      this.select(this.cls.id);
      if (this.cls.id !== DEFAULT_CLASS) g.events.emit('toast', { text: t('class.active', { name: loc(this.cls.name) }), ms: 2200 });
    });
  }

  dispose(): void {
    this.offPower?.();
    this.offPower = null;
    const spells = this.game.services.get(S.spells);
    if (spells.spellFilter === this.filter) spells.spellFilter = null;
  }

  /** Cambia classe (id sconosciuto = predefinita). */
  select(id: string): void {
    const g = this.game;
    this.cls = resolveClass(g.content.classes.list(), id);
    this.allowed = allowedSpells(this.cls, (sid) => !!g.content.spells.get(sid));
    // l'incantesimo in mano non è più della classe: si passa al primo disponibile
    const spells = g.services.get(S.spells);
    if (this.inSandbox() && spells.selected && !classAllows(this.allowed, spells.selected)) spells.selected = spells.available()[0]?.id ?? null;
  }

  inSandbox(): boolean {
    return this.game.services.get(S.modes).current?.id === 'sandbox';
  }

  fixedUpdate(dt: number): void {
    if (!this.inSandbox()) return;
    const s = this.game.services;
    const c = s.get(S.combat).get(s.get(S.spells).casterId);
    if (!c) return;
    setMaxHp(c, classMaxHp(this.cls.modifiers));
    regenHp(c, this.cls.modifiers, dt);
  }
}
