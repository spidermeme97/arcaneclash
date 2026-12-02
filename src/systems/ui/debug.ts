// Pannello debug (tasto \): tema, scorrimento del tempo, soglie dei gesti dal vivo, replay delle mani, log.
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import { log } from '../../kernel/log';
import { loc } from './i18n';
import type { RecordedSession } from '../../adapters/handtracking/replay';

export interface DebugHooks {
  loadReplay(session: RecordedSession): void;
  setTheme(id: string): void;
}

export class DebugPanel {
  private gui: GUI | null = null;

  constructor(private game: GameContext, private hooks: DebugHooks) {}

  toggle(): void {
    if (this.gui) {
      this.gui.destroy();
      this.gui = null;
      return;
    }
    const gui = new GUI({ title: 'ArcaneClash · debug' });
    gui.domElement.style.zIndex = '30';
    this.gui = gui;
    const s = this.game.services;

    const themes = Object.fromEntries(this.game.content.themes.list().map((t) => [loc(t.name), t.id]));
    const state = { theme: s.get(S.theme).current?.id ?? '', timeScale: 1 };
    gui.add(state, 'theme', themes).name('Tema').onChange((id: string) => this.hooks.setTheme(id));
    gui.add(state, 'timeScale', 0.05, 2, 0.05).name('Velocità tempo').onChange((v: number) => (this.game.loop.timeScale = v));

    const pieces = s.get(S.pieces);
    const phys = gui.addFolder('Fisica');
    phys.add(pieces, 'maxActive', 50, 1500, 10).name('Corpi attivi max');

    const hands = s.tryGet(S.hands);
    if (hands) {
      const g = gui.addFolder('Gesti (soglie)');
      const p = hands.poses.params;
      g.add(p, 'extended', 0.9, 1.8, 0.01).name('Dito disteso >');
      g.add(p, 'folded', 0.6, 1.4, 0.01).name('Dito piegato <');
      g.add(p, 'pinchClose', 0.1, 0.6, 0.01).name('Pizzico chiuso <');
      g.add(p, 'pinchOpen', 0.2, 0.8, 0.01).name('Pizzico aperto >');
      g.add(p, 'pinchRelease', 0.1, 0.6, 0.01).name('Pizzico: rilascio se risale >');
      g.add(p, 'fistRelease', 0.1, 0.6, 0.01).name('Pugno: rilascio se si apre >');
      g.add(p, 'pushIn', 1.05, 1.6, 0.01).name('Scudo: spinta per alzare >');
      g.add(p, 'pushOut', 1.0, 1.3, 0.01).name('Scudo: resta alzato finché >');
      g.add(p, 'thrustRate', 0.3, 2.5, 0.05).name('Spinta: velocità >');
      g.add(p, 'pullRate', 0.3, 2.5, 0.05).name('Strappo: velocità >');
      g.add(p, 'riseSpeed', 0.5, 5, 0.1).name('Alzata: mani/s >');
      g.add(p, 'sweepSpeed', 0.5, 6, 0.1).name('Spazzata: mani/s >');
      const edge = hands.bindings.edgePan;
      g.add(edge, 'zone', 0, 0.4, 0.01).name('Bordo rotazione');
      g.add(edge, 'speed', 0, 4, 0.1).name('Velocità rotazione');
      const ca = hands.bindings.castAim;
      g.add(ca, 'sensitivity', 0.1, 1, 0.05).name('Mira in carica: sensibilità');
      g.add(ca, 'anchorLagMs', 0, 300, 10).name('Mira in carica: ancora (ms)');
      g.add(ca, 'smoothMs', 0, 300, 10).name('Mira in carica: smorzamento (ms)');
      g.add(
        {
          replay: () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'application/json';
            input.onchange = async () => {
              const f = input.files?.[0];
              if (!f) return;
              try {
                this.hooks.loadReplay(JSON.parse(await f.text()) as RecordedSession);
              } catch (err) {
                log.error('debug', 'replay non valido', err);
              }
            };
            input.click();
          },
        },
        'replay',
      ).name('Carica replay mani…');
    }
    gui.add({ copy: () => void navigator.clipboard?.writeText(log.dump()) }, 'copy').name('Copia log diagnostici');
  }
}
