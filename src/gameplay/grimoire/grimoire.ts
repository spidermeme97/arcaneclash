// Grimorio: prima della partita scegli le magie che porti (principali + secondarie, con un budget di punti).
// Nella sandbox e nel duello la ruota mostra solo quelle, nell'ordine del grimorio (principali nell'anello interno).
// Le regole pure stanno in src/combat/grimoire.ts; qui solo il collegamento con impostazioni, contenuti e SpellSystem.
// Le vecchie classi diventano "scelte rapide": le loro magie riempiono il grimorio.
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { PlayerClassDefinition, SpellDefinition } from '../../sdk';
import {
  GRIMOIRE_LIMITS, grimoireCost, grimoireFrom, grimoireIndex, grimoireSpells, normalizeGrimoire, type Grimoire, type GrimoireSpell,
} from '../../combat';

/** Modalità in cui vale il grimorio (l'allenamento ha le sue lezioni). */
const GRIMOIRE_MODES = new Set(['sandbox', 'duel', 'ffa']);

/** Si sceglie nel grimorio: niente magie solo-gesto (Arco, Battito) né combo, che restano sempre attive. */
export const isGrimoireSpell = (s: SpellDefinition): boolean => !s.gestureOnly && !s.combo;

export function grimoirePool(spells: readonly SpellDefinition[]): GrimoireSpell[] {
  return spells.filter(isGrimoireSpell).map((s) => ({ id: s.id, cost: s.cost }));
}

export interface GrimoirePreset {
  id: string;
  name: SpellDefinition['name'];
  icon: string;
  grimoire: Grimoire;
}

/** Scelte rapide: le classi (tranne quella "libera") diventano grimori pronti, entro i punti. */
export function grimoirePresets(classes: readonly PlayerClassDefinition[], pool: readonly GrimoireSpell[]): GrimoirePreset[] {
  return [...classes]
    .filter((c) => c.spells !== 'all')
    .sort((a, b) => a.order - b.order)
    .map((c) => ({ id: c.id, name: c.name, icon: c.icon, grimoire: grimoireFrom(c.spells as string[], pool) }));
}

export class GrimoireSystem {
  readonly id = 'grimoire';
  private grimoire: Grimoire = { main: [], side: [] };
  private readonly filter = (s: SpellDefinition): boolean => !this.active() || !isGrimoireSpell(s) || grimoireIndex(this.grimoire, s.id) >= 0;
  private readonly order = (s: SpellDefinition): number => {
    const i = grimoireIndex(this.grimoire, s.id);
    return i < 0 ? 1000 + s.slot : i;
  };

  constructor(private game: GameContext) {}

  get current(): Grimoire {
    return this.grimoire;
  }

  pool(): GrimoireSpell[] {
    return grimoirePool(this.game.content.spells.list());
  }

  presets(): GrimoirePreset[] {
    return grimoirePresets(this.game.content.classes.list(), this.pool());
  }

  /** Il grimorio salvato, reso valido; vuoto (o quasi) = quello predefinito. */
  resolve(saved: Partial<Grimoire> | undefined): Grimoire {
    const pool = this.pool();
    const g = normalizeGrimoire(saved, pool);
    if (grimoireSpells(g).length > 0) return g;
    return grimoireFrom(['fireball', 'lightning', 'frost', 'cleave', 'wind', 'swap'], pool);
  }

  cost(g: Grimoire = this.grimoire): number {
    return grimoireCost(g, this.pool());
  }

  readonly limits = GRIMOIRE_LIMITS;

  install(): void {
    const g = this.game;
    const spells = g.services.get(S.spells);
    spells.spellFilter = this.filter;
    spells.spellOrder = this.order;
    // le classi ora sono scelte rapide del grimorio: nessun bonus nascosto da una classe salvata prima
    if (g.settings.get().playerClass !== 'free') g.settings.set({ playerClass: 'free' });
    this.apply();
    g.settings.subscribe(() => this.apply());
    g.content.spells.onChange(() => this.apply());
    g.events.on('mode.changed', () => this.apply());
  }

  dispose(): void {
    const spells = this.game.services.get(S.spells);
    if (spells.spellFilter === this.filter) spells.spellFilter = null;
    if (spells.spellOrder === this.order) spells.spellOrder = null;
    spells.mainCount = 0;
  }

  private active(): boolean {
    const m = this.game.services.get(S.modes).current?.id;
    return !!m && GRIMOIRE_MODES.has(m);
  }

  /** Ricalcola grimorio, anello interno e magia in mano dopo un cambio di impostazioni o di modalità. */
  private apply(): void {
    const g = this.game;
    this.grimoire = this.resolve(g.settings.get().grimoire);
    const spells = g.services.get(S.spells);
    const avail = spells.available();
    // nell'anello interno solo le principali usabili in questa modalità (es. il Tempo non c'è nel duello)
    spells.mainCount = this.active() ? avail.filter((s) => this.grimoire.main.includes(s.id)).length : 0;
    if (this.active() && spells.selected && !avail.some((s) => s.id === spells.selected)) spells.selected = avail[0]?.id ?? null;
  }
}
