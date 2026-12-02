// Un mago remoto nel tutti contro tutti: avatar, scudo, stato ricevuto col suo 'ps' e bersaglio colpibile.
import * as THREE from 'three';
import type { MaterialLibrary } from '../../../adapters/render/materials';
import type { AuraView } from '../../../systems/ui/hud';
import { ShieldModel } from '../../../systems/player/shieldModel';
import { coneBlocks, DEFAULT_SHIELD } from '../../shield';
import { RemoteAvatar } from '../duel/remoteAvatar';
import type { GamePayload } from '../../../net/protocol';
import type { TargetRegistry } from '../../targets';

/** colori della tunica per posto: ogni mago si riconosce a colpo d'occhio */
export const SEAT_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#7a2d2d', '#e0c46a'],
  ['#2d4f7a', '#bfe3ff'],
  ['#2f6b3a', '#d8f0a0'],
  ['#6b2f7a', '#f0c0ff'],
  ['#7a5a2d', '#fff0b0'],
  ['#2d6f70', '#b0fff4'],
  ['#444444', '#ffffff'],
  ['#8a4a14', '#ffd0a0'],
];

type PlayerState = Extract<GamePayload, { k: 'ps' }>;

export class RemoteMage {
  readonly avatar: RemoteAvatar;
  readonly shield: ShieldModel;
  readonly id: string;
  name: string;
  mana: number | null = null;
  auras: AuraView[] = [];
  private shieldUp = false;
  private shieldWide = false;
  private shieldDir = new THREE.Vector3(0, 0, -1);
  private offTarget: (() => void) | null = null;
  private visible = true;
  private tmp = new THREE.Vector3();

  constructor(readonly seat: number, materials: MaterialLibrary, private scene: THREE.Scene, name: string) {
    const [robe, trim] = SEAT_COLORS[seat % SEAT_COLORS.length]!;
    this.avatar = new RemoteAvatar(materials, scene, robe, trim);
    this.shield = new ShieldModel('#ffb08a', 0.75);
    scene.add(this.shield.mesh);
    this.id = `p${seat}`;
    this.name = name;
  }

  applyState(p: PlayerState): void {
    this.avatar.push(p.p, p.yaw, p.ch);
    this.mana = p.mn ?? null;
    this.auras = (p.au ?? []).map(([id, kind, stacks, remaining]) => ({ id, kind, stacks, remaining, duration: remaining }));
    this.avatar.warded = p.w;
    this.shieldUp = !!p.sd;
    this.shieldWide = !!p.sd && !!p.sw;
    if (p.sd) this.shieldDir.set(p.sd[0], p.sd[1], p.sd[2]).normalize();
  }

  /** In gioco = visibile e colpibile; fuori (caduto o spettatore) = nascosto e trasparente ai colpi. */
  setInPlay(on: boolean, targets: TargetRegistry, warded: (id: string) => boolean): void {
    if (on === this.visible && (!on || this.offTarget)) return;
    this.visible = on;
    this.avatar.model.group.visible = on;
    this.shield.mesh.visible = on;
    this.offTarget?.();
    this.offTarget = null;
    if (!on) return;
    // il danno lo decide la vittima: qui il colpo è solo visivo
    this.offTarget = targets.add({
      id: this.id,
      authoritative: false,
      radius: 0.45,
      halfHeight: 0.9,
      center: (out) => this.avatar.center(out),
      warded: () => warded(this.id) || this.avatar.warded,
      shieldBlocks: (v) => this.shieldUp && coneBlocks(this.shieldDir, v, this.shieldWide ? DEFAULT_SHIELD.wideConeCos : DEFAULT_SHIELD.coneCos),
      onHit: () => {},
    });
  }

  get inPlay(): boolean {
    return this.visible;
  }

  update(dt: number): void {
    this.avatar.update(dt);
    const rs = this.shield;
    rs.setRaised(this.shieldUp && this.visible);
    rs.setSize(this.shieldWide ? 1.75 : 1);
    const c = this.avatar.center(this.tmp);
    rs.mesh.position.copy(c).addScaledVector(this.shieldDir, 0.75);
    rs.mesh.lookAt(this.tmp.copy(rs.mesh.position).add(this.shieldDir));
    rs.update(dt);
  }

  dispose(): void {
    this.offTarget?.();
    this.offTarget = null;
    this.avatar.dispose(this.scene);
    this.scene.remove(this.shield.mesh);
    this.shield.dispose();
  }
}
