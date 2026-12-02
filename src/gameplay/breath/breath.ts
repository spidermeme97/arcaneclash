// Respiro nel gioco: azione "breath" tenuta (N, pulsante touch). Canalizza: dopo un attimo cura spendendo
// mana e rallenta il passo; un colpo subito la spezza. Regole pure in src/combat/breath.ts.
import * as THREE from 'three';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { FrameContext } from '../../kernel/loop';
import type { InputFrame } from '../../systems/input/intents';
import { t } from '../../systems/ui/i18n';
import {
  BREATH_RULES,
  breathBegin,
  breathEnd,
  breathInterrupt,
  breathTick,
  breathWarmup,
  createBreath,
  type BreathChange,
  type BreathRules,
} from '../../combat';

export class BreathSystem {
  readonly id = 'breath';
  readonly state = createBreath();
  rules: BreathRules = BREATH_RULES;
  private soundT = 0;

  constructor(private game: GameContext) {}

  install(): void {
    const g = this.game;
    const spells = g.services.get(S.spells);
    g.events.on('combat', (e) => {
      if (e.type !== 'damage' || e.targetId !== spells.casterId || e.amount <= 0) return;
      this.report(breathInterrupt(this.state, this.now, this.rules));
    });
    g.events.on('mode.changed', () => {
      this.state.holding = false;
      this.state.flowing = false;
      this.state.lockedUntil = 0;
    });
  }

  active(): boolean {
    const s = this.game.services;
    const mode = s.get(S.modes).current?.id;
    if (s.tryGet(S.vows)?.forbids('breath')) return false;
    return (mode === 'sandbox' || mode === 'training' || mode === 'duel' || mode === 'ffa') && s.get(S.player).spawned && s.get(S.input).gameplayEnabled;
  }

  /** 0..1 per l'anello del pulsante touch (-1 = niente anello) */
  fill(): number {
    return this.state.holding ? breathWarmup(this.state, this.now, this.rules) : -1;
  }

  private get now(): number {
    return this.game.services.get(S.combat).time;
  }

  update(ctx: FrameContext): void {
    const s = this.game.services;
    s.get(S.player).staffHeal = this.state.flowing;
    if (!this.active()) {
      if (this.state.holding) breathEnd(this.state);
      return;
    }
    this.handleInput(s.get(S.input).frame);
    if (!this.state.holding) return;
    const combat = s.get(S.combat);
    const c = combat.get(s.get(S.spells).casterId);
    if (!c) return;
    this.report(breathTick(this.state, c, ctx.dt, this.now, combat.rules.mana, this.rules));
    if (this.state.holding) {
      s.get(S.player).slow(0.15);
      if (this.state.flowing) {
        this.soundT -= ctx.dt;
        if (this.soundT <= 0) {
          this.soundT = 0.9;
          s.get(S.audio).play('heal', { volume: 0.35 });
          s.get(S.vfx).burst('nature-burst', s.get(S.player).center(this.at), { count: 0.5 });
        }
      }
    }
  }

  private readonly at = new THREE.Vector3();

  handleInput(frame: InputFrame): void {
    for (const e of frame.events) {
      if (e.type !== 'action' || e.id !== 'breath') continue;
      if (e.phase === 'begin') {
        if (!breathBegin(this.state, this.now) && this.now < this.state.lockedUntil) {
          this.game.services.get(S.hud).message(t('breath.locked'), 600);
        }
      } else breathEnd(this.state);
    }
  }

  private report(c: BreathChange): void {
    if (c === 'none' || c === 'stop') return;
    const hud = this.game.services.get(S.hud);
    if (c === 'start') this.soundT = 0;
    else if (c === 'broken') hud.message(t('breath.broken'), 800);
    else if (c === 'empty') hud.message(t('breath.empty'), 700);
  }
}
