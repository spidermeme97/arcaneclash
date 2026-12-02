// Patti nel gioco: il patto scelto (impostazione `playerVow`) blocca ciò a cui rinunci (scudo, Respiro) e
// moltiplica la potenza dei lanci del giocatore (addPowerModifier). Vale nella sandbox e nel duello.
// Regole pure in src/combat/vows.ts, i patti sono dati (content/vows).
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { VowDefinition } from '../../sdk';
import { loc, t } from '../../systems/ui/i18n';
import { NO_VOW, vowForbids, vowPower, type VowForbid, type VowTerms } from '../../combat';

export const DEFAULT_VOW = 'none';

export class VowSystem {
  readonly id = 'vows';
  private vow: VowDefinition | null = null;
  private terms: VowTerms = NO_VOW;
  private lastCastAt = -1e9;
  private offPower: (() => void) | null = null;

  constructor(private game: GameContext) {}

  get current(): VowDefinition | null {
    return this.vow;
  }

  /** Il patto vale qui? */
  applies(): boolean {
    const mode = this.game.services.get(S.modes).current?.id;
    return mode === 'sandbox' || mode === 'duel' || mode === 'ffa';
  }

  forbids(what: VowForbid): boolean {
    return this.applies() && vowForbids(this.terms, what);
  }

  install(): void {
    const g = this.game;
    const spells = g.services.get(S.spells);
    const combat = g.services.get(S.combat);
    this.offPower = spells.addPowerModifier((c) => {
      if (!c.local || !this.applies()) return 1;
      const m = vowPower(this.terms, combat.time - this.lastCastAt);
      this.lastCastAt = combat.time;
      return m;
    });
    this.select(g.settings.get().playerVow);
    g.settings.subscribe((s) => {
      if (s.playerVow !== (this.vow?.id ?? DEFAULT_VOW)) this.select(s.playerVow);
    });
    g.content.vows.onChange(() => this.select(g.settings.get().playerVow));
    g.events.on('mode.changed', () => {
      this.lastCastAt = -1e9;
      if (this.applies() && this.vow && this.vow.id !== DEFAULT_VOW) {
        g.events.emit('toast', { text: t('vow.active', { name: loc(this.vow.name) }), ms: 2200 });
      }
    });
  }

  /** Ogni frame: lo scudo vietato resta giù. */
  update(): void {
    this.game.services.get(S.shield).vowLocked = this.forbids('shield');
  }

  dispose(): void {
    this.offPower?.();
    this.offPower = null;
  }

  private select(id: string): void {
    const list = this.game.content.vows.list();
    this.vow = list.find((v) => v.id === id) ?? list.find((v) => v.id === DEFAULT_VOW) ?? null;
    this.terms = this.vow ? { forbids: this.vow.forbids, power: this.vow.power, patience: this.vow.patience } : NO_VOW;
  }
}

/** Patti del registro in ordine, come scelte dell'interfaccia. */
export function vowChoices(list: readonly VowDefinition[]): { id: string; name: string; description: string; icon: string }[] {
  return [...list].sort((a, b) => a.order - b.order).map((v) => ({ id: v.id, name: loc(v.name), description: loc(v.description), icon: v.icon }));
}
