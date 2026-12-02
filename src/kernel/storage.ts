// Impostazioni persistite con schema versionato e migrazioni. localStorage può fallire (modalità
// privata, quota): in quel caso si lavora in memoria senza rompere nulla.
import type { ZodType } from 'zod';
import { log } from './log';

export interface StoreOptions<T> {
  key: string;
  version: number;
  schema: ZodType<T>;
  defaults: T;
  /** migrazioni[n] porta i dati dalla versione n alla n+1 */
  migrations?: Record<number, (old: Record<string, unknown>) => Record<string, unknown>>;
}

interface Envelope {
  v: number;
  data: Record<string, unknown>;
}

export class PersistentStore<T extends object> {
  private value: T;
  private listeners = new Set<(v: T) => void>();

  constructor(private opts: StoreOptions<T>) {
    this.value = this.load();
  }

  private load(): T {
    try {
      const raw = globalThis.localStorage?.getItem(this.opts.key);
      if (!raw) return structuredClone(this.opts.defaults);
      const env = JSON.parse(raw) as Envelope;
      let data = env.data;
      for (let v = env.v; v < this.opts.version; v++) {
        const m = this.opts.migrations?.[v];
        if (m) data = m(data);
      }
      // I campi mancanti prendono il default: aggiungere un'impostazione non richiede migrazioni.
      const merged = { ...this.opts.defaults, ...data };
      const parsed = this.opts.schema.safeParse(merged);
      if (parsed.success) return parsed.data;
      log.warn('storage', `impostazioni "${this.opts.key}" non valide, uso i default`);
    } catch (err) {
      log.warn('storage', 'lettura impostazioni fallita', err);
    }
    return structuredClone(this.opts.defaults);
  }

  get(): Readonly<T> {
    return this.value;
  }

  set(patch: Partial<T>): void {
    const next = { ...this.value, ...patch };
    const parsed = this.opts.schema.safeParse(next);
    if (!parsed.success) {
      log.warn('storage', 'patch impostazioni rifiutata', parsed.error.issues);
      return;
    }
    this.value = parsed.data;
    try {
      const env: Envelope = { v: this.opts.version, data: this.value as Record<string, unknown> };
      globalThis.localStorage?.setItem(this.opts.key, JSON.stringify(env));
    } catch {
      /* in memoria va bene lo stesso */
    }
    for (const l of this.listeners) l(this.value);
  }

  subscribe(fn: (v: T) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
