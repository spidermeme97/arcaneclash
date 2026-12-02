// Modelli 3D di decoro (alberi, rocce, cespugli, piante) caricati da un unico GLB in public/props.
// Il file è un pacchetto CC0 (vedi CREDITS.md): un nodo radice per modello, con le trasformazioni
// già "cotte" nelle geometrie qui al caricamento. Se il file manca, il mondo usa le forme procedurali.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { log } from '../../kernel/log';
import { shared } from './shared';

export interface PropPart {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  /** foglie/fiori: ricevono la tinta del tema */
  foliage: boolean;
}

export interface PropModel {
  name: string;
  parts: PropPart[];
  /** altezza del modello (m), con la base a y = 0 */
  height: number;
  /** raggio orizzontale massimo dall'asse (m) */
  radius: number;
}

const FOLIAGE = /leaf|leaves|flower|grass/i;

class PropLibrary {
  private models = new Map<string, PropModel>();

  get loaded(): boolean {
    return this.models.size > 0;
  }

  get(name: string): PropModel | null {
    return this.models.get(name) ?? null;
  }

  /** Tutti i modelli il cui nome inizia con il prefisso, in ordine stabile. */
  family(prefix: string): PropModel[] {
    return [...this.models.values()].filter((m) => m.name.startsWith(prefix)).sort((a, b) => a.name.localeCompare(b.name));
  }

  async load(url: string): Promise<void> {
    try {
      const loader = new GLTFLoader();
      // immagini via <img> (blob:) invece di fetch: funziona anche sotto CSP restrittive
      loader.register((parser) => {
        parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
        return { name: 'mm-img-loader' };
      });
      let gltf;
      if (url.endsWith('.b64.txt')) {
        // variante per host che servono solo file di testo: lo stesso GLB codificato in base64
        const text = await (await fetch(url)).text();
        const bin = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
        gltf = await loader.parseAsync(bin.buffer, '');
      } else {
        gltf = await loader.loadAsync(url);
      }
      gltf.scene.updateMatrixWorld(true);
      const byMat = new Map<THREE.Material, THREE.MeshStandardMaterial>();
      for (const root of gltf.scene.children) this.models.set(root.name, this.bake(root, byMat));
      log.info('props', `${this.models.size} modelli caricati`);
    } catch (err) {
      log.warn('props', 'caricamento modelli fallito: uso le forme procedurali', err);
      this.models.clear();
    }
  }

  private bake(root: THREE.Object3D, byMat: Map<THREE.Material, THREE.MeshStandardMaterial>): PropModel {
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const parts: PropPart[] = [];
    const box = new THREE.Box3();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = toFloat(mesh.geometry);
      // coordinate relative al nodo del modello, con eventuale quantizzazione già risolta dal loader
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
      g.computeBoundingBox();
      box.union(g.boundingBox!);
      const src = mesh.material as THREE.MeshStandardMaterial;
      let mat = byMat.get(src);
      if (!mat) {
        mat = src.clone();
        mat.roughness = Math.max(mat.roughness, 0.85);
        mat.metalness = 0;
        if (mat.alphaTest > 0 || mat.transparent) {
          mat.transparent = false;
          mat.alphaTest = 0.45;
        }
        if (FOLIAGE.test(src.name)) addSway(mat);
        byMat.set(src, mat);
      }
      parts.push({ geometry: g, material: mat, foliage: FOLIAGE.test(src.name) });
    });
    // base a y = 0 e asse centrato
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    for (const p of parts) p.geometry.translate(-cx, -box.min.y, -cz);
    const height = box.max.y - box.min.y;
    const radius = Math.max(box.max.x - cx, cx - box.min.x, box.max.z - cz, cz - box.min.z);
    return { name: root.name, parts, height, radius };
  }
}

/**
 * Fogliame che ondeggia col vento: spostamento nel vertex shader, più forte in alto (le chiome
 * si muovono, i tronchi no), con fase diversa per ogni istanza in base alla sua posizione.
 */
function addSway(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uWind = shared.uWind;
    shader.uniforms.uFoliageSway = shared.uFoliageSway;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uWind;\nuniform float uFoliageSway;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 swBase = vec3(0.0);
          #ifdef USE_INSTANCING
            swBase = instanceMatrix[3].xyz;
          #endif
          float swPh = swBase.x * 0.37 + swBase.z * 0.29;
          float swH = max(0.0, transformed.y - 0.8);
          float swK = swH * swH * 0.006 * uFoliageSway;
          float swA = sin(uTime * 1.7 + swPh + transformed.x * 0.6) + 0.45 * sin(uTime * 3.9 + swPh * 1.7 + transformed.z * 1.3);
          transformed.xz += (uWind * 0.55 + vec2(0.35, 0.22) * swA) * swK;
          transformed.y += sin(uTime * 4.7 + swPh + transformed.x * 2.0) * swK * 0.12;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'mm-foliage-sway-v1';
}

/** Copia della geometria con attributi in float: i dati quantizzati (int16 normalizzati) si rovinerebbero
 *  applicando trasformazioni, perché i valori fuori da [-1, 1] verrebbero tagliati. */
function toFloat(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const attr = a as THREE.BufferAttribute;
    const out = new Float32Array(attr.count * attr.itemSize);
    for (let i = 0; i < attr.count; i++) for (let k = 0; k < attr.itemSize; k++) out[i * attr.itemSize + k] = attr.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, attr.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  return g;
}

/** Libreria condivisa: la carica il plugin di rendering prima di costruire il mondo. */
export const props = new PropLibrary();
