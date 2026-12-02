// Geometrie procedurali leggere: cubo smussato per i pezzi (44 triangoli, bisello a misura costante
// ricostruito nello shader), chiome, rocce, fiori. Nessun file 3D.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Cubo unitario con spigoli smussati a 45°: 6 facce + 12 smussi + 8 angoli = 44 triangoli.
 * Ogni vertice è `corner * (half - b) + axis * b`: lo shader dei pezzi ricostruisce la posizione con
 * un bisello in metri, così la scala non uniforme dell'istanza non lo deforma.
 * Attributi extra: aCorner (±1 per asse), aAxis (normale della faccia di appartenenza).
 */
export function createBevelBoxGeometry(bevel = 0.04): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const corner: number[] = [];
  const axis: number[] = [];
  const idx: number[] = [];
  const h = 0.5;
  const b = bevel;
  const vert = (c: [number, number, number], a: [number, number, number], n: [number, number, number]) => {
    corner.push(c[0], c[1], c[2]);
    axis.push(a[0], a[1], a[2]);
    pos.push(c[0] * (h - b) + a[0] * b, c[1] * (h - b) + a[1] * b, c[2] * (h - b) + a[2] * b);
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    nrm.push(n[0] / l, n[1] / l, n[2] / l);
    return pos.length / 3 - 1;
  };
  // ordina un poligono convesso in senso antiorario visto dall'esterno (normale n)
  const poly = (ids: number[], n: [number, number, number]) => {
    const cx = ids.reduce((s, i) => s + pos[i * 3]!, 0) / ids.length;
    const cy = ids.reduce((s, i) => s + pos[i * 3 + 1]!, 0) / ids.length;
    const cz = ids.reduce((s, i) => s + pos[i * 3 + 2]!, 0) / ids.length;
    const nv = new THREE.Vector3(...n).normalize();
    const ref = Math.abs(nv.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(ref, nv).normalize();
    const v = new THREE.Vector3().crossVectors(nv, u);
    const sorted = ids
      .map((i) => {
        const d = new THREE.Vector3(pos[i * 3]! - cx, pos[i * 3 + 1]! - cy, pos[i * 3 + 2]! - cz);
        return { i, a: Math.atan2(d.dot(v), d.dot(u)) };
      })
      .sort((p, q) => p.a - q.a)
      .map((p) => p.i);
    for (let k = 1; k + 1 < sorted.length; k++) idx.push(sorted[0]!, sorted[k]!, sorted[k + 1]!);
  };
  const axes: Array<[number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const signs = [-1, 1];
  // facce
  for (const a of axes) {
    const ids: number[] = [];
    const k = a.findIndex((x) => x !== 0);
    for (const s1 of signs) for (const s2 of signs) {
      const c: [number, number, number] = [0, 0, 0];
      c[k] = a[k]!;
      const o = [0, 1, 2].filter((x) => x !== k);
      c[o[0]!] = s1;
      c[o[1]!] = s2;
      ids.push(vert(c, a, a));
    }
    poly(ids, a);
  }
  // smussi sugli spigoli: tra due facce adiacenti
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const free = 3 - i - j;
    for (const si of signs) for (const sj of signs) {
      const ai: [number, number, number] = [0, 0, 0];
      ai[i] = si;
      const aj: [number, number, number] = [0, 0, 0];
      aj[j] = sj;
      const n: [number, number, number] = [ai[0] + aj[0], ai[1] + aj[1], ai[2] + aj[2]];
      const ids: number[] = [];
      for (const sf of signs) {
        const c: [number, number, number] = [0, 0, 0];
        c[i] = si;
        c[j] = sj;
        c[free] = sf;
        ids.push(vert(c, ai, n), vert(c, aj, n));
      }
      poly(ids, n);
    }
  }
  // angoli
  for (const sx of signs) for (const sy of signs) for (const sz of signs) {
    const c: [number, number, number] = [sx, sy, sz];
    const n: [number, number, number] = [sx, sy, sz];
    poly([vert(c, [sx, 0, 0], n), vert(c, [0, sy, 0], n), vert(c, [0, 0, sz], n)], n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 3));
  g.setAttribute('aAxis', new THREE.Float32BufferAttribute(axis, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Piccolo generatore deterministico (per non dipendere da Math.random nelle geometrie). */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setVertexColor(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number, i: number) => number): void {
  const p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = fn(p.getX(i), p.getY(i), p.getZ(i), i);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/**
 * Chioma stilizzata: grappolo di sfere deformate fuse in un'unica geometria. Le normali puntano
 * verso l'esterno del grappolo (ombreggiatura morbida "a nuvola") e il colore per vertice porta
 * l'occlusione (più scuro dentro e sotto). Origine alla base della chioma.
 */
export function createCanopyGeometry(seed: number, blobs = 7, detail = 1): THREE.BufferGeometry {
  const rnd = mulberry(seed);
  const parts: THREE.BufferGeometry[] = [];
  const center = new THREE.Vector3(0, 1.3, 0);
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + rnd() * 0.8;
    const ring = i === 0 ? 0 : 0.55 + rnd() * 0.5;
    const r = i === 0 ? 1.05 : 0.6 + rnd() * 0.35;
    const y = i === 0 ? 1.35 : 0.7 + rnd() * 1.1;
    const g = new THREE.IcosahedronGeometry(r, detail);
    g.translate(Math.cos(a) * ring, y, Math.sin(a) * ring);
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  const pos = merged.attributes.position as THREE.BufferAttribute;
  const nrm = merged.attributes.normal as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  // deformazione a rumore coerente (stessa posizione = stesso spostamento: niente crepe)
  const jitter = (x: number, y: number, z: number) => Math.sin(x * 3.1 + y * 1.7) * Math.cos(z * 2.9 - y * 2.3) * 0.09;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = v.clone().sub(center).normalize();
    v.addScaledVector(d, jitter(v.x, v.y, v.z));
    pos.setXYZ(i, v.x, v.y, v.z);
    n.fromBufferAttribute(nrm, i);
    n.lerp(d, 0.7).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  merged.computeBoundingSphere();
  setVertexColor(merged, (x, y, z) => {
    const d = Math.hypot(x - center.x, (y - center.y) * 1.2, z - center.z);
    const out = THREE.MathUtils.smoothstep(d, 0.4, 1.7);
    const up = THREE.MathUtils.smoothstep(y, 0.2, 2.3);
    return 0.38 + 0.62 * Math.min(1, out * 0.6 + up * 0.55);
  });
  return merged;
}

/** Tronco rastremato con due rami, origine alla base, altezza 1 (scalato per albero). */
export function createTrunkGeometry(seed: number): THREE.BufferGeometry {
  const rnd = mulberry(seed);
  const trunk = new THREE.CylinderGeometry(0.11, 0.22, 1, 6, 3);
  trunk.translate(0, 0.5, 0);
  // curva leggera e radici allargate
  const p = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const flare = 1 + Math.max(0, 0.18 - y) * 3;
    p.setXYZ(i, p.getX(i) * flare + Math.sin(y * 2.5) * 0.05, y, p.getZ(i) * flare);
  }
  trunk.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [trunk.toNonIndexed()];
  for (let k = 0; k < 2; k++) {
    const br = new THREE.CylinderGeometry(0.035, 0.07, 0.45, 5);
    br.translate(0, 0.22, 0);
    br.rotateZ((k ? -1 : 1) * (0.7 + rnd() * 0.3));
    br.rotateY(rnd() * Math.PI * 2);
    br.translate(0, 0.62 + rnd() * 0.2, 0);
    parts.push(br.toNonIndexed());
  }
  const merged = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  trunk.dispose();
  setVertexColor(merged, (_x, y) => 0.55 + 0.45 * THREE.MathUtils.smoothstep(y, 0, 0.5));
  merged.computeBoundingSphere();
  return merged;
}

/** Roccia: icosaedro deformato a rumore, appiattito, più scuro alla base. */
export function createRockGeometry(seed: number): THREE.BufferGeometry {
  const rnd = mulberry(seed);
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const ox = rnd() * 10;
  const oz = rnd() * 10;
  const v = new THREE.Vector3();
  const cache = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = cache.get(key);
    if (k === undefined) {
      k = 1 + Math.sin(v.x * 2.3 + ox) * 0.12 + Math.cos(v.z * 2.9 + oz) * 0.12 + Math.sin((v.x + v.y + v.z) * 5.1) * 0.05;
      // facce piatte: taglio superiore
      cache.set(key, k);
    }
    v.multiplyScalar(k);
    if (v.y > 0.55) v.y = 0.55 + (v.y - 0.55) * 0.3;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  setVertexColor(g, (_x, y) => 0.55 + 0.45 * THREE.MathUtils.smoothstep(y, -0.6, 0.5));
  g.computeBoundingSphere();
  return g;
}

/**
 * Fiore: stelo sottile + corolla di 5 petali + bottone centrale. Colore per vertice:
 * 1 = petalo (colore dell'istanza), valori bassi = stelo/centro scurito.
 * L'attributo `aPetal` (1 = petalo) dice allo shader dove applicare il colore dell'istanza.
 */
export function createFlowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.006, 0.009, 0.32, 3, 1, true);
  stem.translate(0, -0.16, 0);
  parts.push(stem.toNonIndexed());
  for (let i = 0; i < 5; i++) {
    const petal = new THREE.CircleGeometry(0.05, 5);
    petal.scale(0.55, 1, 1);
    petal.translate(0, 0.045, 0);
    petal.rotateX(-Math.PI / 2 + 0.35);
    petal.rotateY((i / 5) * Math.PI * 2);
    parts.push(petal.toNonIndexed());
  }
  const center = new THREE.IcosahedronGeometry(0.018, 0);
  center.translate(0, 0.012, 0);
  parts.push(center.index ? center.toNonIndexed() : center);
  const counts = parts.map((p) => p.attributes.position!.count);
  const merged = mergeGeometries(parts.map((p) => {
    p.deleteAttribute('uv');
    return p;
  }), false)!;
  for (const p of parts) p.dispose();
  // colori: stelo verde scuro, petali bianchi (tinti dall'istanza), centro giallo
  const col = new Float32Array(merged.attributes.position!.count * 3);
  let o = 0;
  counts.forEach((c, k) => {
    for (let i = 0; i < c; i++, o++) {
      const isStem = k === 0;
      const isCenter = k === counts.length - 1;
      const rgb = isStem ? [0.25, 0.45, 0.18] : isCenter ? [1.6, 1.2, 0.2] : [1, 1, 1];
      col[o * 3] = rgb[0]!;
      col[o * 3 + 1] = rgb[1]!;
      col[o * 3 + 2] = rgb[2]!;
    }
  });
  const petal = new Float32Array(merged.attributes.position!.count);
  o = 0;
  counts.forEach((c, k) => {
    for (let i = 0; i < c; i++, o++) petal[o] = k > 0 && k < counts.length - 1 ? 1 : 0;
  });
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setAttribute('aPetal', new THREE.BufferAttribute(petal, 1));
  merged.computeBoundingSphere();
  return merged;
}
