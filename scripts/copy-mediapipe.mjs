// Copia i file WASM di MediaPipe in public/ così sono serviti dal nostro dominio (niente CDN).
import { cpSync, mkdirSync, existsSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm';
const dst = 'public/mediapipe/wasm';
if (!existsSync(src)) { console.warn('[copy-mediapipe] pacchetto non trovato, salto'); process.exit(0); }
mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true });
console.log('[copy-mediapipe] WASM copiati in', dst);
