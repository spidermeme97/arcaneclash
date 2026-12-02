// Contratti delle primitive di effetto: i mattoni con cui gli incantesimi (dati) sono composti.
import type * as THREE from 'three';
import type { ZodType } from 'zod';
import type { EffectSpec } from '../../sdk';
import type { GameContext } from '../../game/context';
import type { Rng } from '../../kernel/rng';

export interface CastInfo {
  castId: string;
  spellId: string;
  casterId: string;
  /** true se il lancio è di questo client (influisce su chi decide il danno) */
  isLocal: boolean;
  color: string;
  /** 0..1 */
  charge: number;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  /** punto mirato nel mondo (aggiornato ogni frame per gli incantesimi canalizzati locali) */
  point: THREE.Vector3 | null;
  /** false quando il giocatore rilascia un incantesimo canalizzato */
  held: boolean;
  /** durata massima della canalizzazione */
  maxDuration: number;
}

export interface EffectContext {
  game: GameContext;
  cast: CastInfo;
  /** dove avviene l'effetto (impatto, punto mirato o origine) */
  at: THREE.Vector3;
  normal: THREE.Vector3;
  rng: Rng;
  /** genera effetti figli (es. onImpact) in un altro punto */
  spawn(specs: EffectSpec[], at: THREE.Vector3, normal?: THREE.Vector3): void;
  /** centro del corpo di chi ha lanciato */
  casterCenter(out: THREE.Vector3): THREE.Vector3;
}

export interface ActiveEffect {
  /** ritorna false quando l'effetto è finito */
  update(dt: number): boolean;
  dispose?(): void;
}

export interface EffectPrimitive<P = Record<string, unknown>> {
  type: string;
  schema: ZodType<P>;
  /** chiavi che contengono liste di effetti figli (validate ricorsivamente) */
  childKeys?: string[];
  spawn(params: P, ctx: EffectContext): ActiveEffect | void;
}

export function definePrimitive<P>(p: EffectPrimitive<P>): EffectPrimitive<P> {
  return p;
}
