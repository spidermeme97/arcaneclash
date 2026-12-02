// Bus di eventi tipizzato. Il kernel non conosce gli eventi del gioco: li riceve come parametro di tipo.
import { log } from './log';

export type Handler<T> = (payload: T) => void;
export type Unsubscribe = () => void;

export class EventBus<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => set?.delete(handler as Handler<never>);
  }

  once<K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe {
    const off = this.on(type, (p) => {
      off();
      handler(p);
    });
    return off;
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    // Copia: un handler può disiscriversi durante l'emissione.
    for (const h of [...set]) {
      try {
        (h as Handler<E[K]>)(payload);
      } catch (err) {
        // Un handler rotto non deve fermare gli altri né il frame.
        log.error('events', `handler di "${String(type)}" ha lanciato`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}
