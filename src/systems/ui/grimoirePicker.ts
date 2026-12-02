// Scelta del grimorio prima della partita: 4 principali + 2 secondarie entro un budget di punti.
// Il componente si ridisegna da solo a ogni tocco e chiama onChange per salvare. Le regole sono in src/combat/grimoire.ts.
import type { SpellDefinition } from '../../sdk';
import { grimoireCost, swapGrimoireGroup, toggleGrimoire, type Grimoire, type GrimoireLimits, type GrimoireSpell } from '../../combat';
import { h, clear } from './dom';
import { iconEl } from './icons';
import { loc, t } from './i18n';

export interface GrimoireChoice extends GrimoireSpell {
  name: string;
  description: string;
  icon: string;
  color: string;
  modes: readonly string[];
}

export interface GrimoirePresetChoice {
  id: string;
  name: SpellDefinition['name'];
  icon: string;
  grimoire: Grimoire;
}

/** Magie sceglibili (niente solo-gesto né combo), dall'ordine della barra. */
export function grimoireChoices(spells: readonly SpellDefinition[]): GrimoireChoice[] {
  return spells
    .filter((s) => !s.gestureOnly && !s.combo)
    .sort((a, b) => a.slot - b.slot)
    .map((s) => ({ id: s.id, cost: s.cost, name: loc(s.name), description: s.description ? loc(s.description) : '', icon: s.icon, color: s.color, modes: s.modes }));
}

export interface GrimoirePickerOptions {
  pool: GrimoireChoice[];
  presets: GrimoirePresetChoice[];
  value: Grimoire;
  limits: GrimoireLimits;
  /** modalità per cui si sceglie: le magie che lì non valgono sono segnate */
  mode: 'sandbox' | 'duel';
  onChange(g: Grimoire): void;
}

export function grimoirePicker(o: GrimoirePickerOptions): HTMLElement {
  let g = o.value;
  let note = '';
  let focus: string | null = null;
  // la lista delle magie è chiusa: il menu resta corto (si apre con "Cambia magie")
  let open = false;
  const box = h('div', { class: 'pick grimoire-pick' });
  const byId = (id: string) => o.pool.find((s) => s.id === id);

  const set = (next: Grimoire) => {
    g = next;
    o.onChange(g);
  };

  const slotEl = (id: string | undefined, group: 'main' | 'side') => {
    const s = id ? byId(id) : undefined;
    if (!s) return h('div', { class: `gr-slot empty ${group}` });
    const el = h(
      'button',
      { class: `gr-slot ${group}`, type: 'button', title: t('grimoire.move'), onclick: () => { set(swapGrimoireGroup(g, s.id, o.limits)); focus = s.id; note = ''; render(); } },
      iconEl(s.id, s.icon, 'gr-icon'),
    );
    el.style.setProperty('--c', s.color);
    return el;
  };

  const dots = (n: number) => h('span', { class: 'gr-cost', 'aria-label': t('grimoire.cost', { n }) }, ...[1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' })));

  const render = () => {
    clear(box);
    const spent = grimoireCost(g, o.pool);
    const left = o.limits.budget - spent;
    box.append(
      h('div', { class: 'gr-head' },
        h('div', { class: 'pick-title' }, t('grimoire.title')),
        h('div', { class: `gr-points ${left === 0 ? 'full' : ''}` }, t('grimoire.points', { n: spent, max: o.limits.budget })),
      ),
      h('div', { class: 'gr-slots' },
        h('div', { class: 'gr-group' }, h('span', { class: 'gr-label' }, t('grimoire.main')), ...Array.from({ length: o.limits.main }, (_, i) => slotEl(g.main[i], 'main'))),
        h('div', { class: 'gr-group' }, h('span', { class: 'gr-label' }, t('grimoire.side')), ...Array.from({ length: o.limits.side }, (_, i) => slotEl(g.side[i], 'side'))),
      ),
    );
    if (o.presets.length) {
      box.append(
        h('div', { class: 'pick-row gr-presets' },
          h('span', { class: 'gr-label' }, t('grimoire.presets')),
          ...o.presets.map((p) =>
            h('button', { class: 'toggle chip', type: 'button', onclick: () => { set(p.grimoire); note = ''; focus = null; render(); } }, iconEl(p.icon, '', 'chip-icon'), h('span', { class: 'chip-label' }, loc(p.name))),
          ),
        ),
      );
    }
    box.append(
      h('button', { class: `btn ghost gr-toggle ${open ? 'on' : ''}`, type: 'button', onclick: () => { open = !open; render(); } }, t(open ? 'grimoire.close' : 'grimoire.open')),
    );
    if (!open) return;
    const list = h('div', { class: 'gr-list' });
    for (const s of o.pool) {
      const inG = g.main.includes(s.id) || g.side.includes(s.id);
      const offMode = !s.modes.includes(o.mode);
      const tooMuch = !inG && s.cost > left;
      const el = h(
        'button',
        {
          class: `gr-spell ${inG ? 'on' : ''} ${tooMuch ? 'dim' : ''} ${offMode ? 'off-mode' : ''} ${focus === s.id ? 'focus' : ''}`,
          type: 'button',
          onclick: () => {
            focus = s.id;
            const r = toggleGrimoire(g, s.id, o.pool, o.limits);
            if (r.ok) {
              set(r.grimoire);
              note = '';
            } else note = r.reason === 'budget' ? t('grimoire.noPoints') : r.reason === 'full' ? t('grimoire.full') : '';
            render();
          },
        },
        iconEl(s.id, s.icon, 'gr-icon'),
        h('span', { class: 'gr-name' }, s.name),
        h('span', { class: 'gr-meta' }, dots(s.cost), offMode ? h('span', { class: 'gr-tag' }, t('grimoire.sandboxOnly')) : null),
      );
      el.style.setProperty('--c', s.color);
      list.append(el);
    }
    box.append(list);
    const f = focus ? byId(focus) : undefined;
    box.append(h('div', { class: `pick-desc gr-desc ${note ? 'warn' : ''}` }, note || (f ? `${f.name}: ${f.description}` : t('grimoire.hint'))));
  };
  render();
  return box;
}
