// Strutture nuove con la fisica vera (Rapier): svegliate tutte insieme su un piano, devono restare in piedi.
// Al primo passo il motore sveglia i pezzi che si toccano; il gioco li rimette a dormire (PieceManager),
// ma quando un incantesimo le colpisce si svegliano davvero: una struttura instabile crollerebbe tutta.
// Le tegole sono escluse: scivolano un po' anche sul tetto del cottage originale.
import { describe, expect, it } from 'vitest';
import { PhysicsAdapter } from '../src/adapters/physics/rapier';
import { Rng } from '../src/kernel/rng';
import { COUNTRYSIDE_BUILDERS } from '../src/systems/worldgen/builders/countryside';
import { CITY_BUILDERS } from '../src/systems/worldgen/builders/city';

/** densità come in src/systems/destruction/pieces.ts */
const DENSITY: Record<string, number> = { brick: 1.8, stone: 2.6, wood: 0.7, roof: 1.2, glass: 0.9, hay: 0.3, plaster: 1.5 };
/** un pezzo che si è spostato più di così è caduto (l'assestamento iniziale è di pochi centimetri) */
const FALLEN = 0.6;
/** quota massima di pezzi caduti (tegole escluse): qualche decorazione appoggiata di lato può cadere */
const MAX_FALLEN = 0.06;

describe('strutture nuove: stanno in piedi da sveglie', () => {
  it.each([...COUNTRYSIDE_BUILDERS, ...CITY_BUILDERS].map((b) => [b.id, b] as const))('%s', async (_id, b) => {
    const phys = await PhysicsAdapter.create();
    phys.createBody({ type: 'fixed', shape: { kind: 'box', half: [60, 0.5, 60] }, position: { x: 0, y: -0.5 + 0.005, z: 0 } });
    const pieces = b.build({}, new Rng(7));
    const bodies = pieces.map((d) =>
      phys.createBody({
        type: 'dynamic',
        shape: { kind: 'box', half: [d.size[0] / 2, d.size[1] / 2, d.size[2] / 2] },
        position: { x: d.pos[0], y: d.pos[1] + 0.01, z: d.pos[2] },
        rotation: d.quat ? { x: d.quat[0], y: d.quat[1], z: d.quat[2], w: d.quat[3] } : { x: 0, y: 0, z: 0, w: 1 },
        density: DENSITY[d.kind],
        friction: 0.8,
        restitution: 0.02,
        angularDamping: 0.2,
      }),
    );
    for (let s = 0; s < 150; s++) phys.step(1 / 60);
    let fallen = 0;
    let counted = 0;
    const examples: string[] = [];
    bodies.forEach((bd, i) => {
      const d = pieces[i]!;
      if (d.kind === 'roof') return;
      counted++;
      const t = bd.translation();
      const moved = Math.hypot(t.x - d.pos[0], t.y - d.pos[1] - 0.01, t.z - d.pos[2]);
      if (moved > FALLEN) {
        fallen++;
        if (examples.length < 4) examples.push(`${d.kind} [${d.pos.map((v) => v.toFixed(2))}] → ${moved.toFixed(2)} m`);
      }
    });
    expect(fallen / counted, `${fallen}/${counted} caduti: ${examples.join(' ; ')}`).toBeLessThanOrEqual(MAX_FALLEN);
  }, 60000);
});
