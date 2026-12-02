// Logica PURA degli avvisi (toast): quanto restano, cosa si vede in una riga, quanti insieme.
// Il disegno sta in hud.ts; qui solo le regole, così si testano senza DOM.

/** Quanti avvisi al massimo sullo schermo: il nuovo spinge via il più vecchio. */
export const MAX_TOASTS = 2;
/** Oltre questa lunghezza l'avviso mostra una riga sola e si apre al tocco. */
export const LINE_MAX = 72;
const MIN_MS = 2000;
const MAX_MS = 4000;
/** Avvisi chiesti esplicitamente lunghi (es. il link del duello da copiare) restano come chiesto. */
const STICKY_MS = 10000;

export interface ToastPlan {
  /** testo mostrato subito (una o due righe) */
  line: string;
  /** testo completo da mostrare al tocco; null se la riga è già tutto */
  full: string | null;
  /** durata in ms */
  ms: number;
}

/** Prima frase/inciso utile del testo, entro LINE_MAX caratteri (taglio alla parola con "…"). */
export function firstClause(text: string, max = LINE_MAX): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const m = /[.;·!?](\s|$)/.exec(t);
  if (m && m.index > 12 && m.index < max) return t.slice(0, m.index + 1).replace(/[;·]$/, '').trim();
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,;:·(-]+$/, '')}…`;
}

export function planToast(text: string, opts: { short?: string; ms?: number } = {}): ToastPlan {
  const full = text.trim();
  const line = opts.short?.trim() || firstClause(full);
  const expandable = line !== full;
  const asked = opts.ms ?? 2500;
  const ms = asked >= STICKY_MS ? asked : Math.min(MAX_MS, Math.max(MIN_MS, asked)) + (expandable ? 1000 : 0);
  return { line, full: expandable ? full : null, ms };
}

/** Coda degli avvisi visibili: niente doppioni (uno uguale riparte e conta), al massimo MAX_TOASTS. */
export class ToastQueue<T> {
  private items: Array<{ key: string; count: number; data: T }> = [];

  /** Aggiunge o rinnova: torna l'elemento (nuovo o esistente), quelli da togliere e quante volte è arrivato. */
  push(key: string, make: () => T): { item: T; count: number; isNew: boolean; evicted: T[] } {
    const i = this.items.findIndex((x) => x.key === key);
    if (i >= 0) {
      const it = this.items[i]!;
      it.count++;
      return { item: it.data, count: it.count, isNew: false, evicted: [] };
    }
    const data = make();
    this.items.push({ key, count: 1, data });
    const evicted: T[] = [];
    while (this.items.length > MAX_TOASTS) evicted.push(this.items.shift()!.data);
    return { item: data, count: 1, isNew: true, evicted };
  }

  remove(data: T): void {
    this.items = this.items.filter((x) => x.data !== data);
  }

  get size(): number {
    return this.items.length;
  }
}
