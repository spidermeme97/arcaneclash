// Scelta della classe nella schermata dei luoghi della sandbox: una fila compatta di pulsanti
// (icona + nome) e la descrizione della classe scelta sotto. La scelta si salva nelle impostazioni.
import type { PlayerClassDefinition } from '../../sdk';
import { h } from './dom';
import { iconEl } from './icons';
import { loc, t } from './i18n';

/** Una classe come la mostra l'interfaccia (testi già tradotti). */
export interface ClassChoice {
  id: string;
  name: string;
  description: string;
  icon: string;
}

/** Classi del registro in ordine, con i testi nella lingua corrente. */
export function classChoices(list: readonly PlayerClassDefinition[]): ClassChoice[] {
  return [...list]
    .sort((a, b) => a.order - b.order)
    .map((c) => ({ id: c.id, name: loc(c.name), description: loc(c.description), icon: c.icon }));
}

/** Il blocco "Classe" (vuoto se non ci sono classi). */
export function classPicker(choices: ClassChoice[], selected: string, onPick: (id: string) => void, titleKey: 'class.pick' | 'vow.pick' = 'class.pick'): HTMLElement {
  const box = h('div', { class: 'pick class-pick' });
  if (choices.length === 0) return box;
  const current = choices.find((c) => c.id === selected) ?? choices[0]!;
  box.append(
    h('div', { class: 'pick-title' }, t(titleKey)),
    h(
      'div',
      { class: 'pick-row' },
      ...choices.map((c) =>
        h('button', { class: `toggle chip ${c.id === current.id ? 'on' : ''}`, title: c.description, onclick: () => onPick(c.id) }, iconEl(c.icon, '', 'chip-icon'), h('span', { class: 'chip-label' }, c.name)),
      ),
    ),
    h('div', { class: 'pick-desc' }, current.description),
  );
  if (titleKey === 'vow.pick') box.append(h('div', { class: 'pick-note' }, t('vow.note')));
  return box;
}
