// Libreria materiali guidata dal tema. I materiali sono creati una volta e aggiornati sul posto
// quando cambia il tema: nessuna mesh deve sapere quale tema è attivo.
// Tutti MeshStandardMaterial con patch stilizzate (stylize.ts); il cristallo del bastone è un
// MeshPhysicalMaterial con clearcoat (niente transmission: costerebbe un passaggio di scena in più).
import * as THREE from 'three';
import type { ThemeDefinition } from '../../sdk';
import { stylize, type StylizeKind } from './stylize';

export type MaterialKind =
  | 'piece' // pezzi distruttibili: colore per istanza
  | 'terrain'
  | 'bark'
  | 'leaves'
  | 'rock'
  | 'flower'
  | 'robe'
  | 'robeTrim'
  | 'skin'
  | 'staff'
  | 'crystal';

/** Materiali che non seguono lo sfaccettato del tema (perderebbero le normali "a nuvola"). */
const NEVER_FLAT = new Set<MaterialKind>(['leaves', 'flower', 'crystal', 'skin']);

/** materiali del mondo che devono restare opachi */
const MATTE = new Set<MaterialKind>(['piece', 'terrain', 'bark', 'leaves', 'rock', 'flower', 'robe', 'robeTrim', 'staff']);

export class MaterialLibrary {
  private mats = new Map<MaterialKind, THREE.MeshStandardMaterial>();
  /** colore del muschio/lichene su pietre e tegole (dal tema) */
  readonly moss = { value: new THREE.Color('#5d7a3a') };

  constructor() {
    const mk = (kind: MaterialKind, extra: THREE.MeshStandardMaterialParameters = {}, style?: StylizeKind) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...extra });
      if (style) stylize(m, { kind: style, extraUniforms: style === 'piece' || style === 'rock' ? { uMoss: this.moss } : undefined });
      this.mats.set(kind, m);
    };
    mk('piece', {}, 'piece');
    mk('terrain', { vertexColors: true }); // patch applicata da Terrain (bruciature)
    mk('bark', { vertexColors: true }, 'bark');
    mk('leaves', { vertexColors: true }, 'leaves');
    mk('rock', { vertexColors: true }, 'rock');
    mk('flower', { roughness: 0.7, vertexColors: true, side: THREE.DoubleSide }, 'flower');
    mk('robe');
    mk('robeTrim');
    mk('skin', { roughness: 0.6 });
    mk('staff', { roughness: 0.7 });
    const crystal = new THREE.MeshPhysicalMaterial({
      roughness: 0.12,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      emissiveIntensity: 1.3,
      envMapIntensity: 1.5,
    });
    stylize(crystal, { kind: 'crystal', mottle: false });
    this.mats.set('crystal', crystal);
  }

  get(kind: MaterialKind): THREE.MeshStandardMaterial {
    return this.mats.get(kind)!;
  }

  /** Tutti i materiali (per il precompilatore degli shader). */
  all(): IterableIterator<THREE.MeshStandardMaterial> {
    return this.mats.values();
  }

  applyTheme(t: ThemeDefinition): void {
    const p = t.palette;
    const flat = t.materials.flatShading;
    for (const [kind, m] of this.mats) {
      // look dipinto = superfici opache: niente riflessi del sole che diventano "palle" luminose
      if (kind !== 'crystal') m.roughness = Math.max(MATTE.has(kind) ? 0.82 : 0.5, t.materials.roughness);
      const f = flat && !NEVER_FLAT.has(kind);
      if (m.flatShading !== f) {
        m.flatShading = f;
        m.needsUpdate = true;
      }
    }
    this.get('piece').color.set('#ffffff');
    this.get('terrain').color.set('#ffffff');
    this.get('bark').color.set(p.bark);
    this.get('leaves').color.set('#ffffff');
    this.get('rock').color.set(p.rock);
    this.get('flower').color.set('#ffffff');
    this.get('robe').color.set(p.robe[0]);
    this.get('robeTrim').color.set(p.robe[1]);
    this.get('skin').color.set(p.skin);
    this.get('staff').color.set(p.wood);
    const crystal = this.get('crystal');
    crystal.color.set(t.vfx.arcane).multiplyScalar(0.6);
    crystal.emissive.set(t.vfx.arcane);
    this.moss.value.set(p.leaves[0] ?? '#5d7a3a').lerp(new THREE.Color(p.grassBase), 0.4);
  }
}
