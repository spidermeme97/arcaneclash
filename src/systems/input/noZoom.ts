// Niente zoom della pagina sui telefoni (soprattutto Safari su iPhone, che ignora user-scalable=no):
// in partita un doppio tocco veloce su Lancia o un pizzico a due dita non devono ingrandire lo schermo.
//  · gesturestart/change/end (pizzico di Safari): sempre bloccati
//  · dblclick: bloccato
//  · secondo tocco ravvicinato (doppio tocco = zoom): bloccato solo sui comandi di gioco, così nei menu
//    i pulsanti continuano a ricevere il click (lì basta touch-action: manipulation nel CSS)
//  · più dita che si muovono sui comandi di gioco: niente pizzico
// I comandi touch usano i pointer event: bloccare i touch event non toglie nulla al gioco.

/** Intervallo (ms) entro cui un secondo tocco conta come doppio tocco. */
export const DOUBLE_TAP_MS = 350;

export interface ZoomGuardTarget {
  addEventListener(type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void;
  removeEventListener(type: string, fn: (e: Event) => void, opts?: EventListenerOptions): void;
}

export function lockPageZoom(target: ZoomGuardTarget, isGameTarget: (t: EventTarget | null) => boolean): () => void {
  const opts: AddEventListenerOptions = { passive: false };
  let lastEnd = -Infinity;
  const block = (e: Event) => e.preventDefault();
  const onTouchEnd = (e: Event) => {
    const now = e.timeStamp;
    const quick = now - lastEnd < DOUBLE_TAP_MS;
    lastEnd = now;
    if (quick && isGameTarget(e.target)) e.preventDefault();
  };
  const onTouchMove = (e: Event) => {
    const touches = (e as TouchEvent).touches;
    if (touches && touches.length > 1 && isGameTarget(e.target)) e.preventDefault();
  };
  const list: Array<[string, (e: Event) => void]> = [
    ['gesturestart', block],
    ['gesturechange', block],
    ['gestureend', block],
    ['dblclick', block],
    ['touchend', onTouchEnd],
    ['touchmove', onTouchMove],
  ];
  for (const [type, fn] of list) target.addEventListener(type, fn, opts);
  return () => {
    for (const [type, fn] of list) target.removeEventListener(type, fn);
  };
}

/** Comandi e scena di gioco (non i menu): dove un doppio tocco non deve mai fare zoom. */
export function isGameSurface(t: EventTarget | null): boolean {
  const el = t as Element | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.closest('.screens, .match-end')) return false;
  return !!el.closest('.touch-ui, .hud, canvas, #app');
}
