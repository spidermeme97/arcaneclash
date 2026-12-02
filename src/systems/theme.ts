// Applica un tema a tutto ciò che ha un aspetto. Cambiare tema non ricarica nulla.
import type { ThemeDefinition } from '../sdk';
import type { GameContext } from '../game/context';
import { S } from '../game/context';
import type { MaterialLibrary } from '../adapters/render/materials';
import { log } from '../kernel/log';

export class ThemeService {
  current: ThemeDefinition | null = null;

  constructor(private game: GameContext, private materials: MaterialLibrary) {}

  apply(id: string): boolean {
    const t = this.game.content.themes.get(id) ?? this.game.content.themes.list()[0];
    if (!t) {
      log.error('theme', 'nessun tema registrato');
      return false;
    }
    const s = this.game.services;
    s.get(S.render).applyTheme(t);
    this.materials.applyTheme(t);
    s.get(S.world).applyTheme(t);
    s.get(S.pieces).applyTheme(t);
    s.get(S.vfx).applyTheme(t);
    const player = s.get(S.player);
    player.wizard.setColors(t.palette.robe[0], t.palette.robe[1]);
    player.hand.setGlowColor(t.vfx.arcane);
    this.current = t;
    this.game.events.emit('theme.changed', { themeId: t.id });
    return true;
  }
}
