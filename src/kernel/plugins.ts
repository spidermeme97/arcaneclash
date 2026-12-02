// Gestore plugin: tutto (render, fisica, mani, contenuti, modalità) si registra con la stessa API.
import { log } from './log';

export interface Plugin<C> {
  id: string;
  dependsOn?: string[];
  /** true = se fallisce, il gioco continua senza (es. mani, audio) */
  optional?: boolean;
  setup(ctx: C): void | Promise<void>;
  teardown?(ctx: C): void;
}

export function definePlugin<C>(p: Plugin<C>): Plugin<C> {
  return p;
}

/** Ordinamento topologico: ogni plugin parte dopo le sue dipendenze. */
export function resolveOrder<C>(plugins: Plugin<C>[]): Plugin<C>[] {
  const byId = new Map(plugins.map((p) => [p.id, p]));
  const out: Plugin<C>[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (p: Plugin<C>, chain: string[]) => {
    const s = state.get(p.id);
    if (s === 'done') return;
    if (s === 'visiting') throw new Error(`Dipendenza circolare: ${[...chain, p.id].join(' → ')}`);
    state.set(p.id, 'visiting');
    for (const dep of p.dependsOn ?? []) {
      const d = byId.get(dep);
      if (!d) throw new Error(`Il plugin "${p.id}" dipende da "${dep}" che non esiste`);
      visit(d, [...chain, p.id]);
    }
    state.set(p.id, 'done');
    out.push(p);
  };
  for (const p of plugins) visit(p, []);
  return out;
}

export class PluginManager<C> {
  private active: Plugin<C>[] = [];
  readonly failed = new Map<string, unknown>();

  async setupAll(plugins: Plugin<C>[], ctx: C, onProgress?: (id: string, i: number, n: number) => void): Promise<void> {
    const ordered = resolveOrder(plugins);
    for (let i = 0; i < ordered.length; i++) {
      const p = ordered[i]!;
      if ((p.dependsOn ?? []).some((d) => this.failed.has(d))) {
        this.failed.set(p.id, new Error('dipendenza fallita'));
        log.warn('plugins', `"${p.id}" saltato: una dipendenza è fallita`);
        continue;
      }
      onProgress?.(p.id, i, ordered.length);
      try {
        await p.setup(ctx);
        this.active.push(p);
        log.debug('plugins', `setup ok: ${p.id}`);
      } catch (err) {
        this.failed.set(p.id, err);
        if (!p.optional) throw err;
        log.warn('plugins', `plugin opzionale "${p.id}" fallito, continuo`, err);
      }
    }
  }

  teardownAll(ctx: C): void {
    for (const p of [...this.active].reverse()) {
      try {
        p.teardown?.(ctx);
      } catch (err) {
        log.error('plugins', `teardown di "${p.id}" fallito`, err);
      }
    }
    this.active = [];
  }

  isActive(id: string): boolean {
    return this.active.some((p) => p.id === id);
  }
}
