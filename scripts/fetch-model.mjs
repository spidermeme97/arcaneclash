// Scarica il modello Hand Landmarker in public/models per non dipendere dal CDN di Google in produzione.
import { mkdirSync, writeFileSync } from 'node:fs';
const url = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
mkdirSync('public/models', { recursive: true });
const res = await fetch(url);
if (!res.ok) { console.error('Download fallito:', res.status); process.exit(1); }
writeFileSync('public/models/hand_landmarker.task', Buffer.from(await res.arrayBuffer()));
console.log('Modello salvato in public/models/hand_landmarker.task');
