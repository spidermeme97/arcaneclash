// Modalità sandbox (prato distruttibile) e modalità menu (camera che gira attorno al prato).
import * as THREE from 'three';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { GameMode } from './modes';
import type { FrameContext } from '../../kernel/loop';

export function ensureWorld(game: GameContext, id: string): void {
  const world = game.services.get(S.world);
  if (world.def?.id === id) return;
  world.build(game.content.worlds.require(id));
  game.services.get(S.rewind).clear();
  const theme = game.services.get(S.theme).current;
  if (theme) game.services.get(S.theme).apply(theme.id);
}

export class MenuMode implements GameMode {
  readonly id = 'menu';
  private t = 0;

  constructor(private game: GameContext) {}

  enter(): void {
    ensureWorld(this.game, 'meadow');
    const s = this.game.services;
    s.get(S.player).despawn();
    s.get(S.hud).show(false);
    s.get(S.input).gameplayEnabled = false;
  }

  update(ctx: FrameContext): void {
    this.t += ctx.realDt;
    const cam = this.game.services.get(S.render).camera;
    const a = this.t * 0.05 + 0.6;
    const r = 34;
    cam.position.set(Math.sin(a) * r, 10 + Math.sin(this.t * 0.2) * 1.5, Math.cos(a) * r - 10);
    cam.lookAt(new THREE.Vector3(0, 3, -12));
  }

  exit(): void {
    this.game.services.get(S.input).gameplayEnabled = true;
  }
}

export class SandboxMode implements GameMode {
  readonly id = 'sandbox';

  constructor(private game: GameContext) {}

  enter(params?: unknown): void {
    const wanted = (params as { world?: string } | undefined)?.world;
    ensureWorld(this.game, wanted && this.game.content.worlds.get(wanted) ? wanted : 'meadow');
    const s = this.game.services;
    const world = s.get(S.world);
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    s.get(S.targets).clear();
    spells.clear();
    spells.mode = 'sandbox';
    spells.casterId = 'local';
    spells.enabled = true;
    if (!spells.selected) spells.selected = spells.available()[0]?.id ?? null;
    if (world.def) s.get(S.creatures).spawnFor(world.def);
    const a = world.anchors[0]!;
    player.spawn(a.position, a.yaw);
    player.canMove = true;
    s.get(S.hud).show(true);
    // maghi nemici (modulo A): secondo l'impostazione "Nemici"; con "nessuno" la sandbox resta com'è
    s.get(S.enemies).enterSandbox();
  }

  update(ctx: FrameContext): void {
    const s = this.game.services;
    const player = s.get(S.player);
    const world = s.get(S.world);
    for (const e of s.get(S.input).frame.events) {
      if (e.type === 'reset') this.resetScene();
      else if (e.type === 'teleport') {
        player.teleport(world.anchors);
        s.get(S.audio).play('magic');
      } else if (e.type === 'view') player.toggleView();
    }
    if (player.fellOut) player.teleport(world.anchors, 0);
    void ctx;
  }

  resetScene(): void {
    const s = this.game.services;
    s.get(S.spells).clear();
    s.get(S.vfx).clear();
    s.get(S.rewind).clear();
    s.get(S.world).resetScene();
    s.get(S.creatures).resetAll();
    s.get(S.enemies).resetAll();
    s.get(S.audio).play('rewind');
  }

  exit(): void {
    const s = this.game.services;
    s.get(S.spells).clear();
    s.get(S.creatures).clear();
    s.get(S.enemies).exitSandbox();
    s.get(S.player).despawn();
  }
}
