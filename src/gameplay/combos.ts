// Combo di elementi: ricorda gli ultimi lanci (incantesimo, punto, tempo) e riconosce le coppie
// "prima X, poi Y sullo stesso punto". Logica pura, senza grafica: facile da testare.
// Le regole vengono dagli incantesimi con il campo `combo` (content/combos/*.ts).

export interface ComboRule {
  /** id dell'incantesimo-combo da lanciare */
  id: string;
  first: string;
  then: string;
  windowS: number;
  radius: number;
}

interface Recent {
  spellId: string;
  x: number;
  y: number;
  z: number;
  t: number;
  used: boolean;
}

const MAX_RECENT = 8;

export class ComboTracker {
  private recent: Recent[] = [];

  /**
   * Registra un lancio. Se completa una combo ritorna la regola (e "consuma" il lancio che l'ha aperta,
   * così la stessa coppia non scatta due volte), altrimenti null.
   */
  record(spellId: string, p: { x: number; y: number; z: number }, t: number, rules: readonly ComboRule[]): ComboRule | null {
    let hit: ComboRule | null = null;
    for (const rule of rules) {
      if (rule.then !== spellId) continue;
      // il lancio di apertura più recente che sta nel tempo e nel raggio
      for (let i = this.recent.length - 1; i >= 0; i--) {
        const r = this.recent[i]!;
        if (r.used || r.spellId !== rule.first || t - r.t > rule.windowS) continue;
        const dx = r.x - p.x;
        const dy = r.y - p.y;
        const dz = r.z - p.z;
        if (dx * dx + dy * dy + dz * dz > rule.radius * rule.radius) continue;
        r.used = true;
        hit = rule;
        break;
      }
      if (hit) break;
    }
    // lancio di chiusura di una combo: non apre altre combo
    this.recent.push({ spellId, x: p.x, y: p.y, z: p.z, t, used: !!hit });
    if (this.recent.length > MAX_RECENT) this.recent.shift();
    return hit;
  }

  /**
   * `spellId` chiuderebbe ora una combo? (c'è un lancio di apertura recente, non ancora usato).
   * Serve al HUD per illuminare il secondo incantesimo: insegna le combo senza testo.
   */
  primes(spellId: string, t: number, rules: readonly ComboRule[]): boolean {
    for (const rule of rules) {
      if (rule.then !== spellId) continue;
      for (let i = this.recent.length - 1; i >= 0; i--) {
        const r = this.recent[i]!;
        if (!r.used && r.spellId === rule.first && t - r.t <= rule.windowS) return true;
      }
    }
    return false;
  }

  reset(): void {
    this.recent.length = 0;
  }
}
