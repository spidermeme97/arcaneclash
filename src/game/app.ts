// Composizione dell'applicazione: registra i plugin, collega UI e modalità, gestisce pausa,
// impostazioni e attivazione delle mani. È l'unico posto che "conosce tutti".
import { EventBus } from '../kernel/events';
import { GameLoop, type FrameContext } from '../kernel/loop';
import { ServiceRegistry } from '../kernel/services';
import { PluginManager, definePlugin, type Plugin } from '../kernel/plugins';
import { ContentRegistry } from '../kernel/registry';
import { detectCapabilities } from '../kernel/capabilities';
import { log } from '../kernel/log';
import {
  creatureSchema,
  handBindingsSchema,
  kbmBindingsSchema,
  spellSchema,
  themeSchema,
  worldSchema,
  type CreatureDefinition,
  type EffectSpec,
  type HandBindings,
  type KbmBindings,
  type SpellDefinition,
  type ThemeDefinition,
  type WorldDefinition,
} from '../sdk';
import { S, type ContentRegistries, type GameContext, type GameEvents } from './context';
import { createSettingsStore, QUALITY, type Settings } from './settings';

import { props } from '../adapters/render/props';
import { RenderAdapter } from '../adapters/render/renderer';
import { MaterialLibrary } from '../adapters/render/materials';
import { PhysicsAdapter } from '../adapters/physics/rapier';
import { AudioEngine } from '../adapters/audio/audio';
import { ReplayHandSource, type RecordedSession } from '../adapters/handtracking/replay';
import { HandSourceFailure } from '../adapters/handtracking/source';
import { KeyboardMouseDevice } from '../systems/input/keyboardMouse';
import { InputSystem } from '../systems/input/input';
import { TouchDevice } from '../systems/input/touch';
import { avatars } from '../gameplay/modes/duel/gltfAvatar';
import { HandInput } from '../systems/gestures/handInput';
import { BodyInput } from '../systems/body/bodyInput';
import { runCalibration } from '../systems/gestures/calibration';
import { DEFAULT_CALIBRATION, type Calibration } from '../systems/gestures/features';
import { HandRecorder } from '../systems/gestures/recorder';
import { cameraKey, withCalibration, withObservations } from '../systems/gestures/profiles';
import { LOW_LIGHT } from '../adapters/handtracking/lowLight';
import type { PoseDefinition, SequenceDefinition } from '../systems/gestures/recognizers';
import { PieceManager } from '../systems/destruction/pieces';
import { WorldService } from '../systems/worldgen/world';
import { BUILDERS } from '../systems/worldgen/builders/structures';
import { VfxSystem } from '../systems/vfx/vfx';
import { PlayerController } from '../systems/player/controller';
import { RewindSystem } from '../systems/rewind/rewind';
import { ThemeService } from '../systems/theme';
import { Hud } from '../systems/ui/hud';
import { Screens, type SandboxPlace, type UiActions } from '../systems/ui/screens';
import { DebugPanel } from '../systems/ui/debug';
import { setLanguage, t, loc, type I18nKey } from '../systems/ui/i18n';
import { EffectRegistry } from '../gameplay/effects/registry';
import { ALL_PRIMITIVES } from '../gameplay/effects/primitives';
import { ARCANA_PRIMITIVES } from '../gameplay/effects/arcana';
import { SpellSystem } from '../gameplay/spells/runtime';
import { TargetRegistry } from '../gameplay/targets';
import { RIPOSTE_WINDOW_S, ShieldSystem } from '../gameplay/shield';
import { CombatSystem } from '../gameplay/combat';
import { CreatureSystem } from '../gameplay/creatures/creatures';
import { DomainSystem } from '../gameplay/domain/domains';
import { CHARGE_PUSHBACK, PUSHBACK_MIN_DAMAGE } from '../combat/rules';
import { HitEmphasis } from '../systems/ui/vitals';
import * as THREE from 'three';
import { ModeManager } from '../gameplay/modes/modes';
import { MenuMode, SandboxMode } from '../gameplay/modes/sandbox';
import { TrainingMode } from '../gameplay/modes/training/training';
import { DuelMode } from '../gameplay/modes/duel/duel';
import { FfaMode } from '../gameplay/modes/ffa/ffa';
import { registerAll } from '../../content/index';
// modulo A: nemici
import { enemyProfileSchema, type EnemyProfile } from '../sdk';
import { EnemySystem } from '../gameplay/enemies/enemies';
// modulo C: corpo a corpo
import { MeleeSystem } from '../gameplay/melee/melee';
import { weaponSchema, type WeaponDefinition } from '../sdk';

export class App implements UiActions {
  readonly game: GameContext;
  private plugins = new PluginManager<GameContext>();
  private effects = new EffectRegistry();
  private materials = new MaterialLibrary();
  private screens: Screens;
  private debug: DebugPanel | null = null;
  private recorder = new HandRecorder();
  private calibAbort: AbortController | null = null;
  private engagedAt = 0;
  /** secondi di fila con poca luce o webcam lenta (avviso una volta per sessione) */
  private lowLightFor = 0;
  private lowLightWarned = false;
  /** calibrazioni fatte in questa sessione */
  private calibrationCount = 0;
  private statsAcc = 0;
  private fps = 60;
  /** comandi touch (telefono/tablet) */
  private touch: TouchDevice | null = null;

  constructor(private root: HTMLElement) {
    const viewport = document.createElement('div');
    viewport.id = 'viewport';
    const uiRoot = document.createElement('div');
    uiRoot.id = 'ui';
    root.append(viewport, uiRoot);

    // primo avvio su telefono: qualità bassa (la risoluzione dinamica poi si adatta da sola)
    let firstRun = true;
    try {
      firstRun = localStorage.getItem('manomagia.settings') === null;
    } catch {
      /* storage non disponibile */
    }
    const settings = createSettingsStore();
    if (firstRun && matchMedia('(pointer: coarse)').matches) settings.set({ quality: 'low' });
    setLanguage(settings.get().language);
    const effects = this.effects;
    const content: ContentRegistries = {
      spells: new ContentRegistry<SpellDefinition>('incantesimo', spellSchema as never, (s) => effects.validate(s.effects as EffectSpec[])),
      themes: new ContentRegistry<ThemeDefinition>('tema', themeSchema),
      worlds: new ContentRegistry<WorldDefinition>('mondo', worldSchema as never),
      poses: new ContentRegistry<PoseDefinition>('posa'),
      sequences: new ContentRegistry<SequenceDefinition>('sequenza'),
      kbmBindings: new ContentRegistry<KbmBindings>('tasti', kbmBindingsSchema),
      handBindings: new ContentRegistry<HandBindings>('gesti', handBindingsSchema as never),
      creatures: new ContentRegistry<CreatureDefinition>('creatura', creatureSchema as never),
      // ── modulo A: nemici (aggiungi qui sotto) ──
      enemies: new ContentRegistry<EnemyProfile>('nemico', enemyProfileSchema as never),

      // ── modulo B: santuario (aggiungi qui sotto) ──

      // ── modulo C: corpo a corpo (aggiungi qui sotto) ──
      weapons: new ContentRegistry<WeaponDefinition>('arma', weaponSchema as never),

      // ── modulo D: segni e classi (aggiungi qui sotto) ──
      classes: new ContentRegistry<PlayerClassDefinition>('classe', playerClassSchema as never),
      vows: new ContentRegistry<VowDefinition>('patto', vowSchema as never),
    };
    globalThis.__manomagiaRegistries = content;

    this.game = {
      services: new ServiceRegistry(),
      events: new EventBus<GameEvents>(),
      loop: new GameLoop({ fixedDt: 1 / 60, maxSubSteps: 4 }),
      content,
      caps: detectCapabilities(),
      settings,
      viewport,
      uiRoot,
    };
    this.screens = new Screens(uiRoot, this, () => settings.get(), () => content.themes.list());
  }

  // ───────────────────────────── avvio ─────────────────────────────
  async boot(): Promise<void> {
    const g = this.game;
    this.screens.loading(0, t('loading'));
    if (!g.caps.webgl2) {
      this.screens.error(t('err.webgl'));
      return;
    }
    if (!g.caps.hardwareAcceleration) {
      const go = await new Promise<boolean>((res) => this.screens.error(t('err.hwaccel'), { label: t('err.tryAnyway'), fn: () => res(true) }));
      if (go) g.settings.set({ quality: 'low' });
    }
    try {
      await this.plugins.setupAll(this.corePlugins(), g, (id, i, n) => this.screens.loading((i + 1) / n, `${t('loading')} (${id})`));
    } catch (err) {
      log.error('app', 'avvio fallito', err);
      this.screens.error(`${String(err)}`);
      return;
    }
    for (const issue of [...g.content.spells.issues, ...g.content.themes.issues, ...g.content.worlds.issues]) {
      g.events.emit('toast', { text: `Contenuto non valido: ${issue.id}`, kind: 'error', ms: 6000 });
    }
    this.applySettings(g.settings.get(), null);
    await g.services.get(S.modes).switch('menu');
    g.loop.start();
    const duelCode = new URLSearchParams(location.search).get('duel');
    if (duelCode) this.screens.duelMenu(duelCode.toUpperCase());
    const ffaCode = new URLSearchParams(location.search).get('ffa');
    if (ffaCode && !duelCode) this.screens.duelMenu('', ffaCode.toUpperCase());
    else this.screens.menu();
    // esposto per debug da console
    (globalThis as Record<string, unknown>).manomagia = this;
  }

  private corePlugins(): Plugin<GameContext>[] {
    const app = this;
    const q = () => QUALITY[this.game.settings.get().quality];
    return [
      definePlugin<GameContext>({
        id: 'render',
        setup: async (ctx) => {
          ctx.services.register(S.render, new RenderAdapter(ctx.viewport, q()));
          // modelli 3D di decoro (CC0): se mancano il mondo resta procedurale
          await Promise.all([
            props.load(`${import.meta.env.BASE_URL}${(import.meta.env.VITE_PROPS_FILE as string | undefined) ?? 'props/nature.glb'}`),
            // rivale e nemici animati (CC0); se manca restano i maghi procedurali
            avatars.load(`${import.meta.env.BASE_URL}avatars/mage.glb`),
          ]);
        },
      }),
      definePlugin<GameContext>({
        id: 'physics',
        setup: async (ctx) => {
          ctx.services.register(S.physics, await PhysicsAdapter.create());
        },
      }),
      definePlugin<GameContext>({ id: 'audio', setup: (ctx) => void ctx.services.register(S.audio, new AudioEngine()) }),
      definePlugin<GameContext>({
        id: 'vfx',
        dependsOn: ['render'],
        setup: (ctx) => {
          const render = ctx.services.get(S.render);
          const vfx = ctx.services.register(S.vfx, new VfxSystem(render.camera, q().particles));
          render.scene.add(vfx.group);
        },
      }),
      definePlugin<GameContext>({
        id: 'pieces',
        dependsOn: ['render', 'physics'],
        setup: (ctx) => {
          const pieces = ctx.services.register(S.pieces, new PieceManager(ctx.services.get(S.physics), app.materials, 4200));
          ctx.services.get(S.render).scene.add(pieces.mesh);
        },
      }),
      definePlugin<GameContext>({
        id: 'world',
        dependsOn: ['pieces'],
        setup: (ctx) => {
          const world = ctx.services.register(S.world, new WorldService(ctx.services.get(S.render), ctx.services.get(S.physics), app.materials, ctx.services.get(S.pieces)));
          for (const b of BUILDERS) world.registerBuilder(b);
        },
      }),
      definePlugin<GameContext>({ id: 'targets', setup: (ctx) => void ctx.services.register(S.targets, new TargetRegistry()) }),
      definePlugin<GameContext>({ id: 'shield', setup: (ctx) => void ctx.services.register(S.shield, new ShieldSystem()) }),
      definePlugin<GameContext>({ id: 'combat', setup: (ctx) => void ctx.services.register(S.combat, new CombatSystem(ctx)) }),
      definePlugin<GameContext>({ id: 'rewind', dependsOn: ['pieces'], setup: (ctx) => void ctx.services.register(S.rewind, new RewindSystem(ctx.services.get(S.pieces))) }),
      definePlugin<GameContext>({
        id: 'content',
        dependsOn: ['world'],
        setup: (ctx) => {
          for (const p of [...ALL_PRIMITIVES, ...ARCANA_PRIMITIVES]) app.effects.register(p as never);
          // i mondi devono usare builder esistenti
          ctx.content.worlds.extraCheck = (w) => {
            const world = ctx.services.get(S.world);
            const missing = w.structures.find((s) => !world.hasBuilder(s.builder));
            return missing ? `builder "${missing.builder}" inesistente` : null;
          };
          registerAll(ctx.content);
          log.info('content', `${ctx.content.spells.list().length} incantesimi, ${ctx.content.themes.list().length} temi, ${ctx.content.worlds.list().length} mondi`);
        },
      }),
      definePlugin<GameContext>({
        id: 'input',
        dependsOn: ['render', 'content'],
        setup: (ctx) => {
          const bindings = ctx.content.kbmBindings.list()[0];
          if (!bindings) throw new Error('nessuna associazione tasti');
          const kbm = new KeyboardMouseDevice(ctx.services.get(S.render).canvas, bindings, () => app.onPointerLockLost());
          const input = ctx.services.register(S.input, new InputSystem(kbm));
          // comandi touch: stessi intenti di tastiera e mouse, visibili solo in partita
          const touch = new TouchDevice(ctx.uiRoot, () => input.kbm.active, ctx.caps.touchOnly);
          touch.onToggle = () => app.applyPointerLock();
          input.addDevice(touch);
          app.touch = touch;
          ctx.loop.add(input);
        },
      }),
      definePlugin<GameContext>({
        id: 'player',
        dependsOn: ['input', 'physics'],
        setup: (ctx) => {
          ctx.services.register(S.player, new PlayerController(ctx.services.get(S.render), ctx.services.get(S.physics), app.materials, ctx.services.get(S.input)));
        },
      }),
      definePlugin<GameContext>({
        id: 'spells',
        dependsOn: ['content', 'player', 'targets', 'combat'],
        setup: (ctx) => void ctx.services.register(S.spells, new SpellSystem(ctx, app.effects)),
      }),
      definePlugin<GameContext>({
        id: 'theme',
        dependsOn: ['world', 'player', 'vfx'],
        setup: (ctx) => void ctx.services.register(S.theme, new ThemeService(ctx, app.materials)),
      }),
      definePlugin<GameContext>({
        id: 'hud',
        setup: (ctx) => {
          const hud = ctx.services.register(S.hud, new Hud(ctx.uiRoot));
          // pulsante in alto a sinistra: apre la pausa (comodo col telefono e giocando con le mani)
          hud.onMenu = () => {
            if (!app.screens.active && ctx.services.get(S.modes).current?.id !== 'menu') app.pause();
          };
          hud.onQuit = () => {
            hud.matchEnd(null);
            void app.quitToMenu();
          };
          ctx.events.on('toast', (e) => hud.toast(e.text, e.kind, e.ms, e.short));
        },
      }),
      definePlugin<GameContext>({
        id: 'hands',
        dependsOn: ['input', 'content'],
        optional: true,
        setup: (ctx) => {
          const binding = ctx.content.handBindings.list()[0];
          if (!binding) throw new Error('nessuna associazione gesti');
          const hands = ctx.services.register(
            S.hands,
            new HandInput(ctx.events, binding, () => ctx.content.poses.list(), () => ctx.content.sequences.list()),
          );
          const s = ctx.settings.get();
          hands.dominant = s.dominantHand;
          hands.offHandMode = s.offHandMode;
          if (s.calibration) hands.calibration = { ...s.calibration };
          ctx.services.get(S.input).addDevice(hands);
          // testa e braccia (prova): dispositivo a parte, dopo le mani (può togliere i gesti delle mani mentre si corre)
          const body = ctx.services.register(S.body, new BodyInput());
          ctx.services.get(S.input).addDevice(body);
          // corsa anche dai polsi visti dalle mani (quando il corpo non entra nell'inquadratura)
          body.handWrists = (l, r) => {
            const put = (side: 'Right' | 'Left', o: { x: number; y: number; ok: boolean }) => {
              const v = hands.view(hands.dominant === side ? 'main' : 'off');
              const img = v.obs?.image;
              o.ok = !!img;
              if (img) {
                o.x = img[0]!;
                o.y = img[1]!;
              }
            };
            put('Left', l);
            put('Right', r);
          };
          ctx.events.on('hand.engaged', () => {
            app.engagedAt = performance.now();
            ctx.services.get(S.audio).play('engage');
          });
        },
      }),
      definePlugin<GameContext>({
        id: 'modes',
        dependsOn: ['spells', 'theme', 'hud', 'rewind', 'shield', 'combat'],
        setup: (ctx) => {
          ctx.services.register(S.creatures, new CreatureSystem(ctx));
          // ── modulo A: nemici (aggiungi qui sotto) ──
          ctx.services.register(S.enemies, new EnemySystem(ctx, app.materials));

          // ── modulo B: santuario (aggiungi qui sotto) ──
          ctx.services.register(S.domains, new DomainSystem(ctx));

          // ── modulo C: corpo a corpo (aggiungi qui sotto) ──
          ctx.services.register(S.melee, new MeleeSystem(ctx));

          // ── modulo D: segni e classi (aggiungi qui sotto) ──
          ctx.services.register(S.chant, new ChantSystem(ctx));
          ctx.services.register(S.breath, new BreathSystem(ctx));
          ctx.services.register(S.vows, new VowSystem(ctx));
          app.screens.vowChoices = () => vowChoices(ctx.content.vows.list());
          ctx.services.register(S.classes, new ClassSystem(ctx));
          app.screens.classChoices = () => classChoices(ctx.content.classes.list());
          // grimorio: magie scelte prima della partita (sandbox e duello)
          const grimoire = ctx.services.register(S.grimoire, new GrimoireSystem(ctx));
          app.screens.grimoire = {
            pool: () => grimoireChoices(ctx.content.spells.list()),
            presets: () => grimoire.presets(),
            current: () => grimoire.resolve(ctx.settings.get().grimoire),
          };
          const modes = ctx.services.register(S.modes, new ModeManager((id) => ctx.events.emit('mode.changed', { mode: id })));
          modes.register(new MenuMode(ctx));
          modes.register(new SandboxMode(ctx));
          modes.register(new TrainingMode(ctx));
          modes.register(
            new DuelMode(ctx, app.materials, {
              waiting: (text, extra) => {
                ctx.services.get(S.hud).message(text, 600000);
                if (extra) ctx.events.emit('toast', { text: t('duel.share', { link: extra }), ms: 15000 });
              },
              ready: () => ctx.services.get(S.hud).message('', 1),
              failed: (text) => {
                app.screens.error(text, undefined, () => app.quitToMenu(() => app.screens.duelMenu()));
                ctx.services.get(S.input).kbm.active = false;
                ctx.services.get(S.input).kbm.releaseLock();
              },
            }),
          );
          modes.register(
            new FfaMode(ctx, app.materials, {
              waiting: (text, extra) => {
                ctx.services.get(S.hud).message(text, 600000);
                if (extra) ctx.events.emit('toast', { text: t('duel.share', { link: extra }), ms: 15000 });
              },
              ready: () => ctx.services.get(S.hud).message('', 1),
              failed: (text) => {
                app.screens.error(text, undefined, () => app.quitToMenu(() => app.screens.duelMenu()));
                ctx.services.get(S.input).kbm.active = false;
                ctx.services.get(S.input).kbm.releaseLock();
              },
            }),
          );
          ctx.loop.add(modes);
          app.registerSystems();
        },
      }),
    ];
  }

  /** Sistemi del ciclo di gioco, in ordine di fase. */
  private registerSystems(): void {
    const g = this.game;
    const s = g.services;
    const loop = g.loop;
    const render = s.get(S.render);
    const physics = s.get(S.physics);
    const pieces = s.get(S.pieces);
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    const vfx = s.get(S.vfx);
    const world = s.get(S.world);
    const audio = s.get(S.audio);
    const rewind = s.get(S.rewind);
    const input = s.get(S.input);
    const hud = s.get(S.hud);
    const shield = s.get(S.shield);
    const combat = s.get(S.combat);
    // il movimento del giocatore segue le aure del suo combattente (rallentato, congelato, stordito)
    player.speedScale = () => combat.moveSpeed(spells.casterId);
    g.events.on('combat', (e) => {
      if (e.targetId !== spells.casterId) return;
      // colpito mentre carichi: la carica torna un po' indietro (pushback dei MMO classici)
      if (e.type === 'damage' && !e.periodic && e.amount >= PUSHBACK_MIN_DAMAGE) spells.pushback(CHARGE_PUSHBACK);
      // stordito o silenziato: cariche e canali si interrompono
      if (e.type === 'aura.applied' && !e.refreshed && (e.kind === 'stun' || e.kind === 'silence')) {
        spells.interrupt();
        player.addTrauma(0.3);
      }
    });
    this.wireCombatText();
    const facing = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const bashAt = new THREE.Vector3();
    const firePos = new THREE.Vector3();
    let fireAcc = 0;
    let fireBudget = 0;
    const emitFire = (x: number, y: number, z: number): boolean => {
      if (fireBudget-- <= 0) return false;
      firePos.set(x + (Math.random() - 0.5) * 0.3, y + 0.15, z + (Math.random() - 0.5) * 0.3);
      vfx.burst('fire-trail', firePos);
      if (Math.random() < 0.25) vfx.burst('smoke', firePos, { count: 0.3 });
      return true;
    };

    // scudo: spinta all'alzata ("colpo di scudo") e rottura
    shield.onBash = () => {
      if (!player.spawned) return;
      bashAt.copy(player.center(bashAt)).addScaledVector(shield.facing, 1.3);
      pieces.explode(bashAt, 1.6, 3.2, 0.15, 0);
      audio.play('ward', { position: bashAt, volume: 0.5 });
    };
    const trailAt = new THREE.Vector3();
    // scatto e scivolata: soffio d'aria e polvere ai piedi
    const dashAt = new THREE.Vector3();
    player.onDash = (slide) => {
      dashAt.copy(player.position);
      audio.play('dash', { position: dashAt, volume: 0.8, pitch: slide ? 0.8 : 1.15 });
      vfx.burst('dust', dashAt, { count: slide ? 1.4 : 0.9 });
      g.events.emit('player.dash', { slide });
    };
    shield.onBreak = () => {
      audio.play('crack', { volume: 0.7 });
      vfx.burst('ward-hit', player.castOrigin('off', bashAt), { count: 2 });
      player.addTrauma(0.3);
      g.events.emit('toast', { text: t('shield.broken'), kind: 'warn', ms: 1200 });
    };
    spells.onDenied = (_hand, spellId, reason) => hud.denied(spellId, reason);
    // parata perfetta → per un attimo il prossimo lancio parte a piena potenza (contrattacco)
    g.events.on('shield.blocked', (e) => {
      if (e.perfect) spells.grantRiposte(RIPOSTE_WINDOW_S);
    });
    spells.onCombo = (spell) => {
      hud.message(`${t('combo.prefix')} ${loc(spell.name)}!`, 900);
      audio.play('ui-confirm', { volume: 0.7, pitch: 0.8 });
    };
    spells.onGestureFailed = (gestureId) => {
      if (gestureId.startsWith('rune')) hud.message(t('rune.failed'), 700);
    };
    spells.onGesture = (gestureId) => {
      hud.message(t(`gesture.${gestureId}` as I18nKey), 600);
    };
    spells.onRiposte = () => {
      hud.message(t('shield.riposte'), 700);
      audio.play('ward', { volume: 0.8, pitch: 1.4 });
    };

    loop.add({ id: 'app-events', phase: 'gameplay', order: 0, update: () => this.handleGlobalEvents() });
    loop.add({ id: 'spells-input', phase: 'gameplay', order: 10, update: () => { if (player.spawned && input.gameplayEnabled) spells.handleInput(input.frame); } });
    loop.add({ id: 'player', phase: 'gameplay', order: 20, fixedUpdate: (c) => player.fixedUpdate(c.dt) });
    loop.add({
      id: 'shield',
      phase: 'gameplay',
      order: 25,
      fixedUpdate: (c) => {
        const f = input.frame;
        const want = player.spawned && input.gameplayEnabled && f.shield;
        shield.fixedUpdate(c.dt, want, want ? player.screenDir(f.shieldAim, facing) : null, f.shieldMain && f.shieldOff);
      },
    });
    // combattimento: aure, dot e mana a passo fisso, prima dei lanci (così un'aura scaduta libera il lancio)
    loop.add({ id: 'combat', phase: 'gameplay', order: 25, fixedUpdate: (c) => combat.fixedUpdate(c.dt) });
    loop.add({ id: 'spells', phase: 'gameplay', order: 30, fixedUpdate: (c) => spells.fixedUpdate(c.dt) });
    const creatures = s.get(S.creatures);
    loop.add({ id: 'creatures', phase: 'gameplay', order: 35, fixedUpdate: (c) => creatures.fixedUpdate(c.dt), update: (c) => creatures.update(c) });
    // ── modulo A: nemici (aggiungi qui sotto) ──
    const enemies = s.get(S.enemies);
    loop.add({ id: 'enemies', phase: 'gameplay', order: 36, fixedUpdate: (c) => enemies.fixedUpdate(c.dt), update: (c) => enemies.update(c) });

    // ── modulo B: santuario (aggiungi qui sotto) ──
    const domains = s.get(S.domains);
    loop.add({ id: 'domains', phase: 'gameplay', order: 36, fixedUpdate: (c) => domains.fixedUpdate(c.dt), update: (c) => domains.update(c) });

    // ── modulo C: corpo a corpo (aggiungi qui sotto) ──
    const melee = s.get(S.melee);
    melee.attach();
    // gli intenti del corpo a corpo si leggono PRIMA dei lanci (il jab annulla la carica del pugno)
    loop.add({ id: 'melee-input', phase: 'gameplay', order: 5, update: (c) => melee.handleInput(input.frame, c.realDt) });
    loop.add({ id: 'melee', phase: 'gameplay', order: 32, fixedUpdate: (c) => melee.fixedUpdate(c.dt), update: (c) => melee.update(c) });

    // ── modulo D: segni e classi (aggiungi qui sotto) ──
    const chant = s.get(S.chant);
    const classes = s.get(S.classes);
    chant.install();
    classes.install();
    s.get(S.grimoire).install();
    loop.add({ id: 'chant', phase: 'gameplay', order: chant.order, update: (c) => chant.update(c) });
    const breath = s.get(S.breath);
    breath.install();
    loop.add({ id: 'breath', phase: 'gameplay', order: 13, update: (c) => breath.update(c) });
    const vows = s.get(S.vows);
    vows.install();
    loop.add({ id: 'vows', phase: 'gameplay', order: 14, update: () => vows.update() });
    loop.add({ id: 'classes', phase: 'gameplay', order: classes.order, fixedUpdate: (c) => classes.fixedUpdate(c.dt) });
    // ── upgrade: pulsanti touch delle meccaniche (stessi intenti `action` dei tasti) ──
    if (this.touch) {
      const touchMode = () => s.get(S.modes).current?.id ?? 'menu';
      this.touch.actionAvailable = (id) => {
        if (!player.spawned || touchMode() === 'menu') return false;
        switch (id) {
          case 'domain':
          case 'minimal-circle':
            return true;
          case 'melee':
          case 'weapon-next':
            return melee.active();
          case 'chant':
            return chant.active();
          case 'breath':
            return breath.active();
          default:
            return false;
        }
      };
      this.touch.actionFill = (id) => {
        if (id === 'breath') return breath.fill();
        if (id !== 'domain') return -1;
        const st = domains.stateOf(spells.casterId);
        return st && st.phase === 'idle' ? st.resonance : -1;
      };
    }
    loop.add({ id: 'physics', phase: 'physics', fixedUpdate: (c) => { if (!rewind.rewinding) physics.step(c.dt); } });
    loop.add({ id: 'pieces', phase: 'post-physics', order: 0, fixedUpdate: (c) => pieces.fixedUpdate(c.dt) });
    loop.add({ id: 'rewind', phase: 'post-physics', order: 10, fixedUpdate: (c) => rewind.fixedUpdate(c.dt) });
    loop.add({
      id: 'presentation',
      phase: 'presentation',
      update: (c: FrameContext) => {
        const hands = s.tryGet(S.hands);
        if (player.spawned) player.update(c.realDt, c.alpha);
        const vm = hands?.view('main');
        const vo = hands?.view('off');
        player.updateHands(
          { world: vm?.world ?? null, cursor: vm?.features?.cursor ?? null },
          { world: vo?.world ?? null, cursor: vo?.features?.cursor ?? null },
          c.realDt,
        );
        const fr = input.frame;
        // runa in corso: scia luminosa dove passa la mano che disegna
        const ds = hands?.drawingSlot;
        if (ds && player.spawned) vfx.burst('arcane-trail', player.castOrigin(ds, trailAt), { count: 0.6 });
        player.setShield(shield.raised, shield.stamina, fr.shieldAim, fr.shieldMain && fr.shieldOff ? 'both' : fr.shieldMain ? 'main' : 'off');
        pieces.sync();
        // legno in fiamme: fiammelle e fumo (al massimo ~30 punti ogni 0,08 s)
        fireAcc += c.dt;
        if (fireAcc > 0.08 && pieces.burningCount > 0) {
          fireAcc = 0;
          fireBudget = 30;
          pieces.forEachBurning(emitFire);
        }
        world.trackPlayer(player.spawned ? player.position : null);
        world.update(c.dt);
        vfx.update(c.dt, render.canvas.clientHeight || window.innerHeight);
        render.followShadow(player.spawned ? player.position : render.camera.position);
        const cam = render.camera;
        cam.getWorldDirection(fwd);
        audio.setListener(cam.position, fwd);
        render.render(c.realDt);
        this.updateHud(c);
      },
    });
    void hud;
  }

  // ───────────────────────────── frame: eventi globali e HUD ─────────────────────────────
  private handleGlobalEvents(): void {
    const s = this.game.services;
    for (const e of s.get(S.input).frame.events) {
      if (e.type === 'pause') {
        const inGame = s.get(S.modes).current?.id !== 'menu';
        if (this.screens.active === 'pause') this.resume();
        // da impostazioni o aiuto aperti dalla pausa, Esc torna alla pausa
        else if (inGame && (this.screens.active === 'settings' || this.screens.active === 'help')) this.screens.pause();
        else if (!this.screens.active && inGame) this.pause();
      } else if (e.type === 'debug') {
        this.debug ??= new DebugPanel(this.game, { loadReplay: (r) => void this.loadReplay(r), setTheme: (id) => this.updateSettings({ theme: id }) });
        this.debug.toggle();
      } else if (e.type === 'mute') {
        this.updateSettings({ muted: !this.game.settings.get().muted });
      } else if (e.type === 'record') {
        this.toggleRecording();
      }
    }
  }

  /**
   * Numeri volanti e scritte di stato sopra i maghi, dagli eventi del nucleo di combattimento.
   * Colpi inflitti: bianchi sopra il bersaglio (più grandi se superano la tua media);
   * colpi subiti: rossi in basso al centro; cure verdi; controlli e immunità come testo.
   */
  private wireCombatText(): void {
    const g = this.game;
    const s = g.services;
    const hud = s.get(S.hud);
    const spells = s.get(S.spells);
    const targets = s.get(S.targets);
    const render = s.get(S.render);
    const emphasis = new HitEmphasis();
    const at = new THREE.Vector3();
    const pos = { x: 0, y: 0 };
    const screenOf = (id: string): typeof pos | null => {
      const tg = targets.get(id);
      if (!tg) return null;
      tg.center(at);
      at.y += tg.halfHeight + 0.5;
      at.project(render.camera);
      if (at.z > 1 || Math.abs(at.x) > 1.2 || Math.abs(at.y) > 1.2) return null;
      pos.x = (at.x + 1) / 2;
      pos.y = (1 - at.y) / 2;
      return pos;
    };
    const show = (targetId: string, text: string, tone: 'out' | 'in' | 'heal' | 'info', big = false) => {
      if (targetId === spells.casterId) {
        hud.floatNumber(text, 0.5, tone === 'info' ? 0.64 : 0.72, tone === 'out' ? 'in' : tone, big);
        return;
      }
      const p = screenOf(targetId);
      if (p) hud.floatNumber(text, p.x, p.y, tone, big);
    };
    g.events.on('mode.changed', () => emphasis.reset());
    g.events.on('combat', (e) => {
      if (!hud.visible) return;
      const me = spells.casterId;
      switch (e.type) {
        case 'damage': {
          if (e.amount > 0) {
            const big = e.sourceId === me && e.targetId !== me && !e.periodic && emphasis.observe(e.amount);
            show(e.targetId, e.targetId === me ? `−${e.amount}` : String(e.amount), e.targetId === me ? 'in' : 'out', big);
          }
          if (e.absorbed > 0) show(e.targetId, `(${e.absorbed} ${t('combat.absorbed')})`, 'info');
          break;
        }
        case 'heal':
          if (e.amount > 0) show(e.targetId, `+${e.amount}`, 'heal');
          break;
        case 'aura.applied': {
          const label =
            e.kind === 'root' ? t('combat.frozen')
            : e.kind === 'stun' ? t('combat.stunned')
            : e.kind === 'silence' ? t('combat.silenced')
            : e.kind === 'slow' && e.stacks > 1 ? t('combat.chilled', { n: e.stacks })
            : e.kind === 'dot' && !e.refreshed ? t('combat.burning')
            : null;
          if (label) show(e.targetId, label, 'info');
          break;
        }
        case 'aura.removed':
          if (e.reason === 'consumed' && e.kind === 'root') show(e.targetId, t('combat.shattered'), 'info', true);
          break;
        case 'aura.immune':
          show(e.targetId, t('combat.immune'), 'info');
          break;
        default:
          break;
      }
    });
  }

  // funzioni per il HUD create una volta sola (niente chiusure nuove a ogni frame)
  private hudAffordable = (id: string): boolean => this.game.services.get(S.spells).affordable(id);
  private hudCharges = (id: string): number => this.game.services.get(S.spells).chargesOf(id);
  private hudPrimed = (id: string): boolean => this.game.services.get(S.spells).primed(id);
  private get hudMana(): boolean {
    return this.game.services.get(S.combat).rules.mana;
  }

  private updateHud(c: FrameContext): void {
    const s = this.game.services;
    const hud = s.get(S.hud);
    const spells = s.get(S.spells);
    const input = s.get(S.input);
    const hands = s.tryGet(S.hands);
    const settings = this.game.settings.get();
    const modeId = s.get(S.modes).current?.id;
    const inGame = modeId === 'sandbox' || modeId === 'duel' || modeId === 'ffa' || modeId === 'training';

    if (hands?.source) {
      hud.drawHand(hands);
      const body = s.tryGet(S.body);
      if (body && (settings.headLook || settings.armRun)) hud.drawBody(body, settings.headLook, settings.armRun);
      else hud.camDebug(false);
      const st = hands.status;
      let hint: I18nKey | null = null;
      if (inGame) {
        const since = performance.now() - this.engagedAt;
        if (!st.present) hint = 'hand.lost';
        else if (!st.engaged) hint = 'hand.engage';
        else if (since < 6000) hint = 'hand.hint';
        // la seconda mano appena vista: ricorda cosa fa
        else if (st.off.present && since < 11000) hint = settings.offHandMode === 'shield' ? 'hand.hint.shield' : 'hand.hint.free';
      }
      hud.setHint(hint);
      this.checkLowLight(hands.source.stats, inGame, c.realDt);
    } else {
      hud.setHint(modeId === 'sandbox' ? 'hud.reset' : modeId === 'training' ? 'train.hud' : null);
    }
    const handsMode = settings.inputMode === 'hands';
    // la mano libera lancia in tutte le modalità tranne la classica (pugno = scudo)
    const offSpells = handsMode && settings.offHandMode !== 'shield';
    const shield = s.get(S.shield);
    const f = input.frame;
    hud.update(
      {
        spells: spells.available(),
        mainCount: spells.mainCount,
        selected: spells.current('main')?.id ?? null,
        selectedOff: offSpells ? (spells.current('off')?.id ?? null) : null,
        cooldown: (id) => spells.cooldownFraction(id),
        charge: spells.charge('main'),
        offCharge: spells.charge('off'),
        aim: f.aim,
        offAim: offSpells ? f.offAim : f.shield && handsMode ? f.shieldAim : null,
        offShield: handsMode && (offSpells ? f.shieldOff : f.shield),
        inputMode: settings.inputMode,
        pointerLocked: input.kbm.locked || this.screens.active !== null || !!this.touch?.enabled,
        shield: { raised: shield.raised, stamina: shield.stamina, broken: shield.broken, available: inGame },
        manaOn: this.hudMana,
        affordable: this.hudAffordable,
        charges: this.hudCharges,
        primed: this.hudPrimed,
      },
      c.realDt,
    );

    this.fps = this.fps * 0.95 + (1 / Math.max(1e-3, c.realDt)) * 0.05;
    this.statsAcc += c.realDt;
    if (settings.showStats && this.statsAcc > 0.25) {
      this.statsAcc = 0;
      const r = s.get(S.render).stats;
      const pieces = s.get(S.pieces);
      const lines = [
        `fps ${this.fps.toFixed(0)}  frame ${r.frameMs.toFixed(1)} ms  res ${(r.resScale * 100).toFixed(0)}%`,
        `draw ${r.calls}  tri ${(r.triangles / 1000).toFixed(0)}k`,
        `pezzi ${pieces.activeCount}/${pieces.count} attivi  corpi ${s.get(S.physics).bodyCount}`,
        `particelle ${s.get(S.vfx).particleCount}  effetti ${spells.activeEffects}`,
      ];
      if (hands?.source) {
        const st = hands.status;
        const ss = hands.source.stats;
        lines.push(
          `mani ${st.hz.toFixed(0)} Hz  inf ${st.inferenceMs.toFixed(1)} ms (${st.delegate})  webcam ${(ss.cameraHz ?? 0).toFixed(0)} fps  luce ${((ss.light ?? 0) * 100).toFixed(0)}%  guadagno ×${(ss.gain ?? 1).toFixed(2)}  esposizione ${ss.exposure ?? '-'}`,
        );
        lines.push(`pose ${st.poses.join(',') || '-'}  ${Object.entries(st.sequences).map(([k, v]) => `${k}:${v}`).join(' ')}`);
        const ls = hands.losses.summary(performance.now());
        if (ss.rescued !== undefined) lines.push(`mani ritrovate col corpo ${ss.rescued} (${(ss.rescueMs ?? 0).toFixed(1)} ms)`);
        lines.push(
          `mani perse ${ls.losses} (${ls.perMinute.toFixed(1)}/min, brevi ${ls.short}, max ${(ls.longestMs / 1000).toFixed(1)} s)  bordo ${ls.byCause.edge} veloce ${ls.byCause.fast} lontana ${ls.byCause.far} altro ${ls.byCause.other}`,
        );
      }
      const body = s.tryGet(S.body);
      if (body?.source) {
        const bs = body.source.stats;
        const hd = body.head.head;
        const deg = 180 / Math.PI;
        lines.push(
          `testa ${bs.faceHz.toFixed(0)} Hz ${bs.faceMs.toFixed(1)} ms  yaw ${((hd.yaw - body.head.neutral.yaw) * deg).toFixed(0)}° pitch ${((hd.pitch - body.head.neutral.pitch) * deg).toFixed(0)}° roll ${(hd.roll * deg).toFixed(0)}°${body.head.ready ? '' : ' (centro…)'}` +
            `  braccia ${bs.poseHz.toFixed(0)} Hz ${bs.poseMs.toFixed(1)} ms  ritmo ${body.arms.cadence.toFixed(1)}/s corr ${body.arms.correlation.toFixed(2)}${body.arms.running ? ' CORSA' : ''}`,
        );
      }
      hud.setStats(lines.join('\n'));
    } else if (!settings.showStats) {
      hud.setStats(null);
    }
  }

  /** Stanza buia o webcam lenta per qualche secondo: un avviso con il consiglio, una volta per sessione. */
  private checkLowLight(ss: { light?: number; cameraHz?: number }, inGame: boolean, dt: number): void {
    if (this.lowLightWarned || !inGame || !ss.light) return;
    const bad = ss.light < LOW_LIGHT || (ss.cameraHz !== undefined && ss.cameraHz > 0 && ss.cameraHz < 12);
    this.lowLightFor = bad ? this.lowLightFor + dt : 0;
    if (this.lowLightFor > 3) {
      this.lowLightWarned = true;
      this.game.events.emit('toast', { text: t('toast.lowLight'), short: t('toast.lowLight.short'), kind: 'warn', ms: 7000 });
    }
  }

  /** Salva nel profilo della webcam ciò che si è imparato giocando (etichette, fps, luce). */
  private saveHandObservations(): void {
    const hands = this.game.services.tryGet(S.hands);
    const src = hands?.source;
    if (!hands || !src || src.kind !== 'camera') return;
    const st = this.game.settings.get();
    const profiles = withObservations(
      st.handProfiles,
      cameraKey(src.stats.camera),
      { labelsFlipped: hands.labelsFlipped, cameraHz: src.stats.cameraHz, light: src.stats.light },
      new Date().toISOString(),
    );
    if (profiles !== st.handProfiles) this.game.settings.set({ handProfiles: profiles });
  }

  // ───────────────────────────── azioni UI ─────────────────────────────
  unlockAudio(): void {
    this.game.services.tryGet(S.audio)?.unlock();
  }

  async startTraining(course: 'spells' | 'parkour' | 'runes' | 'arts' = 'spells'): Promise<void> {
    if (!(await this.ensureInputReady())) return;
    await this.game.services.get(S.modes).switch('training', { course });
    this.enterGameplay();
  }

  async startSandbox(world?: string): Promise<void> {
    const places = this.sandboxPlaces();
    const wanted = world ?? this.game.settings.get().sandboxWorld;
    const id = places.some((p) => p.id === wanted) ? wanted : (places[0]?.id ?? 'meadow');
    if (id !== this.game.settings.get().sandboxWorld) this.game.settings.set({ sandboxWorld: id });
    if (!(await this.ensureInputReady())) return;
    // costruire un mondo richiede un attimo: un messaggio invece dello schermo fermo
    if (this.game.services.get(S.world).def?.id !== id) this.screens.info(t('sandbox.loading'));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await this.game.services.get(S.modes).switch('sandbox', { world: id });
    this.enterGameplay();
  }

  sandboxPlaces(): SandboxPlace[] {
    return this.game.content.worlds
      .list()
      .filter((w) => w.sandbox)
      .sort((a, b) => a.sandbox!.order - b.sandbox!.order)
      .map((w) => ({ id: w.id, name: loc(w.name), description: loc(w.sandbox!.description) }));
  }

  inSandbox(): boolean {
    return this.game.services.get(S.modes).current?.id === 'sandbox';
  }

  async startDuel(kind: 'create' | 'join' | 'quick' | 'bot', code?: string): Promise<void> {
    if (kind === 'join' && !code) return;
    if (!(await this.ensureInputReady())) return;
    this.enterGameplay();
    await this.game.services.get(S.modes).switch('duel', { kind, code });
  }

  async startFfa(kind: 'create' | 'join', code?: string): Promise<void> {
    if (kind === 'join' && !code) return;
    if (!(await this.ensureInputReady())) return;
    this.enterGameplay();
    await this.game.services.get(S.modes).switch('ffa', { kind, code });
  }

  private enterGameplay(): void {
    const s = this.game.services;
    this.screens.hide();
    s.get(S.hud).show(true);
    const input = s.get(S.input);
    input.kbm.active = true;
    input.gameplayEnabled = true;
    this.game.loop.paused = false;
    if (this.game.settings.get().inputMode === 'kbm' && !this.touch?.enabled) input.kbm.requestLock();
    // telefono: a schermo intero si gioca meglio (se il browser non lo permette, si resta così)
    if (this.touch?.enabled && !document.fullscreenElement && document.fullscreenEnabled) {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    }
    const hands = s.tryGet(S.hands);
    s.get(S.hud).setWebcam(hands?.source?.video ?? null, this.game.settings.get().showWebcam);
    // si riparte guardando lo schermo: è il momento giusto per prendere il neutro della testa
    s.tryGet(S.body)?.recenter();
  }

  setInputMode(mode: 'kbm' | 'hands'): void {
    this.updateSettings({ inputMode: mode });
  }

  pause(): void {
    const s = this.game.services;
    const cur = s.get(S.modes).current?.id;
    const inDuel = cur === 'duel' || cur === 'ffa';
    // nel duello online il mondo continua: si apre solo il menu
    if (!inDuel) this.game.loop.paused = true;
    s.get(S.input).kbm.active = false;
    s.get(S.input).kbm.releaseLock();
    this.screens.pause();
    this.saveHandObservations();
    this.game.events.emit('pause.changed', { paused: true });
  }

  resume(): void {
    this.screens.hide();
    this.enterGameplay();
    this.game.events.emit('pause.changed', { paused: false });
  }

  async quitToMenu(then?: () => void): Promise<void> {
    this.game.loop.paused = false;
    const s = this.game.services;
    s.get(S.input).kbm.active = false;
    s.get(S.input).kbm.releaseLock();
    s.get(S.hud).show(false);
    await s.get(S.modes).switch('menu');
    if (then) then();
    else this.screens.menu();
  }

  private onPointerLockLost(): void {
    const s = this.game.services;
    const mode = s.get(S.modes).current?.id;
    if ((mode === 'sandbox' || mode === 'duel' || mode === 'ffa' || mode === 'training') && !this.screens.active) this.pause();
  }

  updateSettings(patch: Partial<Settings>): void {
    const before = this.game.settings.get();
    this.game.settings.set(patch);
    this.applySettings(this.game.settings.get(), before);
  }

  private applySettings(s: Readonly<Settings>, prev: Readonly<Settings> | null): void {
    const sv = this.game.services;
    setLanguage(s.language);
    const render = sv.get(S.render);
    const qp = QUALITY[s.quality];
    if (!prev || prev.quality !== s.quality) {
      render.setQuality(qp);
      sv.get(S.pieces).maxActive = qp.maxActiveBodies;
      sv.get(S.vfx).particleScale = s.quality === 'low' ? 0.5 : s.quality === 'medium' ? 0.8 : 1;
      sv.get(S.world).grassQuality = qp.grass;
    }
    if (!prev || prev.theme !== s.theme) {
      sv.get(S.theme).apply(s.theme);
      const th = sv.get(S.theme).current;
      if (prev && th) this.game.events.emit('toast', { text: t('toast.theme', { name: loc(th.name) }) });
    }
    render.setFov(s.fov);
    sv.get(S.audio).setVolume(s.volume, s.muted);
    sv.get(S.vfx).reduceFlashes = s.reduceFlashes;
    const player = sv.get(S.player);
    player.shakeEnabled = s.cameraShake;
    player.inputMode = s.inputMode;
    player.dominant = s.dominantHand;
    const input = sv.get(S.input);
    input.kbm.sensitivity = s.mouseSensitivity;
    if (this.touch) this.touch.sensitivity = s.mouseSensitivity;
    this.applyPointerLock();
    if (s.inputMode === 'hands') input.kbm.releaseLock();
    const hands = sv.tryGet(S.hands);
    if (hands) {
      hands.dominant = s.dominantHand;
      hands.offHandMode = s.offHandMode;
      if (s.inputMode === 'kbm' && hands.source) hands.stop();
      if (prev && prev.webcamExposure !== s.webcamExposure && hands.source?.setExposure) {
        void hands.source.setExposure(s.webcamExposure).then((ok) => {
          if (!ok && s.webcamExposure === 'fixed') this.game.events.emit('toast', { text: t('toast.exposureUnsupported'), kind: 'warn' });
        });
      }
      sv.get(S.hud).setWebcam(hands.source?.video ?? null, s.showWebcam);
    }
    const body = sv.tryGet(S.body);
    if (body) {
      body.headLook = s.headLook;
      body.armRun = s.armRun;
      body.head.speed = s.headLookSpeed;
      body.head.eyes = s.eyeLook ? 1 : 0;
      body.head.params.deadZoneDeg = s.headDeadZone;
      const turnedOn = !!prev && ((s.headLook && !prev.headLook) || (s.armRun && !prev.armRun));
      if (turnedOn && s.inputMode !== 'hands') this.game.events.emit('toast', { text: t('toast.bodyNeedsHands'), kind: 'warn' });
      void this.syncBody();
    }
  }

  // ───────────────────────── testa e braccia (prova) ─────────────────────────
  private bodyStarting: Promise<void> | null = null;
  private bodyModels = '';
  private bodyVideo: HTMLVideoElement | null = null;

  /** Accende o spegne i modelli di testa e braccia secondo le impostazioni (solo con la webcam delle mani attiva). */
  private async syncBody(): Promise<void> {
    if (this.bodyStarting) await this.bodyStarting;
    const sv = this.game.services;
    const body = sv.tryGet(S.body);
    const hands = sv.tryGet(S.hands);
    if (!body) return;
    const st = this.game.settings.get();
    const video = hands?.source?.kind === 'camera' ? hands.source.video : null;
    const pose = st.armRun || st.handRescue;
    const want = video && st.inputMode === 'hands' ? `${st.headLook ? 'face' : ''}${pose ? '+pose' : ''}` : '';
    // le mani perse si cercano attorno ai polsi visti dal corpo
    const hs = hands?.source as { rescueHint?: unknown } | undefined;
    if (hs && 'rescueHint' in hs) hs.rescueHint = st.handRescue ? () => body.source?.debug : null;
    // stessa scelta sulla stessa webcam: niente da fare (anche se l'avvio era fallito, non si riprova a vuoto)
    if (want === this.bodyModels && video === this.bodyVideo) return;
    body.stop();
    body.status = want ? 'loading' : 'off';
    this.bodyModels = want;
    this.bodyVideo = video;
    if (!want || !video) return;
    this.bodyStarting = (async () => {
      try {
        const { MediaPipeBodySource } = await import('../adapters/bodytracking/mediapipe');
        const src = new MediaPipeBodySource(video, {
          face: st.headLook,
          pose,
          busy: () => (hands?.source?.stats.inferenceMs ?? 0) > 22,
        });
        await body.start(src);
        body.status = 'ready';
        if (st.headLook || st.armRun) this.game.events.emit('toast', { text: t('toast.bodyReady') });
      } catch (err) {
        log.warn('body', 'avvio fallito', err);
        body.status = `errore: ${String(err).slice(0, 80)}`;
        this.game.events.emit('toast', { text: t('toast.bodyFailed'), kind: 'warn' });
      }
    })();
    await this.bodyStarting;
    this.bodyStarting = null;
  }

  recenterHead(): void {
    const body = this.game.services.tryGet(S.body);
    if (!body) return;
    body.recenter();
    this.game.events.emit('toast', { text: t('toast.headCenter') });
  }

  /** Il mouse si blocca solo giocando con tastiera e mouse, non col touch. */
  private applyPointerLock(): void {
    const input = this.game.services.tryGet(S.input);
    if (!input) return;
    const touch = !!this.touch?.enabled;
    input.kbm.pointerLockWanted = this.game.settings.get().inputMode === 'kbm' && !touch;
    if (touch) input.kbm.releaseLock();
  }

  // ───────────────────────────── mani ─────────────────────────────
  /** In modalità mani: consenso, avvio webcam, calibrazione. Ritorna false se l'utente torna al menu. */
  private async ensureInputReady(): Promise<boolean> {
    const s = this.game.services;
    if (this.game.settings.get().inputMode !== 'hands') return true;
    const hands = s.tryGet(S.hands);
    if (!hands) {
      this.game.events.emit('toast', { text: 'Modulo mani non disponibile', kind: 'error' });
      this.setInputMode('kbm');
      return true;
    }
    if (hands.source) return true;
    const allow = await new Promise<boolean>((res) => this.screens.consent(() => res(true), () => res(false)));
    if (!allow) {
      this.setInputMode('kbm');
      return true;
    }
    this.screens.info(t('consent.loading'));
    let camera = '';
    try {
      // MediaPipe (WASM + modello) si scarica solo se si sceglie di giocare con le mani
      const { MediaPipeHandSource } = await import('../adapters/handtracking/mediapipe');
      const src = new MediaPipeHandSource({ exposure: this.game.settings.get().webcamExposure });
      await hands.start(src);
      camera = src.stats.camera ?? '';
    } catch (err) {
      const code = err instanceof HandSourceFailure ? err.code : 'unknown';
      log.warn('hands', `avvio fallito: ${code}`, err);
      return new Promise<boolean>((res) =>
        this.screens.error(
          t(`err.${code}` as I18nKey),
          { label: t('consent.cancel'), fn: () => { this.setInputMode('kbm'); res(true); } },
          () => { this.screens.menu(); res(false); },
        ),
      );
    }
    // ogni webcam ha il suo profilo: calibrazione ed etichette destra/sinistra
    const profile = this.game.settings.get().handProfiles[cameraKey(camera)];
    if (profile) {
      hands.calibration = { ...profile.calibration };
      hands.labelsFlipped = profile.labelsFlipped;
    } else {
      await this.calibrate();
    }
    void this.syncBody();
    return true;
  }

  private async calibrate(): Promise<void> {
    const hands = this.game.services.tryGet(S.hands);
    if (!hands?.source) return;
    this.calibAbort = new AbortController();
    this.screens.calibration(hands.source.video);
    try {
      const c = await runCalibration(hands, { step: (st, p, v) => this.screens.calibrationStep(st, p, v) }, this.calibAbort.signal);
      this.storeCalibration(c);
      this.game.events.emit('toast', { text: t('toast.calibrated') });
    } catch {
      // saltata: valori standard, ma il profilo nasce lo stesso (così non la richiede a ogni avvio)
      this.storeCalibration({ ...DEFAULT_CALIBRATION });
    } finally {
      this.calibAbort = null;
      // il video torna nell'anteprima del HUD
      this.game.services.get(S.hud).setWebcam(null, false);
      this.game.services.get(S.hud).setWebcam(hands.source?.video ?? null, this.game.settings.get().showWebcam);
    }
  }

  /** Calibrazione in uso + nel profilo (e nello storico) della webcam attuale. */
  private storeCalibration(c: Calibration): void {
    const hands = this.game.services.tryGet(S.hands);
    if (!hands) return;
    hands.calibration = c;
    this.calibrationCount++;
    const st = this.game.settings.get();
    const cam = cameraKey(hands.source?.stats.camera);
    this.game.settings.set({ calibration: c, handProfiles: withCalibration(st.handProfiles, cam, c, hands.labelsFlipped, new Date().toISOString()) });
  }

  skipCalibration(): void {
    this.calibAbort?.abort();
  }

  async recalibrate(): Promise<void> {
    const back = this.screens.active === 'settings' ? () => this.screens.menu() : null;
    const before = this.calibrationCount;
    if (this.game.settings.get().inputMode !== 'hands') this.setInputMode('hands');
    if (!(await this.ensureInputReady())) return;
    const hands = this.game.services.tryGet(S.hands);
    // se la webcam è appena partita senza profilo, ensureInputReady ha già calibrato
    if (hands?.source && this.calibrationCount === before) await this.calibrate();
    const mode = this.game.services.get(S.modes).current?.id;
    if (mode === 'sandbox' || mode === 'duel' || mode === 'ffa' || mode === 'training') this.screens.pause();
    else back?.();
  }

  private toggleRecording(): void {
    const hands = this.game.services.tryGet(S.hands);
    if (!hands?.source) return;
    const hud = this.game.services.get(S.hud);
    if (this.recorder.recording) {
      const session = this.recorder.stop();
      hud.setRecording(false);
      if (session) {
        const ss = hands.source.stats;
        session.meta = {
          camera: ss.camera ?? '',
          width: ss.width ?? 0,
          height: ss.height ?? 0,
          cameraHz: ss.cameraHz ?? 0,
          trackingHz: ss.hz,
          inferenceMs: ss.inferenceMs,
          delegate: ss.delegate,
          light: ss.light ?? 0,
          gain: ss.gain ?? 1,
          exposure: ss.exposure ?? 'auto',
          dominant: hands.dominant,
          labelsFlipped: hands.labelsFlipped,
          calibration: hands.calibration,
          losses: hands.losses.summary(performance.now()),
        };
      }
      if (session) HandRecorder.download(session);
    } else {
      this.recorder.start(hands, this.game.services.tryGet(S.body));
      hud.setRecording(true);
    }
  }

  private async loadReplay(session: RecordedSession): Promise<void> {
    const hands = this.game.services.tryGet(S.hands);
    if (!hands) return;
    this.updateSettings({ inputMode: 'hands' });
    await hands.start(new ReplayHandSource(session));
    this.game.events.emit('toast', { text: `Replay: ${session.frames.length} frame` });
  }
}

// ── modulo D: segni e classi (import) ──
import { playerClassSchema, vowSchema, type PlayerClassDefinition, type VowDefinition } from '../sdk';
import { ChantSystem } from '../gameplay/chant/chant';
import { BreathSystem } from '../gameplay/breath/breath';
import { VowSystem, vowChoices } from '../gameplay/vows/vows';
import { ClassSystem } from '../gameplay/classes/classes';
import { classChoices } from '../systems/ui/classPicker';
import { GrimoireSystem } from '../gameplay/grimoire/grimoire';
import { grimoireChoices } from '../systems/ui/grimoirePicker';
