// Registro delle primitive di effetto + validazione ricorsiva degli incantesimi.
import type { EffectSpec } from '../../sdk';
import type { EffectPrimitive } from './types';

export class EffectRegistry {
  private prims = new Map<string, EffectPrimitive<unknown>>();
  private parsed = new WeakMap<object, unknown>();

  register(p: EffectPrimitive<never>): void {
    this.prims.set(p.type, p as unknown as EffectPrimitive<unknown>);
  }

  get(type: string): EffectPrimitive<unknown> | undefined {
    return this.prims.get(type);
  }

  types(): string[] {
    return [...this.prims.keys()];
  }

  /** Ritorna un messaggio d'errore leggibile oppure null se tutto è valido. */
  validate(specs: EffectSpec[], path = 'effects'): string | null {
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i]!;
      const p = this.prims.get(s.type);
      if (!p) return `${path}[${i}]: primitiva "${s.type}" sconosciuta (disponibili: ${this.types().join(', ')})`;
      const r = p.schema.safeParse(s);
      if (!r.success) return `${path}[${i}] (${s.type}): ${r.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`;
      for (const k of p.childKeys ?? []) {
        const child = (s as Record<string, unknown>)[k];
        if (Array.isArray(child)) {
          const e = this.validate(child as EffectSpec[], `${path}[${i}].${k}`);
          if (e) return e;
        }
      }
    }
    return null;
  }

  /** Parametri con i default applicati (memorizzati per oggetto). */
  params(spec: EffectSpec): unknown {
    let v = this.parsed.get(spec);
    if (v === undefined) {
      v = this.prims.get(spec.type)!.schema.parse(spec);
      this.parsed.set(spec, v);
    }
    return v;
  }
}
