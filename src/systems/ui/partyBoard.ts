// Tutti contro tutti: classifica dei maghi nella stanza (vita, round vinti, chi è fuori)
// e un indicatore sopra ogni nemico (freccia sul bordo quando non è inquadrato).
// Elementi riusati e scritture DOM solo quando qualcosa cambia.
import { h } from './dom';
import type { MarkerPlace } from './offscreen';

export interface BoardRow {
  seat: number;
  name: string;
  /** null = guarda (arrivato a round iniziato) */
  hp: number | null;
  alive: boolean;
  wins: number;
  me: boolean;
}

interface RowEls {
  el: HTMLDivElement;
  name: HTMLSpanElement;
  wins: HTMLSpanElement;
  fill: HTMLDivElement;
  key: string;
}

export class PartyBoard {
  readonly el = h('div', { class: 'party-board' });
  private head = h('div', { class: 'party-head' });
  private list = h('div', { class: 'party-list' });
  private rows = new Map<number, RowEls>();
  private headKey = '';
  private orderKey = '';

  constructor(parent: HTMLElement) {
    this.el.append(this.head, this.list);
    parent.appendChild(this.el);
  }

  setHeader(text: string): void {
    if (text === this.headKey) return;
    this.headKey = text;
    this.head.textContent = text;
  }

  private seen = new Set<number>();

  update(rows: readonly BoardRow[]): void {
    let order = '';
    this.seen.clear();
    for (const r of rows) {
      order += `${r.seat},`;
      this.seen.add(r.seat);
      let e = this.rows.get(r.seat);
      if (!e) {
        const name = h('span', { class: 'party-name' });
        const wins = h('span', { class: 'party-wins' });
        const fill = h('div', { class: 'party-fill' });
        const el = h('div', { class: 'party-row' }, h('div', { class: 'party-top' }, name, wins), h('div', { class: 'party-track' }, fill));
        e = { el, name, wins, fill, key: '' };
        this.rows.set(r.seat, e);
      }
      const hp = r.hp === null ? -1 : Math.round(r.hp);
      const key = `${r.name}|${hp}|${r.alive ? 1 : 0}|${r.wins}|${r.me ? 1 : 0}`;
      if (key === e.key) continue;
      e.key = key;
      e.name.textContent = r.name;
      e.wins.textContent = r.wins > 0 ? '★'.repeat(Math.min(5, r.wins)) : '';
      e.fill.style.width = `${Math.max(0, hp)}%`;
      e.el.classList.toggle('me', r.me);
      e.el.classList.toggle('out', !r.alive && r.hp !== null);
      e.el.classList.toggle('watch', r.hp === null);
    }
    for (const [seat, e] of this.rows) {
      if (this.seen.has(seat)) continue;
      e.el.remove();
      this.rows.delete(seat);
    }
    if (order !== this.orderKey) {
      this.orderKey = order;
      for (const r of rows) this.list.appendChild(this.rows.get(r.seat)!.el);
    }
  }

  dispose(): void {
    this.el.remove();
    this.rows.clear();
  }
}

/** Un segno per ogni nemico: stessa grafica dell'indicatore del duello, col nome sotto. */
export class EnemyMarkers {
  private marks = new Map<number, { el: HTMLDivElement; label: HTMLDivElement; key: string; name: string }>();

  constructor(private parent: HTMLElement) {}

  set(seat: number, m: MarkerPlace | null, name = ''): void {
    let e = this.marks.get(seat);
    if (!m) {
      if (e && e.key !== '') {
        e.key = '';
        e.el.classList.add('hidden');
      }
      return;
    }
    if (!e) {
      const label = h('div', { class: 'party-mark-name' });
      const el = h('div', { class: 'enemy-mark party-mark hidden' }, h('div', { class: 'enemy-arrow' }), label);
      this.parent.appendChild(el);
      e = { el, label, key: '', name: '' };
      this.marks.set(seat, e);
    }
    if (e.name !== name) {
      e.name = name;
      e.label.textContent = name;
    }
    const x = Math.round(m.x);
    const y = Math.round(m.y);
    const a = m.onScreen ? 90 : Math.round((m.angle * 180) / Math.PI);
    const key = `${x}|${y}|${a}|${m.onScreen ? 1 : 0}`;
    if (key === e.key) return;
    e.key = key;
    e.el.classList.remove('hidden');
    e.el.classList.toggle('off', !m.onScreen);
    // la freccia ruota, il nome no
    e.el.style.transform = `translate(${x}px, ${y}px)`;
    (e.el.firstChild as HTMLElement).style.transform = `rotate(${a}deg)`;
  }

  remove(seat: number): void {
    this.marks.get(seat)?.el.remove();
    this.marks.delete(seat);
  }

  dispose(): void {
    for (const e of this.marks.values()) e.el.remove();
    this.marks.clear();
  }
}
