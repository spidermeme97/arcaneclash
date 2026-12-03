// Schermata Comandi: una scheda per modo di gioco (mouse e tastiera, touch, mani), comandi divisi in gruppi.
// Ogni riga: icona dell'azione, nome e una riga di spiegazione, tasti a destra (tasti disegnati come tasti).
import { h } from './dom';
import { iconEl, iconSvg } from './icons';
import { t, type I18nKey } from './i18n';

export type ControlsTab = 'kbm' | 'touch' | 'hands';

/** Tasti: testo letterale ('W', 'Shift'...) oppure segnaposto del mouse / tasti con nome tradotto. */
type KeyToken = string;

interface ControlRow {
  icon: string;
  title: I18nKey;
  desc?: I18nKey;
  keys?: KeyToken[];
  /** chiavi alternative (es. W A S D oppure frecce): separatore "o" */
  alt?: KeyToken[];
}

interface ControlGroup {
  title: I18nKey;
  rows: ControlRow[];
}

const MECH = (keys: boolean): ControlRow[] => [
  { icon: 'domain', title: 'ctl.k.domain', desc: keys ? 'ctl.k.domain.d' : 'ctl.t.mech.d', keys: keys ? ['X'] : undefined },
  { icon: 'minimal-circle', title: 'ctl.k.circle', desc: 'ctl.k.circle.d', keys: keys ? ['Z'] : undefined },
  { icon: 'melee', title: 'ctl.k.melee', desc: 'ctl.k.melee.d', keys: keys ? ['T'] : undefined, alt: keys ? ['MMB'] : undefined },
  { icon: 'void-blade', title: 'ctl.k.weapon', keys: keys ? ['B'] : undefined },
  { icon: 'chant', title: 'ctl.k.chant', desc: 'ctl.k.chant.d', keys: keys ? ['H'] : undefined },
  { icon: 'breath', title: 'ctl.k.breath', desc: 'ctl.k.breath.d', keys: keys ? ['N'] : undefined },
];

const COMBOS: ControlRow[] = [
  { icon: 'combo-steam', title: 'ctl.k.combo.a', desc: 'ctl.k.combo.a.d' },
  { icon: 'combo-shatter', title: 'ctl.k.combo.b', desc: 'ctl.k.combo.b.d' },
  { icon: 'combo-firestorm', title: 'ctl.k.combo.c', desc: 'ctl.k.combo.c.d' },
];

export const CONTROLS: Record<ControlsTab, ControlGroup[]> = {
  kbm: [
    {
      title: 'ctl.g.move',
      rows: [
        { icon: 'move', title: 'ctl.k.move', keys: ['W', 'A', 'S', 'D'] },
        { icon: 'look', title: 'ctl.k.look', keys: ['MOUSE'] },
        { icon: 'jump', title: 'ctl.k.jump', keys: ['SPACE'] },
        { icon: 'run', title: 'ctl.k.run', keys: ['Shift'] },
        { icon: 'dash', title: 'ctl.k.dash', desc: 'ctl.k.dash.d', keys: ['C'] },
        { icon: 'turn', title: 'ctl.k.turn', keys: ['Q', 'E'] },
      ],
    },
    {
      title: 'ctl.g.magic',
      rows: [
        { icon: 'fireball', title: 'ctl.k.cast', desc: 'ctl.k.cast.d', keys: ['LMB'] },
        { icon: 'ward', title: 'ctl.k.shield', desc: 'ctl.k.shield.d', keys: ['RMB'] },
        { icon: 'star', title: 'ctl.k.slots', keys: ['1–9'], alt: ['WHEEL'] },
        { icon: 'singularity', title: 'ctl.k.wheel', keys: ['Tab'], alt: ['F'] },
      ],
    },
    { title: 'ctl.g.mech', rows: MECH(true) },
    { title: 'ctl.g.combo', rows: COMBOS },
    {
      title: 'ctl.g.other',
      rows: [
        { icon: 'pin', title: 'ctl.k.teleport', keys: ['G'] },
        { icon: 'camera', title: 'ctl.k.view', keys: ['V'] },
        { icon: 'restart', title: 'ctl.k.reset', keys: ['R'] },
        { icon: 'pause', title: 'ctl.k.pause', keys: ['Esc'], alt: ['P'] },
        { icon: 'mute', title: 'ctl.k.mute', keys: ['M'] },
      ],
    },
  ],
  touch: [
    {
      title: 'ctl.g.move',
      rows: [
        { icon: 'joystick', title: 'ctl.t.stick', desc: 'ctl.t.stick.d' },
        { icon: 'swipe', title: 'ctl.t.look', desc: 'ctl.t.look.d' },
        { icon: 'jump', title: 'ctl.t.jump', desc: 'ctl.t.jump.d' },
        { icon: 'dash', title: 'ctl.t.dash', desc: 'ctl.t.dash.d' },
      ],
    },
    {
      title: 'ctl.g.magic',
      rows: [
        { icon: 'fireball', title: 'ctl.t.cast', desc: 'ctl.t.cast.d' },
        { icon: 'ward', title: 'ctl.t.shield', desc: 'ctl.t.shield.d' },
        { icon: 'tap', title: 'ctl.t.slots', desc: 'ctl.t.slots.d' },
        { icon: 'arc', title: 'ctl.t.bow', desc: 'ctl.t.bow.d' },
        { icon: 'shockwave', title: 'ctl.t.clap', desc: 'ctl.t.clap.d' },
      ],
    },
    { title: 'ctl.g.mech', rows: MECH(false) },
    { title: 'ctl.g.combo', rows: COMBOS },
  ],
  hands: [
    {
      title: 'ctl.g.magic',
      rows: [
        { icon: 'hand', title: 'ctl.h.engage', desc: 'ctl.h.engage.d' },
        { icon: 'look', title: 'ctl.h.aim', desc: 'ctl.h.aim.d' },
        { icon: 'pinch', title: 'ctl.h.cast', desc: 'ctl.h.cast.d' },
        { icon: 'star', title: 'ctl.h.wheel', desc: 'ctl.h.wheel.d' },
        { icon: 'ward', title: 'ctl.h.shield', desc: 'ctl.h.shield.d' },
        { icon: 'reflect', title: 'ctl.h.parry', desc: 'ctl.h.parry.d' },
        { icon: 'chant', title: 'ctl.h.signs', desc: 'ctl.h.signs.d' },
      ],
    },
    {
      title: 'ctl.g.quick',
      rows: [
        { icon: 'wind', title: 'ctl.h.thrust', desc: 'ctl.h.thrust.d' },
        { icon: 'frost', title: 'ctl.h.sweep', desc: 'ctl.h.sweep.d' },
        { icon: 'singularity', title: 'ctl.h.pull', desc: 'ctl.h.pull.d' },
        { icon: 'growth', title: 'ctl.h.rise', desc: 'ctl.h.rise.d' },
      ],
    },
    {
      title: 'ctl.g.move',
      rows: [
        { icon: 'run', title: 'ctl.h.run', desc: 'ctl.h.run.d' },
        { icon: 'dash', title: 'ctl.h.dash', desc: 'ctl.h.dash.d' },
      ],
    },
    {
      title: 'ctl.g.two',
      rows: [
        { icon: 'arc', title: 'ctl.h.bow', desc: 'ctl.h.bow.d' },
        { icon: 'shockwave', title: 'ctl.h.clap', desc: 'ctl.h.clap.d' },
      ],
    },
    {
      title: 'ctl.g.runes',
      rows: [
        { icon: 'rune', title: 'ctl.h.rune', desc: 'ctl.h.rune.d' },
        { icon: 'fireball', title: 'ctl.h.r.tri', desc: 'ctl.el.fire' },
        { icon: 'lightning', title: 'ctl.h.r.zig', desc: 'ctl.el.lightning' },
        { icon: 'singularity', title: 'ctl.h.r.circle', desc: 'ctl.el.singularity' },
        { icon: 'tornado', title: 'ctl.h.r.spiral', desc: 'ctl.el.tornado' },
      ],
    },
    { title: 'ctl.g.combo', rows: COMBOS },
  ],
};

/** Un tasto disegnato come tasto; i tasti del mouse hanno l'icona del mouse. */
function keycap(k: KeyToken): HTMLElement {
  const mouse: Partial<Record<string, I18nKey>> = { LMB: 'ctl.key.lmb', RMB: 'ctl.key.rmb', MMB: 'ctl.key.mmb', WHEEL: 'ctl.key.wheel', MOUSE: 'ctl.key.mouse' };
  const m = mouse[k];
  if (m) {
    const cap = h('kbd', { class: `keycap keycap-mouse mouse-${k.toLowerCase()}` });
    cap.innerHTML = iconSvg('mouse') ?? '';
    cap.append(h('span', {}, t(m)));
    return cap;
  }
  if (k === 'SPACE') return h('kbd', { class: 'keycap keycap-wide' }, t('ctl.key.space'));
  return h('kbd', { class: `keycap ${k.length > 2 ? 'keycap-wide' : ''}` }, k);
}

function row(r: ControlRow): HTMLElement {
  const keys = h('div', { class: 'ctl-keys' });
  for (const k of r.keys ?? []) keys.append(keycap(k));
  if (r.alt?.length) {
    keys.append(h('span', { class: 'ctl-or' }, '/'));
    for (const k of r.alt) keys.append(keycap(k));
  }
  return h(
    'div',
    { class: 'ctl-row' },
    iconEl(r.icon, '', 'ctl-icon'),
    h('div', { class: 'ctl-text' }, h('div', { class: 'ctl-title' }, t(r.title)), ...(r.desc ? [h('div', { class: 'ctl-desc' }, t(r.desc))] : [])),
    keys,
  );
}

/** Contenuto di una scheda: i gruppi uno sotto l'altro, righe in due colonne su schermi larghi. */
export function controlsBody(tab: ControlsTab): HTMLElement {
  const body = h('div', { class: `ctl-body ctl-${tab}` });
  for (const g of CONTROLS[tab]) {
    body.append(h('div', { class: 'section-title' }, t(g.title)), h('div', { class: 'ctl-grid' }, ...g.rows.map(row)));
  }
  if (tab === 'hands') body.append(h('p', { class: 'ctl-note' }, t('ctl.hands.note')), h('p', { class: 'ctl-note' }, t('ctl.hands.body')));
  return body;
}
