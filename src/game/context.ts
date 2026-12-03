// Contratti condivisi del gioco: eventi, chiavi dei servizi, contesto passato ai plugin.
import type { EventBus } from '../kernel/events';
import type { GameLoop } from '../kernel/loop';
import type { ServiceRegistry } from '../kernel/services';
import { serviceKey } from '../kernel/services';
import type { Capabilities } from '../kernel/capabilities';
import type { PersistentStore } from '../kernel/storage';
import type { ContentRegistry } from '../kernel/registry';
import type { Settings } from './settings';
import type { SpellDefinition, ThemeDefinition, WorldDefinition, KbmBindings, HandBindings, CreatureDefinition } from '../sdk';
import type { PoseDefinition, SequenceDefinition } from '../systems/gestures/recognizers';

import type { RenderAdapter } from '../adapters/render/renderer';
import type { PhysicsAdapter } from '../adapters/physics/rapier';
import type { AudioEngine } from '../adapters/audio/audio';
import type { InputSystem } from '../systems/input/input';
import type { HandInput } from '../systems/gestures/handInput';
import type { PieceManager } from '../systems/destruction/pieces';
import type { VfxSystem } from '../systems/vfx/vfx';
import type { WorldService } from '../systems/worldgen/world';
import type { PlayerController } from '../systems/player/controller';
import type { SpellSystem } from '../gameplay/spells/runtime';
import type { TargetRegistry } from '../gameplay/targets';
import type { Hud } from '../systems/ui/hud';
import type { RewindSystem } from '../systems/rewind/rewind';
import type { ModeManager } from '../gameplay/modes/modes';
import type { ThemeService } from '../systems/theme';
import type { ShieldSystem } from '../gameplay/shield';
import type { CombatSystem } from '../gameplay/combat';
import type { CreatureSystem } from '../gameplay/creatures/creatures';
import type { CombatEvent, DeniedReason } from '../combat/types';

export type Vec3Tuple = [number, number, number];

export interface GameEvents {
  'spell.selected': { spellId: string };
  'spell.cast': { spellId: string; casterId: string; charge: number; castId?: string; point?: Vec3Tuple | null };
  'spell.impact': { spellId: string; point: Vec3Tuple; radius: number };
  'spell.denied': { spellId: string; reason: DeniedReason | 'mode' | 'disengaged' };
  /** ogni evento del nucleo di combattimento (danno, cura, aure, morte) */
  'combat': CombatEvent;
  'player.damaged': { playerId: string; amount: number; hp: number };
  'hand.engaged': { hand: 'Left' | 'Right' };
  'hand.disengaged': { reason: 'lost' | 'manual' };
  'hand.status': { visible: boolean; confidence: number };
  'theme.changed': { themeId: string };
  'scene.reset': Record<string, never>;
  'mode.changed': { mode: string };
  /** short: una riga da mostrare subito (il testo completo si apre al tocco) */
  'toast': { text: string; kind?: 'info' | 'warn' | 'error'; ms?: number; short?: string };
  'pause.changed': { paused: boolean };
  'debris.burst': { count: number; point: Vec3Tuple };
  'shield.blocked': { perfect: boolean; broke: boolean };
  /** il giocatore ha fatto uno scatto (slide = scivolata in avanti) */
  'player.dash': { slide: boolean };
}

export interface ContentRegistries {
  spells: ContentRegistry<SpellDefinition>;
  themes: ContentRegistry<ThemeDefinition>;
  worlds: ContentRegistry<WorldDefinition>;
  poses: ContentRegistry<PoseDefinition>;
  sequences: ContentRegistry<SequenceDefinition>;
  kbmBindings: ContentRegistry<KbmBindings>;
  handBindings: ContentRegistry<HandBindings>;
  creatures: ContentRegistry<CreatureDefinition>;
  // ── modulo A: nemici (aggiungi qui sotto) ──
  enemies: ContentRegistry<import('../sdk').EnemyProfile>;

  // ── modulo B: santuario (aggiungi qui sotto) ──

  // ── modulo C: corpo a corpo (aggiungi qui sotto) ──
  weapons: ContentRegistry<import('../sdk').WeaponDefinition>;

  // ── modulo D: segni e classi (aggiungi qui sotto) ──
  classes: ContentRegistry<PlayerClassDefinition>;
  vows: ContentRegistry<import('../sdk').VowDefinition>;
}

export interface GameContext {
  services: ServiceRegistry;
  events: EventBus<GameEvents>;
  loop: GameLoop;
  content: ContentRegistries;
  caps: Capabilities;
  settings: PersistentStore<Settings>;
  /** contenitore DOM del canvas */
  viewport: HTMLElement;
  /** contenitore DOM dell'interfaccia */
  uiRoot: HTMLElement;
}

export const S = {
  render: serviceKey<RenderAdapter>('render'),
  physics: serviceKey<PhysicsAdapter>('physics'),
  audio: serviceKey<AudioEngine>('audio'),
  input: serviceKey<InputSystem>('input'),
  hands: serviceKey<HandInput>('hands'),
  body: serviceKey<import('../systems/body/bodyInput').BodyInput>('body'),
  pieces: serviceKey<PieceManager>('pieces'),
  vfx: serviceKey<VfxSystem>('vfx'),
  world: serviceKey<WorldService>('world'),
  player: serviceKey<PlayerController>('player'),
  spells: serviceKey<SpellSystem>('spells'),
  targets: serviceKey<TargetRegistry>('targets'),
  hud: serviceKey<Hud>('hud'),
  rewind: serviceKey<RewindSystem>('rewind'),
  modes: serviceKey<ModeManager>('modes'),
  theme: serviceKey<ThemeService>('theme'),
  shield: serviceKey<ShieldSystem>('shield'),
  combat: serviceKey<CombatSystem>('combat'),
  creatures: serviceKey<CreatureSystem>('creatures'),
  // ── modulo A: nemici (aggiungi qui sotto) ──
  enemies: serviceKey<import('../gameplay/enemies/enemies').EnemySystem>('enemies'),

  // ── modulo B: santuario (aggiungi qui sotto) ──
  domains: serviceKey<import('../gameplay/domain/domains').DomainSystem>('domains'),

  // ── modulo C: corpo a corpo (aggiungi qui sotto) ──
  melee: serviceKey<import('../gameplay/melee/melee').MeleeSystem>('melee'),

  // ── modulo D: segni e classi (aggiungi qui sotto) ──
  chant: serviceKey<ChantSystem>('chant'),
  breath: serviceKey<BreathSystem>('breath'),
  vows: serviceKey<VowSystem>('vows'),
  classes: serviceKey<ClassSystem>('classes'),
  grimoire: serviceKey<GrimoireSystem>('grimoire'),
} as const;
// ── modulo D: segni e classi (tipi) ──
import type { PlayerClassDefinition } from '../sdk';
import type { ChantSystem } from '../gameplay/chant/chant';
import type { BreathSystem } from '../gameplay/breath/breath';
import type { VowSystem } from '../gameplay/vows/vows';
import type { ClassSystem } from '../gameplay/classes/classes';
import type { GrimoireSystem } from '../gameplay/grimoire/grimoire';
