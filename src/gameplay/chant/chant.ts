// Intonazione nel gioco: legge gli intenti (segni dalle mani, azione "chant" = H tenuto), applica le regole
// pure di src/combat/chant.ts, potenzia il prossimo lancio del giocatore (addPowerModifier) e mostra la barra
// "chant" con il livello pronto. Si perde se il giocatore viene colpito (evento `combat` di tipo `damage`).
// Vale nella sandbox, negli allenamenti e nel duello (la potenza viaggia col lancio: campo `pw`).
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { FrameContext } from '../../kernel/loop';
import type { InputFrame } from '../../systems/input/intents';
import type { HudMeter, MeterState } from '../../systems/ui/meters';
import { t } from '../../systems/ui/i18n';
import {
  CHANT_RULES,
  chantConsume,
  chantFill,
  chantHoldBegin,
  chantHoldEnd,
  chantInterrupt,
  chantMultiplier,
  chantPending,
  chantSign,
  chantSignRelease,
  chantTick,
  createChant,
  resetChant,
  type ChantChange,
  type ChantLevel,
  type ChantRules,
} from '../../combat';

const ROMAN = ['', 'I', 'II', 'III'] as const;
/** colore della barra (oro caldo: si distingue da vita, Vigore e Risonanza) */
const CHANT_COLOR = 'linear-gradient(90deg, #f3c969, #ffefb0)';

/** Moltiplicatore scritto all'italiana o all'inglese: ×1,4 / ×1.4 */
function multText(m: number): string {
  const s = m.toFixed(1);
  return `×${t('chant.decimal') === ',' ? s.replace('.', ',') : s}`;
}

export class ChantSystem {
  readonly id = 'chant';
  readonly phase = 'gameplay' as const;
  /** dopo l'input degli incantesimi (10), prima del giocatore (20) */
  readonly order = 12;
  readonly state = createChant();
  rules: ChantRules = CHANT_RULES;
  private meter: HudMeter | null = null;
  private lastText = '';
  private lastKey = -1;
  private readonly meterState: MeterState = { value: 0, text: '', pulse: false, dim: false };
  private readyClass = false;
  private offPower: (() => void) | null = null;
  private hinted = false;

  constructor(private game: GameContext) {}

  /** Collega eventi e modificatore della potenza (una volta, dopo che i servizi esistono). */
  install(): void {
    const g = this.game;
    const spells = g.services.get(S.spells);
    this.offPower = spells.addPowerModifier((c) => {
      if (!c.local || !this.active()) return 1;
      const level = chantConsume(this.state);
      if (level > 0) this.announceRelease(level);
      return chantMultiplier(level, this.rules);
    });
    g.events.on('combat', (e) => {
      if (e.type !== 'damage' || e.targetId !== spells.casterId || e.amount <= 0) return;
      this.report(chantInterrupt(this.state));
    });
    g.events.on('mode.changed', (e) => {
      resetChant(this.state);
      // la prima volta nella sandbox: come si intona (una volta per sessione)
      if (e.mode === 'sandbox' && !this.hinted) {
        this.hinted = true;
        const touch = document.documentElement.classList.contains('touch-on');
        g.events.emit('toast', { text: t(touch ? 'help.chant.touch' : 'help.chant'), short: t('help.chant.short'), ms: 9000 });
      }
    });
  }

  dispose(): void {
    this.offPower?.();
    this.offPower = null;
  }

  /** L'Intonazione vale qui? (sandbox e allenamenti, giocatore in gioco) */
  active(): boolean {
    const s = this.game.services;
    const mode = s.get(S.modes).current?.id;
    return (mode === 'sandbox' || mode === 'training' || mode === 'duel' || mode === 'ffa') && s.get(S.player).spawned && s.get(S.input).gameplayEnabled;
  }

  private get now(): number {
    return this.game.services.get(S.combat).time;
  }

  update(_ctx: FrameContext): void {
    const on = this.active();
    if (on) this.handleInput(this.game.services.get(S.input).frame);
    else if (this.state.holding || this.state.chain > 0) {
      // fuori gioco (menu, pausa) H tenuto o catena non contano
      this.state.holding = false;
      this.state.chain = 0;
      this.state.signHeld = false;
    }
    if (on) this.report(chantTick(this.state, this.now, this.rules));
    this.updateMeter(on);
    // HUD diegetico: il cristallo del bastone mostra il livello pronto
    this.game.services.get(S.player).staffChant = on ? this.state.ready : 0;
  }

  /** Solo intenti: segni (gesture.sign-*) e l'azione "chant". */
  handleInput(frame: InputFrame): void {
    const now = this.now;
    for (const e of frame.events) {
      if (e.type === 'gesture') {
        if (e.id === 'sign-release') chantSignRelease(this.state, now);
        else if (e.id.startsWith('sign-')) this.report(chantSign(this.state, e.id.slice(5), now, this.rules));
      } else if (e.type === 'action' && e.id === 'chant') {
        if (e.phase === 'begin') chantHoldBegin(this.state, now);
        else this.report(chantHoldEnd(this.state, now, this.rules));
      }
    }
  }

  private report(change: ChantChange): void {
    if (change === 'none') return;
    const s = this.game.services;
    const hud = s.get(S.hud);
    const audio = s.get(S.audio);
    if (change === 'up') {
      const lvl = this.state.ready;
      hud.message(t('chant.up', { level: ROMAN[lvl], mult: multText(chantMultiplier(lvl, this.rules)) }), 800);
      audio.play('chant-step', { volume: 0.7, pitch: 0.9 + lvl * 0.15 });
    } else if (change === 'lost') {
      hud.message(t('chant.lost'), 900);
      audio.play('crack', { volume: 0.4, pitch: 1.4 });
    } else {
      hud.message(t('chant.expired'), 700);
    }
  }

  private announceRelease(level: ChantLevel): void {
    this.game.services.get(S.hud).message(t('chant.release', { mult: multText(chantMultiplier(level, this.rules)) }), 700);
  }

  /** Barra "chant": visibile solo mentre intoni o hai un livello pronto. Il DOM cambia solo se serve. */
  private updateMeter(on: boolean): void {
    const st = this.state;
    const pending = on ? chantPending(st, this.now, this.rules) : 0;
    const visible = on && (st.ready > 0 || st.holding || st.chain > 0);
    if (!this.meter) {
      if (!visible) return;
      this.meter = this.game.services.get(S.hud).meters.get('chant', { label: t('chant.label'), color: CHANT_COLOR, order: 40, icon: 'm-chant' });
    }
    const m = this.meter;
    m.show(visible);
    if (!visible) return;
    const ready = st.ready > 0;
    // il testo si ricalcola solo quando cambia il livello (niente stringhe nuove a ogni frame)
    const key = st.ready * 4 + pending;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.lastText = ready ? `${ROMAN[st.ready]} ${multText(chantMultiplier(st.ready, this.rules))}` : pending > 0 ? `${ROMAN[pending]}…` : '…';
    }
    const ms = this.meterState;
    ms.value = chantFill(st, this.now, this.rules);
    ms.text = this.lastText;
    ms.pulse = ready;
    ms.dim = !ready;
    m.set(ms);
    if (ready !== this.readyClass) {
      m.el.classList.toggle('chant-ready', ready);
      this.readyClass = ready;
    }
  }
}
