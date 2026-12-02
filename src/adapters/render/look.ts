// Parametri di resa del tema con i valori predefiniti già applicati: chi disegna non deve
// sapere quali campi sono facoltativi nello schema.
import type { ThemeDefinition } from '../../sdk';

export type MoteKind = 'none' | 'pollen' | 'fireflies' | 'petals';

export interface ResolvedLook {
  moon: boolean;
  haze: number;
  shadowSoftness: number;
  shadowIntensity: number;
  env: number;
  shadowTint: string;
  highlightTint: string;
  paper: number;
  edgeDarken: number;
  posterize: number;
  wobble: number;
  wrap: number;
  mottle: number;
  rim: number;
  translucency: number;
  grassHeight: number;
  grassWind: number;
  foliageSway: number;
  spellLight: number;
  motes: MoteKind;
  moteColor: string;
}

export function resolveLook(t: ThemeDefinition): ResolvedLook {
  const l = t.look ?? {};
  return {
    moon: t.sky.moon ?? false,
    haze: t.sky.haze ?? 0.6,
    shadowSoftness: t.sun.shadowSoftness ?? 2.5,
    shadowIntensity: t.sun.shadowIntensity ?? 0.85,
    env: t.ambient.env ?? 0.6,
    shadowTint: t.post.shadowTint ?? '#808080',
    highlightTint: t.post.highlightTint ?? '#808080',
    paper: t.post.paper ?? 0,
    edgeDarken: t.post.edgeDarken ?? 0,
    posterize: t.post.posterize ?? 0,
    wobble: t.post.wobble ?? 0,
    wrap: l.wrap ?? 0.4,
    mottle: l.mottle ?? 0.35,
    rim: l.rim ?? 0.25,
    translucency: l.translucency ?? 0.5,
    grassHeight: l.grassHeight ?? 1,
    grassWind: l.grassWind ?? 1,
    foliageSway: l.foliageSway ?? 1,
    spellLight: l.spellLight ?? 1,
    motes: l.motes ?? 'pollen',
    moteColor: l.moteColor ?? '#fff3c4',
  };
}
