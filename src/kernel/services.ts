// Registro servizi con chiavi tipizzate: dependency injection leggera, nessuna stringa magica.
export interface ServiceKey<T> {
  readonly name: string;
  readonly __type?: T;
}

export function serviceKey<T>(name: string): ServiceKey<T> {
  return { name };
}

export class ServiceRegistry {
  private map = new Map<string, unknown>();

  register<T>(key: ServiceKey<T>, impl: T): T {
    if (this.map.has(key.name)) throw new Error(`Servizio "${key.name}" già registrato`);
    this.map.set(key.name, impl);
    return impl;
  }

  replace<T>(key: ServiceKey<T>, impl: T): T {
    this.map.set(key.name, impl);
    return impl;
  }

  get<T>(key: ServiceKey<T>): T {
    if (!this.map.has(key.name)) {
      throw new Error(`Servizio "${key.name}" non registrato. Controlla l'ordine dei plugin (dependsOn).`);
    }
    return this.map.get(key.name) as T;
  }

  tryGet<T>(key: ServiceKey<T>): T | undefined {
    return this.map.get(key.name) as T | undefined;
  }

  has(key: ServiceKey<unknown>): boolean {
    return this.map.has(key.name);
  }
}
