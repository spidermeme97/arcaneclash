// Ruota radiale degli incantesimi (usata da mouse e mani). Un selettore tra quelli possibili:
// la strategia attiva si sceglie in content/bindings, la UI resta questa.
import type { SpellDefinition } from '../../sdk';
import { h, clear } from './dom';
import { loc } from './i18n';
import { iconSvg } from './icons';

const NS = 'http://www.w3.org/2000/svg';

export class RadialWheel {
  readonly el: HTMLDivElement;
  private svg: SVGSVGElement;
  private label: HTMLDivElement;
  private spells: SpellDefinition[] = [];
  private index = -1;
  private initial: string | null = null;
  isOpen = false;

  constructor() {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('viewBox', '-120 -120 240 240');
    this.label = h('div', { class: 'wheel-label' });
    this.el = h('div', { class: 'wheel hidden' }, this.svg as unknown as Node, this.label);
  }

  open(spells: SpellDefinition[], currentId: string | null): void {
    this.spells = spells;
    this.initial = currentId;
    this.index = Math.max(0, spells.findIndex((s) => s.id === currentId));
    this.isOpen = true;
    this.render();
    this.el.classList.remove('hidden');
  }

  /** dir: vettore −1..1 (x destra, y su). Sotto 0.3 resta sull'attuale. */
  point(dir: { x: number; y: number }): void {
    if (!this.isOpen || this.spells.length === 0) return;
    const len = Math.hypot(dir.x, dir.y);
    if (len < 0.3) return;
    const n = this.spells.length;
    // 0 rad = in alto, senso orario
    let a = Math.atan2(dir.x, dir.y);
    if (a < 0) a += Math.PI * 2;
    const i = Math.round(a / ((Math.PI * 2) / n)) % n;
    if (i !== this.index) {
      this.index = i;
      this.render();
    }
  }

  close(): string | null {
    this.isOpen = false;
    this.el.classList.add('hidden');
    return this.spells[this.index]?.id ?? this.initial;
  }

  private render(): void {
    clear(this.svg as unknown as HTMLElement);
    const n = this.spells.length;
    const step = (Math.PI * 2) / n;
    this.spells.forEach((s, i) => {
      const a0 = i * step - step / 2;
      const a1 = a0 + step;
      const r0 = 42;
      const r1 = 112;
      const p = (r: number, a: number) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', `M ${p(r0, a0)} L ${p(r1, a0)} A ${r1} ${r1} 0 0 1 ${p(r1, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 0 0 ${p(r0, a0)} Z`);
      path.setAttribute('class', i === this.index ? 'sector active' : 'sector');
      if (i === this.index) path.setAttribute('style', `fill: ${s.color}55; stroke: ${s.color}`);
      this.svg.appendChild(path);
      const mid = i * step;
      const cx = Math.sin(mid) * 77;
      const cy = -Math.cos(mid) * 77;
      const svg = iconSvg(s.id);
      if (svg) {
        // icona vettoriale 24×24 centrata nel settore
        const g = document.createElementNS(NS, 'g');
        g.setAttribute('class', 'sector-glyph');
        g.setAttribute('transform', `translate(${(cx - 14).toFixed(1)} ${(cy - 14).toFixed(1)}) scale(1.1667)`);
        g.setAttribute('style', `color: ${i === this.index ? '#fff' : s.color}`);
        g.innerHTML = svg;
        this.svg.appendChild(g);
      } else {
        // nessuna icona disegnata: un cerchio neutro (mai il simbolo testuale del contenuto)
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', cx.toFixed(1));
        dot.setAttribute('cy', cy.toFixed(1));
        dot.setAttribute('r', '9');
        dot.setAttribute('class', 'sector-icon');
        dot.setAttribute('style', `fill: none; stroke: ${s.color}; stroke-width: 2`);
        this.svg.appendChild(dot);
      }
    });
    const cur = this.spells[this.index];
    this.label.textContent = cur ? loc(cur.name) : '';
  }
}
