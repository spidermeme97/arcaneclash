// Modelli procedurali dei bersagli di allenamento e dei segnali a terra (cerchi, glifi).
// Ogni modello ha la base a y = 0 e l'asse verticale al centro.
import * as THREE from 'three';
import type { TrainingKindId } from './kinds';
import type { GateKind } from './lessons';

const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(key: string, make: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let m = mats.get(key);
  if (!m) {
    m = make();
    mats.set(key, m);
  }
  return m;
}
const std = (color: string, rough = 0.85, metal = 0, emissive = '#000000', ei = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei });

const M = {
  wood: () => mat('wood', () => std('#7a5233')),
  straw: () => mat('straw', () => std('#d8b25a', 0.95)),
  strawDark: () => mat('strawDark', () => std('#a9853d', 0.95)),
  rope: () => mat('rope', () => std('#5d4128', 0.9)),
  sack: () => mat('sack', () => std('#cdb795', 0.95)),
  red: () => mat('red', () => std('#c23b2e', 0.7)),
  white: () => mat('white', () => std('#f2ead8', 0.7)),
  iron: () => mat('iron', () => std('#5d6470', 0.38, 0.85)),
  ironDark: () => mat('ironDark', () => std('#30343b', 0.45, 0.8)),
  stone: () => mat('stone', () => std('#8d8679', 0.9)),
  visor: () => mat('visor', () => std('#0d1a22', 0.3, 0.2, '#5fe1ff', 2.6)),
  ember: () => mat('ember', () => std('#ff7a2a', 0.5, 0, '#ff6a1a', 3.2)),
  emberCore: () => mat('emberCore', () => std('#fff0b0', 0.4, 0, '#ffd27a', 4)),
  paper: () => mat('paper', () => std('#ffe9b8', 0.8, 0, '#ffcf73', 1.6)),
  brass: () => mat('brass', () => std('#d2a24a', 0.35, 0.85)),
  crystal: () => mat('crystal', () => std('#b48cff', 0.15, 0.1, '#8f5bff', 1.8)),
  cloth: () => mat('cloth', () => std('#8a3b63', 0.95)),
  clothB: () => mat('clothB', () => std('#3f5f9a', 0.95)),
  seed: () => mat('seed', () => std('#7dff7a', 0.4, 0, '#5dff6a', 2.2)),
  turretEye: () => mat('turretEye', () => std('#ff3b2e', 0.3, 0, '#ff3020', 3.5)),
  basalt: () => mat('basalt', () => std('#2b2420', 0.92)),
  lava: () => mat('lava', () => std('#ff5a1a', 0.5, 0, '#ff4a10', 3.4)),
  ice: () => mat('ice', () => std('#bfe8ff', 0.12, 0.05, '#4fb8ff', 0.6)),
  iceDeep: () => mat('iceDeep', () => std('#6fb6e8', 0.2, 0.05, '#2f86d8', 1.1)),
  bark: () => mat('bark', () => std('#4a3524', 0.95)),
  moss: () => mat('moss', () => std('#4f7a35', 0.95)),
  thornTip: () => mat('thornTip', () => std('#d9cfa0', 0.7)),
  runeGlow: () => mat('runeGlow', () => std('#ffe08a', 0.4, 0, '#ffcf5a', 2.4)),
};

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

/** Bersaglio dipinto (cerchi rossi e bianchi) rivolto verso +z. */
function bullseye(r: number): THREE.Group {
  const g = new THREE.Group();
  const rings = 4;
  for (let i = 0; i < rings; i++) {
    const outer = r * (1 - i / rings);
    const inner = r * (1 - (i + 1) / rings);
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 28), i % 2 ? M.white() : M.red());
    ring.position.z = 0.002 * i;
    g.add(ring);
  }
  return g;
}

function strawMan(cloth: boolean): THREE.Group {
  const g = new THREE.Group();
  const body = cloth ? M.cloth() : M.straw();
  if (!cloth) g.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.0, 8), M.wood(), 0, 0.5));
  const torsoPts = [new THREE.Vector2(0.0, 0), new THREE.Vector2(0.3, 0.02), new THREE.Vector2(0.4, 0.3), new THREE.Vector2(0.38, 0.75), new THREE.Vector2(0.24, 0.95), new THREE.Vector2(0, 0.98)];
  const torso = mesh(new THREE.LatheGeometry(torsoPts, 14), body, 0, cloth ? 0.15 : 0.75);
  g.add(torso);
  const base = cloth ? 0.15 : 0.75;
  for (const y of [0.25, 0.7]) {
    const band = mesh(new THREE.TorusGeometry(0.39, 0.025, 6, 18), M.rope(), 0, base + y);
    band.rotation.x = Math.PI / 2;
    g.add(band);
  }
  const arm = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 7), cloth ? M.clothB() : M.wood(), 0, base + 0.78);
  arm.rotation.z = Math.PI / 2;
  g.add(arm);
  for (const s of [-1, 1]) g.add(mesh(new THREE.ConeGeometry(0.1, 0.28, 7), cloth ? M.clothB() : M.strawDark(), s * 0.8, base + 0.72));
  g.add(mesh(new THREE.SphereGeometry(0.24, 14, 10), M.sack(), 0, base + 1.2));
  if (!cloth) {
    const eye = bullseye(0.26);
    eye.position.set(0, base + 0.5, 0.39);
    g.add(eye);
    g.add(mesh(new THREE.ConeGeometry(0.3, 0.3, 10), M.strawDark(), 0, base + 1.45));
  } else {
    const hood = mesh(new THREE.ConeGeometry(0.28, 0.45, 10), M.clothB(), 0, base + 1.45);
    hood.rotation.z = 0.25;
    g.add(hood);
  }
  return g;
}

function ironSentinel(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.3, 8), M.stone(), 0, 0.15));
  g.add(mesh(new THREE.CylinderGeometry(0.45, 0.55, 1.1, 8), M.iron(), 0, 0.85));
  g.add(mesh(new THREE.CylinderGeometry(0.58, 0.48, 0.25, 8), M.ironDark(), 0, 1.45));
  for (const s of [-1, 1]) {
    const pauldron = mesh(new THREE.SphereGeometry(0.22, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.ironDark(), s * 0.58, 1.45);
    g.add(pauldron);
    g.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.8, 8), M.iron(), s * 0.62, 0.95));
  }
  const helm = mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.5, 8), M.iron(), 0, 1.85);
  g.add(helm);
  g.add(mesh(new THREE.ConeGeometry(0.34, 0.3, 8), M.ironDark(), 0, 2.25));
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.06, 0.08), M.visor(), 0, 1.88, 0.3));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.add(mesh(new THREE.SphereGeometry(0.035, 6, 5), M.brass(), Math.sin(a) * 0.5, 0.42, Math.cos(a) * 0.5));
  }
  return g;
}

function spirit(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.IcosahedronGeometry(0.32, 1), M.ember()));
  g.add(mesh(new THREE.IcosahedronGeometry(0.17, 1), M.emberCore()));
  for (let i = 0; i < 4; i++) {
    const shard = mesh(new THREE.TetrahedronGeometry(0.12, 0), M.ember());
    shard.name = `orbit-${i}`;
    g.add(shard);
  }
  return g;
}

function lantern(): THREE.Group {
  const g = new THREE.Group();
  const pts = [new THREE.Vector2(0.0, -0.32), new THREE.Vector2(0.18, -0.3), new THREE.Vector2(0.3, -0.1), new THREE.Vector2(0.3, 0.12), new THREE.Vector2(0.18, 0.3), new THREE.Vector2(0.0, 0.32)];
  g.add(mesh(new THREE.LatheGeometry(pts, 16), M.paper()));
  for (const y of [-0.31, 0.31]) g.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), M.brass(), 0, y));
  g.add(mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12), M.brass(), 0, 0.4));
  return g;
}

function crystal(): THREE.Group {
  const g = new THREE.Group();
  const c = mesh(new THREE.OctahedronGeometry(0.28, 0), M.crystal());
  c.scale.set(0.8, 1.4, 0.8);
  g.add(c);
  return g;
}

function seed(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.SphereGeometry(0.16, 12, 10), M.seed(), 0, 0.12));
  for (let i = 0; i < 3; i++) {
    const leaf = mesh(new THREE.ConeGeometry(0.06, 0.3, 6), M.seed(), 0, 0.3);
    leaf.rotation.set(0.5, (i / 3) * Math.PI * 2, 0);
    leaf.position.set(Math.sin((i / 3) * Math.PI * 2) * 0.08, 0.3, Math.cos((i / 3) * Math.PI * 2) * 0.08);
    g.add(leaf);
  }
  return g;
}

function turret(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.4, 8), M.stone(), 0, 0.2));
  g.add(mesh(new THREE.CylinderGeometry(0.45, 0.6, 1.6, 8), M.stone(), 0, 1.2));
  const head = new THREE.Group();
  head.name = 'head';
  head.position.y = 2.15;
  head.add(mesh(new THREE.SphereGeometry(0.45, 14, 10), M.ironDark()));
  head.add(mesh(new THREE.SphereGeometry(0.16, 12, 10), M.turretEye(), 0, 0, 0.38));
  head.add(mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.4, 10), M.iron(), 0, 0, 0.5).rotateX(Math.PI / 2));
  g.add(head);
  return g;
}

/** Golem di magma: massi di basalto tenuti insieme da crepe di lava. */
function magmaGolem(): THREE.Group {
  const g = new THREE.Group();
  const rock = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
    const m = mesh(new THREE.DodecahedronGeometry(r, 0), M.basalt(), x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(x * 3, y * 2, z * 5);
    return m;
  };
  g.add(rock(0.55, 0, 0.5, 0, 1.2, 0.9, 1));
  g.add(rock(0.62, 0, 1.25, 0, 1.25, 1, 1));
  g.add(rock(0.36, 0, 2.0, 0.05));
  for (const s of [-1, 1]) {
    g.add(rock(0.3, s * 0.85, 1.55, 0));
    g.add(rock(0.27, s * 0.98, 1.0, 0.05, 1, 1.3, 1));
  }
  // crepe e occhi incandescenti
  const seam = mesh(new THREE.SphereGeometry(0.42, 10, 8), M.lava(), 0, 1.25, 0.02);
  seam.scale.set(1.6, 0.22, 1.35);
  g.add(seam);
  const core = mesh(new THREE.IcosahedronGeometry(0.2, 0), M.lava(), 0, 1.3, 0.55);
  g.add(core);
  for (const s of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), M.lava(), s * 0.13, 2.05, 0.31));
  return g;
}

/** Statua di ghiaccio: un guerriero di cristallo azzurro su un piedistallo. */
function glacierStatue(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.3, 8), M.stone(), 0, 0.15));
  const body = mesh(new THREE.CylinderGeometry(0.36, 0.5, 1.3, 6), M.ice(), 0, 0.95);
  g.add(body);
  g.add(mesh(new THREE.OctahedronGeometry(0.32, 0), M.iceDeep(), 0, 1.85));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const spike = mesh(new THREE.ConeGeometry(0.11, 0.7 + (i % 3) * 0.2, 5), M.ice(), Math.sin(a) * 0.42, 1.2 + (i % 2) * 0.35, Math.cos(a) * 0.42);
    spike.rotation.set(Math.cos(a) * 0.7, 0, -Math.sin(a) * 0.7);
    g.add(spike);
  }
  g.add(mesh(new THREE.OctahedronGeometry(0.16, 0), M.iceDeep(), 0, 1.1, 0.4));
  return g;
}

/** Rovo antico: un groviglio di rami umidi e muschio con spine chiare. */
function thornBeast(): THREE.Group {
  const g = new THREE.Group();
  const mound = mesh(new THREE.SphereGeometry(0.75, 12, 9), M.moss(), 0, 0.45);
  mound.scale.set(1.2, 0.7, 1.2);
  g.add(mound);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const len = 1.3 + (i % 3) * 0.35;
    const branch = mesh(new THREE.CylinderGeometry(0.05, 0.12, len, 6), M.bark(), Math.sin(a) * 0.35, 0.6 + len * 0.45, Math.cos(a) * 0.35);
    branch.rotation.set(Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45);
    g.add(branch);
    const tip = mesh(new THREE.ConeGeometry(0.05, 0.22, 5), M.thornTip(), Math.sin(a) * (0.35 + len * 0.42), 0.6 + len * 0.92, Math.cos(a) * (0.35 + len * 0.42));
    tip.rotation.copy(branch.rotation);
    g.add(tip);
  }
  g.add(mesh(new THREE.SphereGeometry(0.5, 10, 8), M.moss(), 0, 1.35));
  for (const s of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), M.runeGlow(), s * 0.16, 1.45, 0.45));
  return g;
}

export function createDummy(kind: TrainingKindId): THREE.Group {
  switch (kind) {
    case 'straw': return strawMan(false);
    case 'cloth': return strawMan(true);
    case 'iron': return ironSentinel();
    case 'spirit': return spirit();
    case 'lantern': return lantern();
    case 'crystal': return crystal();
    case 'seed': return seed();
    case 'turret': return turret();
    case 'magma': return magmaGolem();
    case 'glacier': return glacierStatue();
    case 'thorn': return thornBeast();
  }
}

/** Colore di ogni tipo di porta del percorso. */
export const GATE_COLOR: Record<GateKind, string> = { run: '#ffd36b', slide: '#ff8a3c', jump: '#7dff9a', dash: '#6fd8ff' };
/** Mezza larghezza del passaggio di una porta (m). */
export const GATE_HALF = 1.9;

/**
 * Porta del percorso, rivolta verso +z (si attraversa lungo z). Due pali di pietra con rune luminose e:
 * run = arco in alto; slide = sbarra bassa (si passa solo scivolando); jump = ostacolo basso; dash = frecce laterali.
 * Il velo luminoso si chiama "glow" (opacità animata), le parti accese "lit" (colore che cambia a porta superata).
 */
export function createGate(kind: GateKind): THREE.Group {
  const g = new THREE.Group();
  const color = GATE_COLOR[kind];
  const lit = new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 2.2 });
  const tall = kind === 'jump' ? 1.0 : 2.7;
  for (const sx of [-1, 1]) {
    const post = mesh(new THREE.CylinderGeometry(0.16, 0.22, tall, 8), M.stone(), sx * GATE_HALF, tall / 2);
    g.add(post);
    const cap = mesh(new THREE.OctahedronGeometry(0.2, 0), lit, sx * GATE_HALF, tall + 0.2);
    cap.name = 'lit';
    g.add(cap);
    const band = mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 14), lit, sx * GATE_HALF, tall * 0.62);
    band.rotation.x = Math.PI / 2;
    band.name = 'lit';
    g.add(band);
  }
  const bar = (y: number, r: number) => {
    const b = mesh(new THREE.CylinderGeometry(r, r, GATE_HALF * 2, 10), lit, 0, y);
    b.rotation.z = Math.PI / 2;
    b.name = 'lit';
    g.add(b);
  };
  if (kind === 'run') bar(tall, 0.07);
  if (kind === 'slide') {
    bar(1.15, 0.09);
    bar(tall, 0.05);
  }
  if (kind === 'jump') bar(0.62, 0.08);
  if (kind === 'dash') {
    // frecce ai lati: scatta di lato mentre passi
    for (const sx of [-1, 1]) {
      const arrow = mesh(new THREE.ConeGeometry(0.22, 0.5, 4), lit, sx * (GATE_HALF - 0.55), 1.4);
      arrow.rotation.z = (-sx * Math.PI) / 2;
      arrow.name = 'lit';
      g.add(arrow);
    }
    bar(tall, 0.05);
  }
  // velo luminoso nel passaggio
  const veilH = kind === 'slide' ? 1.15 : kind === 'jump' ? 0.62 : tall;
  const veil = new THREE.Mesh(
    new THREE.PlaneGeometry(GATE_HALF * 2, veilH),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
  );
  veil.position.y = veilH / 2;
  veil.name = 'glow';
  g.add(veil);
  return g;
}

/** Cerchio luminoso a terra (zona d'arrivo, semi, area della torre). */
export function groundRing(radius: number, color: THREE.ColorRepresentation, width = 0.18): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(radius - width, radius, 64),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  return m;
}

/** Libera le geometrie di un modello (i materiali sono condivisi e restano). */
export function disposeDummy(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      if ((m.material as THREE.Material) && !mats.has(keyOf(m.material as THREE.Material))) (m.material as THREE.Material).dispose();
    }
  });
}
function keyOf(m: THREE.Material): string {
  for (const [k, v] of mats) if (v === m) return k;
  return '';
}
