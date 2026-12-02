// Barre del HUD (vita del giocatore, Vigore, Risonanza del dominio...): un contenitore comune in basso,
// sopra la barra degli incantesimi. Ogni modulo chiede la sua barra con un id e la aggiorna a ogni frame:
// il DOM si tocca solo quando il valore cambia davvero (niente lavoro inutile per frame).
import { h } from './dom';
import { iconEl } from './icons';

export interface MeterOptions {
  /** testo corto accanto alla barra (già tradotto) */
  label: string;
  /** colore del riempimento (CSS) */
  color: string;
  /** ordine nel contenitore (più basso = più in alto) */
  order?: number;
  /** icona (id di icons.ts) al posto dell'etichetta sugli schermi piccoli */
  icon?: string;
}

export interface MeterState {
  /** riempimento 0..1 */
  value: number;
  /** testo a destra (es. "72/100"); null = nessuno */
  text?: string | null;
  /** la barra pulsa (pronta, piena, in pericolo) */
  pulse?: boolean;
  /** la barra è spenta (esaurita, in ricarica) */
  dim?: boolean;
}

export class HudMeter {
  readonly el: HTMLDivElement;
  private fill: HTMLDivElement;
  private label: HTMLSpanElement;
  private textEl: HTMLSpanElement;
  private last = { value: -1, text: '', pulse: false, dim: false, visible: true };

  constructor(opts: MeterOptions) {
    this.fill = h('div', { class: 'meter-fill' });
    this.fill.style.background = opts.color;
    this.label = h('span', { class: 'meter-label' }, opts.label);
    this.textEl = h('span', { class: 'meter-text' });
    const icon = opts.icon ? iconEl(opts.icon, '', 'meter-icon') : null;
    if (icon) icon.style.color = opts.color;
    this.el = h('div', { class: `meter${icon ? ' has-icon' : ''}`, title: opts.label }, icon, this.label, h('div', { class: 'meter-track' }, this.fill), this.textEl);
    this.el.style.order = String(opts.order ?? 0);
  }

  set(s: MeterState): void {
    const v = Math.round(Math.max(0, Math.min(1, s.value)) * 1000) / 1000;
    if (v !== this.last.value) {
      this.fill.style.width = `${v * 100}%`;
      this.last.value = v;
    }
    const text = s.text ?? '';
    if (text !== this.last.text) {
      this.textEl.textContent = text;
      this.last.text = text;
    }
    const pulse = !!s.pulse;
    if (pulse !== this.last.pulse) {
      this.el.classList.toggle('pulse', pulse);
      this.last.pulse = pulse;
    }
    const dim = !!s.dim;
    if (dim !== this.last.dim) {
      this.el.classList.toggle('dim', dim);
      this.last.dim = dim;
    }
  }

  setLabel(text: string): void {
    this.label.textContent = text;
  }

  show(v: boolean): void {
    if (v === this.last.visible) return;
    this.el.classList.toggle('hidden', !v);
    this.last.visible = v;
  }
}

/** Il contenitore delle barre. Lo crea il HUD; i moduli usano hud.meters.get(id, opzioni). */
export class HudMeters {
  readonly el = h('div', { class: 'hud-meters' });
  private meters = new Map<string, HudMeter>();

  /** La barra con questo id (creata la prima volta con queste opzioni). */
  get(id: string, opts: MeterOptions): HudMeter {
    let m = this.meters.get(id);
    if (!m) {
      m = new HudMeter(opts);
      this.meters.set(id, m);
      this.el.append(m.el);
    }
    return m;
  }

  remove(id: string): void {
    const m = this.meters.get(id);
    if (!m) return;
    m.el.remove();
    this.meters.delete(id);
  }
}
