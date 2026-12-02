// Registro contenuti generico (incantesimi, temi, mondi, gesti...). Valida ogni definizione con uno
// schema: un contenuto rotto produce un errore leggibile e viene escluso, il gioco parte comunque.
import type { ZodType } from 'zod';
import { log } from './log';

export interface Identified {
  id: string;
}

export interface RegistryIssue {
  id: string;
  message: string;
}

export class ContentRegistry<T extends Identified> {
  private items = new Map<string, T>();
  private listeners = new Set<(id: string, item: T | undefined) => void>();
  readonly issues: RegistryIssue[] = [];

  constructor(
    readonly kind: string,
    private schema?: ZodType<T>,
    public extraCheck?: (item: T) => string | null,
  ) {}

  /** Registra (o sostituisce, per l'hot reload). Ritorna false se il contenuto non è valido. */
  register(raw: unknown): boolean {
    let item: T;
    if (this.schema) {
      const parsed = this.schema.safeParse(raw);
      if (!parsed.success) {
        const id = (raw as { id?: string })?.id ?? '(senza id)';
        const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
        this.issues.push({ id, message });
        log.error('content', `${this.kind} "${id}" non valido: ${message}`);
        return false;
      }
      item = parsed.data;
    } else {
      item = raw as T;
    }
    const extra = this.extraCheck?.(item);
    if (extra) {
      this.issues.push({ id: item.id, message: extra });
      log.error('content', `${this.kind} "${item.id}" non valido: ${extra}`);
      return false;
    }
    this.items.set(item.id, item);
    for (const l of this.listeners) l(item.id, item);
    return true;
  }

  unregister(id: string): void {
    this.items.delete(id);
    for (const l of this.listeners) l(id, undefined);
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  require(id: string): T {
    const v = this.items.get(id);
    if (!v) throw new Error(`${this.kind} "${id}" non trovato`);
    return v;
  }

  list(): T[] {
    return [...this.items.values()];
  }

  onChange(fn: (id: string, item: T | undefined) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
