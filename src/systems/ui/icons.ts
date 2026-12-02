// Icone vettoriali degli incantesimi, delle aure e del menu (nessuna emoji).
// Incantesimi, combo e aure usano le icone piene di game-icons.net (gameIcons.ts, CC BY 3.0);
// il resto è disegnato qui a tratto unico su griglia 24×24. Tutte si colorano con currentColor.
import { GAME_ICONS } from './gameIcons';

const ICONS: Record<string, string> = {
  fireball:
    '<path d="M12 21c-3.9 0-6.5-2.7-6.5-6.2 0-2.6 1.4-4.4 2.9-5.9.3 1.6 1.1 2.6 2.1 3.1-.3-3.4 1.2-6.4 4.3-9 .3 2.6 1.4 4.3 2.7 5.8 1.3 1.5 1.9 3.3 1.9 5.2C19.4 18.1 16.4 21 12 21z"/><path d="M12 21c-1.8 0-3-1.2-3-2.8 0-1.5 1-2.5 2.1-3.3.2 1 .7 1.6 1.4 1.9.1-1.2.6-2.2 1.6-3 .3 1 .9 1.8 1.2 2.6.6 1.7-.7 4.6-3.3 4.6z"/>',
  lightning: '<path d="M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6l1.5-8z"/>',
  wind: '<path d="M3 8.5h11a3 3 0 1 0-3-3"/><path d="M3 12.5h15a3 3 0 1 1-3 3"/><path d="M3 16.5h7"/>',
  frost:
    '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6"/><path d="m9.5 3.8 2.5 2.4 2.5-2.4M9.5 20.2l2.5-2.4 2.5 2.4M3.5 10.4l3.3.9-.9 3.3M20.5 13.6l-3.3-.9.9-3.3M5.9 9.4l-.9 3.3M18.1 14.6l.9-3.3"/>',
  singularity:
    '<path d="M12 12m-2.2 0a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0"/><path d="M12 4.5c4.6 0 7.5 3.3 7.5 7.1"/><path d="M19.5 12c0 4.6-3.3 7.5-7.1 7.5"/><path d="M12 19.5c-4.6 0-7.5-3.3-7.5-7.1"/><path d="M4.5 12c0-4.6 3.3-7.5 7.1-7.5"/>',
  tornado: '<path d="M3 4h18M5 8h14M7.5 12h9.5M9 16h6.5M10.5 20h3"/>',
  growth:
    '<path d="M12 21v-9"/><path d="M12 12c0-4 2.6-6.6 7-7 .1 4.4-2.6 7-7 7z"/><path d="M12 15.5c0-3.2-2.1-5.3-5.6-5.6-.1 3.5 2.1 5.6 5.6 5.6z"/><path d="M7 21h10"/>',
  time: '<path d="M6 3h12M6 21h12"/><path d="M7.5 3c0 4.5 4.5 5.5 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 5.5-4.5 9s4.5 4.5 4.5 9"/><path d="M9.5 19h5"/>',
  ward: '<path d="M12 2.8 4.5 5.6v5.6c0 4.7 3.1 8.4 7.5 10 4.4-1.6 7.5-5.3 7.5-10V5.6L12 2.8z"/><path d="m8.8 12 2.3 2.3 4.2-4.6"/>',
  training: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/>',
  sandbox:
    '<path d="M4 20h16"/><path d="M6 20v-7l3-2.5 3 2.5v7"/><path d="M12 20v-9.5L16.5 7 20 10v10"/><path d="M8 16h2M14.5 13h2"/>',
  'combo-steam': '<path d="M8 20c-2-2 2-3 0-5s2-3 0-5M12 20c-2-2 2-3 0-5s2-3 0-5M16 20c-2-2 2-3 0-5s2-3 0-5"/><path d="M6 4.5h12"/>',
  'combo-shatter': '<path d="M12 3 7 9l5 12 5-12-5-6z"/><path d="M7 9h10M12 3v6M9.5 15 12 9l2.5 6"/><path d="M3 5l2 1.5M21 5l-2 1.5M3.5 15l2-.8M20.5 15l-2-.8"/>',
  'combo-firestorm': '<path d="M4 6h12a3 3 0 1 0-3-3"/><path d="M12 21c-2.8 0-4.6-1.9-4.6-4.4 0-1.8 1-3.1 2-4.1.2 1.1.8 1.8 1.5 2.2-.2-2.4.9-4.5 3-6.3.2 1.8 1 3 1.9 4.1.9 1 1.3 2.3 1.3 3.6 0 2.7-2.1 4.9-5.1 4.9z"/>',
  arc: '<path d="M6 3c5 4 5 14 0 18"/><path d="M6 3l0 18"/><path d="M6 12h13"/><path d="m16 9 3 3-3 3"/><path d="M11 10.5 9.8 12l1.2 1.5"/>',
  shockwave: '<circle cx="12" cy="12" r="2.2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M4.6 4.6a10.5 10.5 0 0 0 0 14.8M19.4 4.6a10.5 10.5 0 0 1 0 14.8"/>',
  run: '<circle cx="14.5" cy="4.5" r="1.8"/><path d="m9 21 2.5-5.5L14 17v4"/><path d="M6.5 12.5 9 9.5l4 .5 2.5 3 3 .5"/><path d="M11.5 15.5 13 10"/><path d="M3 8h3M2 11.5h3"/>',
  rune: '<circle cx="12" cy="12" r="9"/><path d="M10 6.5v11"/><path d="M10 6.5l4 3-4 3 4.5 5"/>',
  restart: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 3.5v3.7h3.7"/>',
  skip: '<path d="m5 5 8 7-8 7V5z"/><path d="M17.5 5v14"/>',
  // ── magie del grimorio esteso ──
  crimson: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
  threshold: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5" stroke-dasharray="2 2.2"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
  cleave: '<path d="M4 20 20 4"/><path d="M14 4h6v6"/><path d="M6.5 13.5 3 17M10.5 17.5 7 21"/>',
  blades: '<path d="M4 6l16 4M4 12h16M4 18l16-4"/><path d="M7 3.5 9 20.5M15 3.5 17 20.5"/>',
  bind: '<path d="M4 9c2.5-3 5-3 8 0s5.5 3 8 0"/><path d="M4 15c2.5-3 5-3 8 0s5.5 3 8 0"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  swap: '<path d="M5 8h13l-3.5-3.5"/><path d="M19 16H6l3.5 3.5"/>',
  hound: '<path d="M4 16c1-4 3.5-6 7-6h3l2.5-3 1 3 2.5 1.5-1 2.5h-3l-2 3"/><path d="M7 16v3M12 16v3M4 16h12"/>',
  nail: '<path d="M8 4h8"/><path d="M12 4v13l-1.5 3.5h3L12 17"/><path d="M6 13.5c-1.6 1.2-1.6 3.8 0 5M18 13.5c1.6 1.2 1.6 3.8 0 5"/>',
  'm-heart': '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>',
  'm-vigor': '<path d="M13 2.5 5.5 13.5H11l-1 8 7.5-11H12l1-8Z"/>',
  'm-resonance': '<path d="M3 19h18"/><path d="M5 19a7 7 0 0 1 14 0"/><path d="M8.5 19a3.5 3.5 0 0 1 7 0"/><path d="M12 4v3M5.6 6.6l2 2M18.4 6.6l-2 2"/>',
  'm-chant': '<path d="M12 3 5 7v10l7 4 7-4V7l-7-4Z"/><path d="M12 8v8M9 10.5l3-2.5 3 2.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8L12 3z"/>',
  duel: '<path d="M4 4l9.5 9.5M14 14l2.5 2.5M15 18.5l3.5-3.5M17.5 17.5 20 20"/><path d="M20 4l-9.5 9.5M10 14l-2.5 2.5M9 18.5 5.5 15M6.5 17.5 4 20"/>',
  // ── upgrade: comandi (schermata Comandi) ──
  move: '<path d="M12 3v18M3 12h18"/><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  look: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  jump: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 20h16"/>',
  dash: '<path d="M6 12h12"/><path d="m14 7 5 5-5 5"/><path d="M2.5 8.5h5M2.5 15.5h5"/>',
  turn: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>',
  camera: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8.5 7 10 4h4l1.5 3"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  joystick: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2"/>',
  swipe: '<path d="M4 12h16"/><path d="m16 8 4 4-4 4M8 8l-4 4 4 4"/>',
  tap: '<circle cx="12" cy="12" r="2.6"/><circle cx="12" cy="12" r="6.5" opacity=".6"/><circle cx="12" cy="12" r="10" opacity=".3"/>',
  hand: '<path d="M7 13V6.5a1.5 1.5 0 0 1 3 0V12M10 11V4.5a1.5 1.5 0 0 1 3 0V11M13 11V5.5a1.5 1.5 0 0 1 3 0V12M16 12V8.5a1.5 1.5 0 0 1 3 0V14c0 4-2.8 7-7 7-3 0-4.7-1.4-6.3-3.6L3.6 14.5a1.5 1.5 0 0 1 2.4-1.8L7 14"/>',
  pinch: '<path d="M8 20c-2.5-2-3.5-4.5-3.5-7.5V9a1.5 1.5 0 0 1 3 0v3"/><path d="M7.5 9V5a1.5 1.5 0 0 1 3 0v5"/><circle cx="14.5" cy="8.5" r="3"/><path d="M10.5 10.5c1 1.4 2.5 2 4 1.5M13 20c2.8-1 4.5-3.5 4.5-7"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 3v6"/>',
};

/** Markup SVG dell'icona (stringa fissa del nostro codice, mai input esterno). */
export function iconSvg(id: string): string | null {
  const gi = GAME_ICONS[id];
  if (gi) return `<svg viewBox="0 0 512 512" width="24" height="24" fill="currentColor" aria-hidden="true">${gi[2]}</svg>`;
  const body = ICONS[id];
  if (!body) return null;
  return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** Elemento icona: SVG se conosciuto, altrimenti un cerchio neutro (niente emoji nell'interfaccia). */
export function iconEl(id: string, fallback: string, cls = 'icon'): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = cls;
  const svg = iconSvg(id);
  // il simbolo testuale del contenuto non si mostra più: l'interfaccia usa solo icone disegnate
  void fallback;
  span.innerHTML = svg ?? iconSvg('info')!.replace('<circle cx="12" cy="7.8" r=".6" fill="currentColor"/>', '').replace('<path d="M12 11v5.5"/>', '');
  return span;
}
