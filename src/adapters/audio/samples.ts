import { fetchBinary } from '../../kernel/fetchBinary';
// Banca dei campioni audio: file veri (CC0, vedi CREDITS.md) sopra o al posto del sintetizzatore.
// Ogni suono può avere più varianti; a ogni riproduzione se ne sceglie una e si varia di poco il pitch,
// così i colpi ripetuti non suonano "a mitragliatrice". Se un file manca o il browser non lo decodifica
// (es. Ogg su un Safari vecchio), resta il suono sintetizzato: il gioco non dipende dai file.

/** Come il campione si combina col suono sintetizzato. */
export type SampleMix = 'replace' | 'layer';

export interface SampleSpec {
  /** nomi dei file in public/sfx (varianti) */
  files: readonly string[];
  /** guadagno del campione (1 = come registrato) */
  gain: number;
  /** pitch di base */
  pitch: number;
  /** variazione casuale massima del pitch (±) */
  jitter: number;
  /** replace = solo campione; layer = campione + sintesi (corpo e coda dal sintetizzatore) */
  mix: SampleMix;
}

const spec = (files: string[], gain: number, mix: SampleMix, pitch = 1, jitter = 0.06): SampleSpec => ({ files, gain, pitch, jitter, mix });

/** Quali suoni hanno un campione. Le chiavi sono SoundId (stringhe per non dipendere dall'unione). */
export const SAMPLE_BANK: Readonly<Record<string, SampleSpec>> = {
  boom: spec(['impact.ogg'], 0.9, 'layer', 0.62),
  'boom-small': spec(['impact.ogg'], 0.8, 'layer', 0.85),
  debris: spec(['hit.ogg', 'impact.ogg'], 0.55, 'layer', 0.9, 0.12),
  hurt: spec(['hurt.ogg'], 0.8, 'replace'),
  'ui-tick': spec(['ui.ogg'], 0.5, 'replace', 1, 0.02),
  'ui-confirm': spec(['confirm.ogg'], 0.6, 'replace', 1, 0.02),
  'punch-light': spec(['hit.ogg'], 0.85, 'layer', 1.05, 0.1),
  'punch-heavy': spec(['impact.ogg'], 1, 'layer', 0.8, 0.06),
  spark: spec(['impact.ogg'], 0.9, 'layer', 1.25, 0.04),
  dash: spec(['dash.ogg'], 0.6, 'replace', 1, 0.08),
  land: spec(['land.ogg'], 0.55, 'replace', 1, 0.08),
  'domain-break': spec(['impact.ogg'], 0.8, 'layer', 0.5, 0.03),
};

/** Variante e pitch per una riproduzione: `r1`, `r2` in [0,1) (iniettati, così si testa senza caso). */
export function pickVariant(s: SampleSpec, r1: number, r2: number): { file: string; rate: number } {
  const i = Math.min(s.files.length - 1, Math.floor(r1 * s.files.length));
  return { file: s.files[i]!, rate: s.pitch * (1 + (r2 * 2 - 1) * s.jitter) };
}

/** Tutti i file da caricare (senza doppioni). */
export function sampleFiles(bank: Readonly<Record<string, SampleSpec>> = SAMPLE_BANK): string[] {
  const set = new Set<string>();
  for (const s of Object.values(bank)) for (const f of s.files) set.add(f);
  return [...set];
}

/** Carica e decodifica i file; quelli che falliscono vengono semplicemente saltati. */
export async function loadSamples(ctx: BaseAudioContext, baseUrl: string, files: readonly string[]): Promise<Map<string, AudioBuffer>> {
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    files.map(async (f) => {
      try {
        const buf = await ctx.decodeAudioData(await fetchBinary(`${baseUrl}sfx/${f}`));
        out.set(f, buf);
      } catch {
        /* formato non supportato o rete: resta il sintetizzatore */
      }
    }),
  );
  return out;
}
