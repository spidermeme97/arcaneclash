// Punto d'ingresso: crea l'App e la avvia. Tutta la composizione vive in src/game/app.ts.
// caratteri self-hosted (OFL): Cinzel per i titoli, Inter per l'interfaccia
import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/700.css';
import '@fontsource-variable/inter';
import './systems/ui/styles.css';
import { App } from './game/app';
import { log } from './kernel/log';

if (import.meta.env.DEV) log.level = 'debug';

const root = document.getElementById('app');
if (!root) throw new Error('#app mancante');

const app = new App(root);
// solo in sviluppo: l'App è raggiungibile dalla console e dai test nel browser (window.__manomagia)
if (import.meta.env.DEV) (window as unknown as { __manomagia?: App }).__manomagia = app;
app.boot().catch((err) => {
  log.error('main', 'errore fatale all\'avvio', err);
  root.innerHTML = `<div style="padding:40px;font-family:system-ui;color:#fff">Errore all'avvio: ${String(err)}</div>`;
});

window.addEventListener('error', (e) => log.error('window', e.message));
window.addEventListener('unhandledrejection', (e) => log.error('window', `promessa rifiutata: ${String(e.reason)}`));
