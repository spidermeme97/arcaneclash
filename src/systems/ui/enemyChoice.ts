// Scelta dei maghi nemici della sandbox (modulo A): "Nemici: nessuno / facile / intermedio / difficile".
// Compare nella scelta del luogo e nella pausa della sandbox; la scelta va nelle impostazioni
// (sandboxEnemies) e la sandbox la applica subito, anche a partita in corso.
import { h } from './dom';
import { t, type I18nKey } from './i18n';

export const ENEMY_LEVELS = ['none', 'easy', 'medium', 'hard'] as const;
export type EnemyLevel = (typeof ENEMY_LEVELS)[number];

/** Etichetta del livello ('none' o l'id di un profilo). */
export function enemyLevelLabel(level: string): string {
  return (ENEMY_LEVELS as readonly string[]).includes(level) ? t(`enemies.${level}` as I18nKey) : level;
}

/** Riga di pulsanti: si aggiorna da sola al clic, senza ricostruire la schermata. */
export function enemyChoice(current: string, onPick: (level: EnemyLevel) => void): HTMLDivElement {
  const buttons: HTMLButtonElement[] = [];
  const row = h('div', { class: 'pick-row' });
  const box = h('div', { class: 'pick enemy-choice' }, h('div', { class: 'pick-title' }, t('enemies.label')), row);
  for (const level of ENEMY_LEVELS) {
    const b = h(
      'button',
      {
        class: `toggle lvl-${level} ${current === level ? 'on' : ''}`,
        onclick: () => {
          for (const o of buttons) o.classList.toggle('on', o === b);
          onPick(level);
        },
      },
      enemyLevelLabel(level),
    );
    buttons.push(b);
    row.append(b);
  }
  return box;
}
