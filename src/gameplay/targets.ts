// Bersagli colpibili dagli incantesimi (i maghi nel duello, in futuro manichini/creature).
// Regola del duello: il danno lo decide il client della VITTIMA (isLocal), quindi un colpo
// su un bersaglio remoto è solo visivo, a meno che il bersaglio sia un bot simulato qui.
import * as THREE from 'three';

export interface Hit {
  castId: string;
  spellId: string;
  casterId: string;
  damage: number;
  knockback: THREE.Vector3;
  slowSeconds: number;
  point: THREE.Vector3;
  /** carica del lancio (0..1): scala le aure dell'incantesimo */
  charge?: number;
  /** colpo perfetto (Scintilla del corpo a corpo) */
  crit?: boolean;
}

export interface Target {
  id: string;
  /** true se questo client è autorevole sul danno di questo bersaglio */
  authoritative: boolean;
  center(out: THREE.Vector3): THREE.Vector3;
  radius: number;
  halfHeight: number;
  /** scudo a bolla attivo (incantesimo Scudo): blocca proiettili, fulmini e danni ad area da ogni lato */
  warded(): boolean;
  /**
   * Scudo direzionale (mano libera): true se blocca un attacco che viaggia lungo `travelDir`
   * (dalla sorgente verso il bersaglio). Facoltativo.
   */
  shieldBlocks?(travelDir: THREE.Vector3): boolean;
  /** un attacco è stato parato dallo scudo direzionale (solo sui bersagli autorevoli) */
  onShieldHit?(hit: Hit, splash: boolean): void;
  /** parata riflessa: true se lo scudo è nella finestra perfetta e un proiettile va rimandato indietro */
  reflects?(): boolean;
  onHit(hit: Hit): void;
  /** spinta continua (campi di forza), solo sui bersagli autorevoli */
  push?(dv: THREE.Vector3): void;
  /** spostamento istantaneo del centro in `center` (Scambio), solo sui bersagli autorevoli */
  teleport?(center: THREE.Vector3): void;
}

const tmp = new THREE.Vector3();
const seg = new THREE.Vector3();
const toC = new THREE.Vector3();
const closest = new THREE.Vector3();
const axisPoint = new THREE.Vector3();

export class TargetRegistry {
  private targets = new Map<string, Target>();
  /** colpi già applicati per (lancio, bersaglio): proiettile + esplosione non contano due volte */
  private applied = new Set<string>();

  add(t: Target): () => void {
    this.targets.set(t.id, t);
    return () => this.targets.delete(t.id);
  }

  clear(): void {
    this.targets.clear();
    this.applied.clear();
  }

  get(id: string): Target | undefined {
    return this.targets.get(id);
  }

  list(): Target[] {
    return [...this.targets.values()];
  }

  /** Primo bersaglio (≠ escluso) intersecato dal segmento a→b allargato di `radius`. */
  segmentHit(a: THREE.Vector3, b: THREE.Vector3, radius: number, excludeId: string): Target | null {
    for (const t of this.targets.values()) {
      if (t.id === excludeId) continue;
      t.center(tmp);
      // distanza segmento–capsula approssimata come segmento–asse verticale campionato
      seg.subVectors(b, a);
      const l2 = seg.lengthSq() || 1e-6;
      const k = THREE.MathUtils.clamp(toC.subVectors(tmp, a).dot(seg) / l2, 0, 1);
      closest.copy(a).addScaledVector(seg, k);
      const dy = THREE.MathUtils.clamp(closest.y - tmp.y, -t.halfHeight, t.halfHeight);
      axisPoint.copy(tmp).setY(tmp.y + dy);
      if (closest.distanceTo(axisPoint) < t.radius + radius) return t;
    }
    return null;
  }

  inRadius(center: THREE.Vector3, r: number, excludeId: string | null): Array<{ target: Target; dist: number }> {
    const out: Array<{ target: Target; dist: number }> = [];
    for (const t of this.targets.values()) {
      if (t.id === excludeId) continue;
      const d = t.center(tmp).distanceTo(center);
      if (d < r + t.radius) out.push({ target: t, dist: d });
    }
    return out;
  }

  /** Applica il colpo solo se questo client è autorevole e il colpo non è già stato contato. */
  apply(t: Target, hit: Hit): boolean {
    if (!this.claim(t, hit)) return false;
    t.onHit(hit);
    return true;
  }

  /**
   * Colpo parato dallo scudo direzionale. Conta come "colpo applicato" per quel lancio:
   * se il proiettile parato poi esplode sullo scudo, l'esplosione non fa danno una seconda volta.
   */
  applyBlocked(t: Target, hit: Hit, splash: boolean): boolean {
    if (!this.claim(t, hit)) return false;
    t.onShieldHit?.(hit, splash);
    return true;
  }

  private claim(t: Target, hit: Hit): boolean {
    if (!t.authoritative || t.id === hit.casterId) return false;
    const key = `${hit.castId}:${t.id}`;
    if (this.applied.has(key)) return false;
    this.applied.add(key);
    if (this.applied.size > 500) this.applied.clear();
    return true;
  }
}
