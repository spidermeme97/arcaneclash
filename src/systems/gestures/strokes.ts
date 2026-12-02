// Riconoscitore di tracciati (rune disegnate nell'aria con l'indice), nello stile del "$1 recognizer":
// ricampiona il tracciato a N punti, lo centra e lo scala nella scatola unitaria (mantenendo le proporzioni,
// così uno zigzag non diventa una linea), poi lo confronta con i modelli provando qualche piccola rotazione.
// Le forme chiuse (cerchio, triangolo, spirale) hanno modelli per ogni punto di partenza e verso,
// quindi non serve l'invarianza alla rotazione completa. Funzioni pure: nessuna dipendenza dal gioco.

export const RESAMPLE_N = 48;

export type Stroke = Array<{ x: number; y: number }>;

export interface RuneTemplate {
  id: string;
  points: Stroke;
}

export interface RuneMatch {
  id: string;
  /** 0..1, 1 = identico al modello */
  score: number;
  /** punteggio della forma diversa più vicina (per capire se la scelta è netta) */
  runnerUp: number;
}

function pathLength(p: Stroke): number {
  let d = 0;
  for (let i = 1; i < p.length; i++) d += Math.hypot(p[i]!.x - p[i - 1]!.x, p[i]!.y - p[i - 1]!.y);
  return d;
}

/** Ricampiona a `n` punti equidistanti lungo il tracciato. */
export function resample(points: Stroke, n = RESAMPLE_N): Stroke {
  if (points.length === 0) return [];
  const step = pathLength(points) / (n - 1);
  const pts = points.map((p) => ({ x: p.x, y: p.y }));
  const out: Stroke = [{ ...pts[0]! }];
  if (step <= 0) {
    while (out.length < n) out.push({ ...pts[0]! });
    return out;
  }
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + d >= step && d > 0) {
      const k = (step - acc) / d;
      const q = { x: a.x + k * (b.x - a.x), y: a.y + k * (b.y - a.y) };
      out.push(q);
      pts.splice(i, 0, q); // il punto nuovo diventa l'inizio del prossimo tratto
      acc = 0;
    } else {
      acc += d;
    }
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1]! });
  return out.slice(0, n);
}

/** Centra nel baricentro e scala uniformemente: il lato più lungo della scatola diventa 1. */
export function normalize(points: Stroke): Stroke {
  let cx = 0;
  let cy = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  cx /= points.length;
  cy /= points.length;
  const s = Math.max(1e-6, maxX - minX, maxY - minY);
  return points.map((p) => ({ x: (p.x - cx) / s, y: (p.y - cy) / s }));
}

export function prepare(points: Stroke): Stroke {
  return normalize(resample(points));
}

function rotate(points: Stroke, a: number): Stroke {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return points.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
}

function avgDistance(a: Stroke, b: Stroke): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.hypot(a[i]!.x - b[i]!.x, a[i]!.y - b[i]!.y);
  return d / a.length;
}

/** piccole rotazioni provate: la mano non disegna mai perfettamente dritta */
const ROTATIONS = [-0.35, -0.17, 0, 0.17, 0.35];
/** distanza media a cui il punteggio diventa 0 (scatola unitaria) */
const ZERO_SCORE_DIST = 0.35;

/** Confronta un tracciato GIÀ preparato con i modelli preparati. */
export function matchPrepared(stroke: Stroke, templates: readonly RuneTemplate[]): RuneMatch | null {
  const best = new Map<string, number>();
  for (const a of ROTATIONS) {
    const r = a === 0 ? stroke : rotate(stroke, a);
    for (const t of templates) {
      const d = avgDistance(r, t.points);
      const score = Math.max(0, 1 - d / ZERO_SCORE_DIST);
      if (score > (best.get(t.id) ?? -1)) best.set(t.id, score);
    }
  }
  let id: string | null = null;
  let top = -1;
  let second = 0;
  for (const [k, v] of best) {
    if (v > top) {
      second = Math.max(second, top);
      top = v;
      id = k;
    } else if (v > second) second = v;
  }
  return id ? { id, score: top, runnerUp: second } : null;
}

// ───────────────────────────── forme delle rune ─────────────────────────────
// Coordinate come sullo schermo: x verso destra, y verso il BASSO.

function polyline(vertices: Stroke, n = 96): Stroke {
  const out: Stroke = [];
  const per = Math.max(2, Math.floor(n / Math.max(1, vertices.length - 1)));
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i]!;
    const b = vertices[i + 1]!;
    for (let k = 0; k < per; k++) out.push({ x: a.x + ((b.x - a.x) * k) / per, y: a.y + ((b.y - a.y) * k) / per });
  }
  out.push({ ...vertices[vertices.length - 1]! });
  return out;
}

function arc(turns: number, start: number, dir: 1 | -1, r0: number, r1: number, n = 96): Stroke {
  const out: Stroke = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const a = start + dir * k * turns * Math.PI * 2;
    const r = r0 + (r1 - r0) * k;
    out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return out;
}

/** Modelli di tutte le rune (punti di partenza e versi diversi), già preparati. */
export function buildRuneTemplates(): RuneTemplate[] {
  const out: RuneTemplate[] = [];
  const add = (id: string, pts: Stroke) => {
    out.push({ id, points: prepare(pts) });
    out.push({ id, points: prepare([...pts].reverse()) });
  };
  for (let k = 0; k < 8; k++) {
    const start = (k / 8) * Math.PI * 2;
    add('circle', arc(1, start, 1, 1, 1));
    // spirale: due giri, dall'esterno verso il centro (al contrario c'è già il modello invertito)
    add('spiral', arc(2, start, 1, 1, 0.15));
    add('spiral', arc(2, start, -1, 1, 0.15));
  }
  // triangolo con la punta in alto: si parte da ogni vertice, in entrambi i versi (il contrario è il modello invertito)
  const tri = [
    { x: 0, y: -1 },
    { x: 0.95, y: 0.7 },
    { x: -0.95, y: 0.7 },
  ];
  for (let s = 0; s < 3; s++) add('triangle', polyline([tri[s]!, tri[(s + 1) % 3]!, tri[(s + 2) % 3]!, tri[s]!]));
  // zigzag a forma di fulmine: dall'alto in basso (e orizzontale, da sinistra a destra)
  add('zigzag', polyline([
    { x: 0.35, y: -1 },
    { x: -0.35, y: -0.1 },
    { x: 0.35, y: 0.1 },
    { x: -0.35, y: 1 },
  ]));
  add('zigzag', polyline([
    { x: -1, y: -0.35 },
    { x: -0.33, y: 0.35 },
    { x: 0.33, y: -0.35 },
    { x: 1, y: 0.35 },
  ]));
  return out;
}

/** Soglie per accettare una runa: punteggio minimo e distacco minimo dalla seconda forma. */
export const RUNE_MIN_SCORE = 0.72;
export const RUNE_MIN_MARGIN = 0.05;
/** lato corto / lato lungo minimo del disegno */
export const RUNE_MIN_ASPECT = 0.3;

/** Riconosce un tracciato grezzo. Ritorna l'id della runa, o null se non è abbastanza chiaro. */
export function recognizeRune(points: Stroke, templates: readonly RuneTemplate[]): RuneMatch | null {
  if (points.length < 8) return null;
  // tutte le rune sono forme "piene" in due dimensioni: un tratto quasi dritto non è una runa
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (Math.min(w, h) < RUNE_MIN_ASPECT * Math.max(w, h)) return { id: '', score: 0, runnerUp: 0 };
  const m = matchPrepared(prepare(points), templates);
  if (!m || m.score < RUNE_MIN_SCORE || m.score - m.runnerUp < RUNE_MIN_MARGIN) return m ? { ...m, id: '' } : null;
  return m;
}
