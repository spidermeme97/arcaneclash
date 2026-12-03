// Scarica i modelli MediaPipe in public/models per non dipendere dal CDN di Google in produzione:
// mani (sempre), testa (Face Landmarker) e corpo (Pose Landmarker lite) per la visuale con la testa e la corsa con le braccia.
import { mkdirSync, writeFileSync } from 'node:fs';
const base = 'https://storage.googleapis.com/mediapipe-models';
const models = {
  'hand_landmarker.task': `${base}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
  'face_landmarker.task': `${base}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
  'pose_landmarker_lite.task': `${base}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
};
mkdirSync('public/models', { recursive: true });
for (const [name, url] of Object.entries(models)) {
  const res = await fetch(url);
  if (!res.ok) { console.error(`Download fallito (${name}):`, res.status); process.exit(1); }
  writeFileSync(`public/models/${name}`, Buffer.from(await res.arrayBuffer()));
  console.log('Modello salvato in public/models/' + name);
}
