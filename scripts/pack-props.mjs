// Strumento una tantum (non serve per giocare): rigenera public/props/nature.glb dai GLB originali CC0.
// Uso: npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 sharp
//      node scripts/pack-props.mjs public/props/nature.glb percorso/a/*.glb
// Unisce i modelli CC0 in un solo GLB leggero: un nodo radice per modello, texture condivise in WebP 512.
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mergeDocuments, dedup, prune, textureCompress, quantize, unpartition, flatten, join, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
import { basename } from 'node:path';
const [out, ...files] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = new Document();
const scene = doc.createScene('props');
for (const f of files) {
  const src = await io.read(f);
  const map = mergeDocuments(doc, src);
  const key = basename(f, '.glb');
  const holder = doc.createNode(key);
  for (const s of src.getRoot().listScenes()) {
    const ms = map.get(s);
    for (const n of ms.listChildren()) holder.addChild(n);
    ms.dispose();
  }
  scene.addChild(holder);
}
await doc.transform(dedup(), weld(), prune(), unpartition(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82 }),
  quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
doc.getRoot().setDefaultScene(scene);
await io.write(out, doc);
console.log('ok', out);
