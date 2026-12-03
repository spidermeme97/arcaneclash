// Schermate a tutto schermo: caricamento, menu, duello, impostazioni, pausa, consenso webcam,
// calibrazione, errori. Le azioni sono delegate all'App tramite UiActions.
import { controlsBody, type ControlsTab } from './controls';
import type { Settings } from '../../game/settings';
import type { ThemeDefinition } from '../../sdk';
import type { CalibrationStep } from '../gestures/calibration';
import { h, clear } from './dom';
import { iconEl } from './icons';
import { loc, t, type I18nKey } from './i18n';
import { classPicker, type ClassChoice } from './classPicker';
import { grimoirePicker, type GrimoireChoice, type GrimoirePresetChoice } from './grimoirePicker';
import { GRIMOIRE_LIMITS, type Grimoire } from '../../combat';
import { enemyChoice } from './enemyChoice';
import { PARTY_SEATS } from '../../net/party';

/** Un luogo della sandbox, per la schermata di scelta. */
export interface SandboxPlace {
  id: string;
  name: string;
  description: string;
}

export interface UiActions {
  startSandbox(world?: string): void;
  /** luoghi della sandbox in ordine */
  sandboxPlaces(): SandboxPlace[];
  /** siamo nella sandbox (la pausa offre "Cambia luogo") */
  inSandbox(): boolean;
  startTraining(course?: 'spells' | 'parkour' | 'runes' | 'arts'): void;
  startDuel(kind: 'create' | 'join' | 'quick' | 'bot', code?: string): void;
  startFfa(kind: 'create' | 'join', code?: string): void;
  setInputMode(mode: 'kbm' | 'hands'): void;
  updateSettings(patch: Partial<Settings>): void;
  resume(): void;
  quitToMenu(): void;
  recalibrate(): void;
  /** rimisura la posizione neutra della testa (visuale con la testa) */
  recenterHead(): void;
  skipCalibration(): void;
  unlockAudio(): void;
}

export class Screens {
  readonly root: HTMLDivElement;
  private current: string | null = null;
  private calibText = h('div', { class: 'calib-text' });
  private calibBar = h('div', { class: 'calib-fill' });
  /** modulo D: classi da mostrare nella scelta dei luoghi della sandbox (le imposta l'App) */
  classChoices: (() => ClassChoice[]) | null = null;
  vowChoices: (() => ClassChoice[]) | null = null;
  /** grimorio: magie sceglibili, scelte rapide e grimorio attuale (le imposta l'App) */
  grimoire: { pool: () => GrimoireChoice[]; presets: () => GrimoirePresetChoice[]; current: () => Grimoire } | null = null;

  constructor(parent: HTMLElement, private actions: UiActions, private settings: () => Readonly<Settings>, private themes: () => ThemeDefinition[]) {
    this.root = h('div', { class: 'screens' });
    parent.appendChild(this.root);
    // il primo gesto dell'utente sblocca l'audio
    this.root.addEventListener('pointerdown', () => actions.unlockAudio());
  }

  get active(): string | null {
    return this.current;
  }

  hide(): void {
    this.current = null;
    clear(this.root);
    this.root.classList.remove('show');
  }

  private mount(name: string, ...children: Node[]): void {
    this.current = name;
    clear(this.root);
    this.root.classList.add('show');
    this.root.append(h('div', { class: `panel panel-${name}` }, ...children));
  }

  private btn(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
    return h('button', { class: `btn ${cls}`, onclick: onClick }, label);
  }

  loading(progress: number, label: string): void {
    if (this.current !== 'loading') {
      this.mount('loading', h('h1', { class: 'logo' }, t('title')), h('div', { class: 'progress' }, h('div', { class: 'progress-fill' })), h('div', { class: 'progress-label' }));
    }
    const fill = this.root.querySelector<HTMLDivElement>('.progress-fill');
    const lab = this.root.querySelector<HTMLDivElement>('.progress-label');
    if (fill) fill.style.width = `${Math.round(progress * 100)}%`;
    if (lab) lab.textContent = label;
  }

  menu(): void {
    const s = this.settings();
    const modeBtn = (m: 'kbm' | 'hands', key: I18nKey) =>
      h('button', { class: `toggle ${s.inputMode === m ? 'on' : ''}`, onclick: () => { this.actions.setInputMode(m); this.menu(); } }, t(key));
    this.mount(
      'menu',
      h('h1', { class: 'logo' }, t('title')),
      h('p', { class: 'tagline' }, t('subtitle')),
      h('div', { class: 'cards' },
        h('button', { class: 'card card-wide', onclick: () => this.trainingMenu() }, iconEl('training', '', 'card-icon'), h('div', { class: 'card-title' }, t('menu.training')), h('div', { class: 'card-desc' }, t('menu.training.desc'))),
        h('button', { class: 'card', onclick: () => this.sandboxMenu(() => this.menu()) }, iconEl('sandbox', '', 'card-icon'), h('div', { class: 'card-title' }, t('menu.sandbox')), h('div', { class: 'card-desc' }, t('menu.sandbox.desc'))),
        h('button', { class: 'card', onclick: () => this.duelMenu() }, iconEl('duel', '', 'card-icon'), h('div', { class: 'card-title' }, t('menu.duel')), h('div', { class: 'card-desc' }, t('menu.duel.desc'))),
      ),
      h('div', { class: 'input-choice' }, h('span', {}, t('menu.input')), modeBtn('kbm', document.documentElement.classList.contains('touch-on') ? 'menu.input.touch' : 'menu.input.kbm'), modeBtn('hands', 'menu.input.hands')),
      h('div', { class: 'row' }, this.btn(t('menu.settings'), () => this.settingsScreen(() => this.menu()), 'ghost'), this.btn(t('menu.help'), () => this.help(() => this.menu()), 'ghost')),
    );
  }

  /** Dove giocare la sandbox: un luogo per scheda (periferia, città…). Ricorda l'ultimo scelto. */
  sandboxMenu(back: () => void): void {
    const last = this.settings().sandboxWorld;
    const card = (p: SandboxPlace) =>
      h('button', { class: `card card-wide ${p.id === last ? 'card-last' : ''}`, onclick: () => this.actions.startSandbox(p.id) },
        iconEl('sandbox', '', 'card-icon'),
        h('div', { class: 'card-title' }, p.name),
        h('div', { class: 'card-desc' }, p.description),
      );
    this.mount(
      'places',
      h('h2', {}, t('sandbox.pick')),
      h('p', { class: 'panel-sub' }, t('sandbox.sub')),
      // ── preparazione: classe, patto e nemici (prima del luogo: cliccare un luogo fa partire la sandbox) ──
      h('div', { class: 'loadout' },
        this.grimoireBox('sandbox'),
        classPicker(this.vowChoices?.() ?? [], this.settings().playerVow, (id) => { this.actions.updateSettings({ playerVow: id }); this.sandboxMenu(back); }, 'vow.pick'),
        // modulo A: maghi nemici (nessuno / facile / intermedio / difficile)
        enemyChoice(this.settings().sandboxEnemies, (v) => this.actions.updateSettings({ sandboxEnemies: v })),
      ),
      h('div', { class: 'section-title' }, t('sandbox.place')),
      h('div', { class: 'cards cards-places' }, ...this.actions.sandboxPlaces().map(card)),
      h('div', { class: 'row panel-foot' }, this.btn(t('menu.back'), back, 'ghost')),
    );
  }

  /** I tre allenamenti: magie, percorso a ostacoli, rune. */
  trainingMenu(): void {
    const card = (course: 'spells' | 'parkour' | 'runes' | 'arts', icon: string) =>
      h('button', { class: 'card card-wide', onclick: () => this.actions.startTraining(course) },
        iconEl(icon, '', 'card-icon'),
        h('div', { class: 'card-title' }, t(`course.${course}` as I18nKey)),
        h('div', { class: 'card-desc' }, t(`course.${course}.desc` as I18nKey)),
      );
    this.mount(
      'training',
      h('h2', {}, t('menu.training.pick')),
      h('div', { class: 'cards' }, card('spells', 'fireball'), card('parkour', 'run'), card('runes', 'rune'), card('arts', 'duel')),
      this.btn(t('menu.back'), () => this.menu(), 'ghost'),
    );
  }

  duelMenu(prefillCode = '', ffaCode = ''): void {
    const input = h('input', { class: 'code-input', placeholder: t('duel.code'), maxLength: 6, value: prefillCode });
    const ffaInput = h('input', { class: 'code-input', placeholder: t('duel.code'), maxLength: 6, value: ffaCode });
    this.mount(
      'duel',
      h('h2', {}, t('menu.duel')),
      this.grimoireBox('duel'),
      h('div', { class: 'stack' },
        this.btn(t('duel.create'), () => this.actions.startDuel('create')),
        h('div', { class: 'row' }, input, this.btn(t('duel.join'), () => this.actions.startDuel('join', input.value.trim().toUpperCase()))),
        this.btn(t('duel.quick'), () => this.actions.startDuel('quick')),
        this.btn(t('duel.bot'), () => this.actions.startDuel('bot'), 'accent'),
      ),
      // tutti contro tutti: stessa schermata, stanza con più posti
      h('h3', {}, t('ffa.title')),
      h('p', { class: 'muted' }, t('ffa.desc', { max: PARTY_SEATS })),
      h('div', { class: 'stack' },
        this.btn(t('ffa.create'), () => this.actions.startFfa('create')),
        h('div', { class: 'row' }, ffaInput, this.btn(t('ffa.join'), () => this.actions.startFfa('join', ffaInput.value.trim().toUpperCase()))),
      ),
      this.btn(t('menu.back'), () => this.menu(), 'ghost'),
    );
    if (prefillCode) input.focus();
    else if (ffaCode) ffaInput.focus();
  }

  /** Scelta del grimorio (magie della partita); salva a ogni tocco. */
  private grimoireBox(mode: 'sandbox' | 'duel'): HTMLElement {
    const gr = this.grimoire;
    if (!gr) return h('div');
    return grimoirePicker({
      pool: gr.pool(),
      presets: gr.presets(),
      value: gr.current(),
      limits: GRIMOIRE_LIMITS,
      mode,
      onChange: (g) => this.actions.updateSettings({ grimoire: g }),
    });
  }

  info(text: string, extra?: Node, back?: () => void): void {
    this.mount('info', h('p', { class: 'big' }, text), extra ?? h('span'), back ? this.btn(t('menu.back'), back, 'ghost') : h('span'));
  }

  settingsScreen(back: () => void): void {
    const s = this.settings();
    const row = (label: string, control: Node) => h('label', { class: 'setting' }, h('span', {}, label), control);
    const select = <T extends string>(value: T, options: Array<[T, string]>, onChange: (v: T) => void) => {
      const el = h('select', { onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T) });
      for (const [v, l] of options) el.append(h('option', { value: v, selected: v === value }, l));
      return el;
    };
    const range = (value: number, min: number, max: number, step: number, onChange: (v: number) => void) =>
      h('input', { type: 'range', min, max, step, value, oninput: (e: Event) => onChange(Number((e.target as HTMLInputElement).value)) });
    const check = (value: boolean, onChange: (v: boolean) => void) =>
      h('input', { type: 'checkbox', checked: value, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) });
    const up = (p: Partial<Settings>) => this.actions.updateSettings(p);
    this.mount(
      'settings',
      h('h2', {}, t('menu.settings')),
      h('div', { class: 'settings-grid' },
        row(t('settings.theme'), select(s.theme, this.themes().map((th) => [th.id, loc(th.name)]), (v) => up({ theme: v }))),
        row(t('settings.quality'), select(s.quality, [['low', t('settings.quality.low')], ['medium', t('settings.quality.medium')], ['high', t('settings.quality.high')]], (v) => up({ quality: v }))),
        row(t('settings.language'), select(s.language, [['it', 'Italiano'], ['en', 'English']], (v) => { up({ language: v }); this.settingsScreen(back); })),
        row(t('settings.name'), h('input', { value: s.playerName, maxLength: 16, onchange: (e: Event) => up({ playerName: (e.target as HTMLInputElement).value || 'Mago' }) })),
        row(t('settings.hand'), select(s.dominantHand, [['Right', t('settings.hand.Right')], ['Left', t('settings.hand.Left')]], (v) => up({ dominantHand: v }))),
        row(t('settings.offHand'), select(s.offHandMode === 'spells' ? 'free' : s.offHandMode, [['free', t('settings.offHand.free')], ['shield', t('settings.offHand.shield')]], (v) => up({ offHandMode: v }))),
        row(t('settings.sensitivity'), range(s.mouseSensitivity, 0.2, 3, 0.1, (v) => up({ mouseSensitivity: v }))),
        row(t('settings.fov'), range(s.fov, 60, 95, 1, (v) => up({ fov: v }))),
        row(t('settings.volume'), range(s.volume, 0, 1, 0.05, (v) => up({ volume: v }))),
        row(t('settings.reduceFlashes'), check(s.reduceFlashes, (v) => up({ reduceFlashes: v }))),
        row(t('settings.cameraShake'), check(s.cameraShake, (v) => up({ cameraShake: v }))),
        row(t('settings.showWebcam'), check(s.showWebcam, (v) => up({ showWebcam: v }))),
        row(t('settings.exposure'), select(s.webcamExposure, [['fixed', t('settings.exposure.fixed')], ['auto', t('settings.exposure.auto')]], (v) => up({ webcamExposure: v }))),
        row(t('settings.headLook'), check(s.headLook, (v) => up({ headLook: v }))),
        row(t('settings.eyeLook'), check(s.eyeLook, (v) => up({ eyeLook: v }))),
        row(t('settings.headSpeed'), range(s.headLookSpeed, 0.3, 2.5, 0.1, (v) => up({ headLookSpeed: v }))),
        row(t('settings.headDead'), range(s.headDeadZone, 3, 15, 1, (v) => up({ headDeadZone: v }))),
        row(t('settings.handRescue'), check(s.handRescue, (v) => up({ handRescue: v }))),
        row(t('settings.armRun'), check(s.armRun, (v) => up({ armRun: v }))),
        row(t('settings.showStats'), check(s.showStats, (v) => up({ showStats: v }))),
      ),
      h('div', { class: 'row' },
        this.btn(t('settings.recalibrate'), () => this.actions.recalibrate(), 'ghost'),
        ...(s.headLook ? [this.btn(t('settings.recenterHead'), () => this.actions.recenterHead(), 'ghost')] : []),
        this.btn(t('menu.back'), back),
      ),
    );
  }

  help(back: () => void): void {
    const touch = document.documentElement.classList.contains('touch-on');
    // una scheda per modo di gioco; si apre su quello in uso
    const start: ControlsTab = this.settings().inputMode === 'hands' ? 'hands' : touch ? 'touch' : 'kbm';
    const tabs: ControlsTab[] = touch ? ['touch', 'kbm', 'hands'] : ['kbm', 'hands', 'touch'];
    const slot = h('div', { class: 'ctl-slot' }, controlsBody(start));
    const buttons: HTMLButtonElement[] = [];
    const pick = (tab: ControlsTab, b: HTMLButtonElement) => {
      for (const o of buttons) o.classList.toggle('on', o === b);
      slot.replaceChildren(controlsBody(tab));
    };
    for (const tab of tabs) {
      const b: HTMLButtonElement = h('button', { class: `toggle ${tab === start ? 'on' : ''}`, onclick: () => pick(tab, b) }, t(`ctl.tab.${tab}` as I18nKey));
      buttons.push(b);
    }
    this.mount('help', h('h2', {}, t('help.title')), h('div', { class: 'ctl-tabs' }, ...buttons), slot, h('div', { class: 'row panel-foot' }, this.btn(t('menu.back'), back, 'ghost')));
  }

  pause(): void {
    this.mount(
      'pause',
      h('h2', {}, t('pause.title')),
      h('div', { class: 'stack' },
        this.btn(t('pause.resume'), () => this.actions.resume(), 'accent'),
        ...(this.actions.inSandbox() ? [this.btn(t('pause.place'), () => this.sandboxMenu(() => this.pause()))] : []),
        // modulo A: maghi nemici, cambiabili a partita in corso
        ...(this.actions.inSandbox() ? [enemyChoice(this.settings().sandboxEnemies, (v) => this.actions.updateSettings({ sandboxEnemies: v }))] : []),
        ...(this.settings().headLook ? [this.btn(t('settings.recenterHead'), () => this.actions.recenterHead())] : []),
        this.btn(t('menu.settings'), () => this.settingsScreen(() => this.pause())),
        this.btn(t('menu.help'), () => this.help(() => this.pause())),
        this.btn(t('pause.menu'), () => this.actions.quitToMenu(), 'ghost'),
      ),
    );
  }

  consent(onAllow: () => void, onCancel: () => void): void {
    this.mount(
      'consent',
      h('h2', {}, t('consent.title')),
      h('p', {}, t('consent.body')),
      h('p', { class: 'muted' }, t('consent.tips')),
      h('div', { class: 'row' }, this.btn(t('consent.allow'), onAllow, 'accent'), this.btn(t('consent.cancel'), onCancel, 'ghost')),
    );
  }

  calibration(video: HTMLVideoElement | null): void {
    const box = h('div', { class: 'calib-video' });
    if (video) {
      const clone = video;
      clone.className = 'webcam-video';
      box.append(clone);
    }
    this.mount('calib', h('h2', {}, t('calib.title')), box, this.calibText, h('div', { class: 'progress' }, this.calibBar), this.btn(t('calib.skip'), () => this.actions.skipCalibration(), 'ghost'));
  }

  calibrationStep(step: CalibrationStep, progress: number, visible: boolean): void {
    this.calibText.textContent = visible ? t(`calib.${step}` as I18nKey) : `${t('calib.noHand')} — ${t(`calib.${step}` as I18nKey)}`;
    this.calibBar.style.width = `${Math.round(progress * 100)}%`;
  }

  error(text: string, retry?: { label: string; fn: () => void }, back?: () => void): void {
    this.mount('error', h('p', { class: 'big' }, text), h('div', { class: 'row' }, retry ? this.btn(retry.label, retry.fn, 'accent') : h('span'), back ? this.btn(t('menu.back'), back, 'ghost') : h('span')));
  }
}
