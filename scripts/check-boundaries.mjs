// Verifica i confini tra moduli (gira in CI con `npm run check`).
//  · src/kernel non importa librerie esterne né il resto del gioco
//  · content/ importa solo dall'SDK (src/sdk.ts)
//  · gli import "di tipo" (import type) sono sempre permessi
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';

const ROOT = process.cwd();
const RULES = [
  {
    name: 'kernel puro',
    files: 'src/kernel',
    forbid: (spec, abs) => /^(three|@dimforge|@mediapipe)/.test(spec) || (abs && !abs.startsWith(join(ROOT, 'src/kernel'))),
  },
  {
    name: 'nucleo di combattimento puro',
    files: 'src/combat',
    forbid: (spec, abs) => !spec.startsWith('.') || (abs && !abs.startsWith(join(ROOT, 'src/combat')) && !abs.startsWith(join(ROOT, 'src/kernel'))),
  },
  {
    name: 'contenuti solo tramite SDK',
    files: 'content',
    forbid: (spec, abs) => !!abs && abs.startsWith(join(ROOT, 'src')) && !abs.startsWith(join(ROOT, 'src/sdk')) && !abs.startsWith(join(ROOT, 'src/game/context')),
  },
  {
    name: 'gli adattatori non dipendono dal gameplay',
    files: 'src/adapters',
    forbid: (_spec, abs) => !!abs && (abs.startsWith(join(ROOT, 'src/gameplay')) || abs.startsWith(join(ROOT, 'src/game/app'))),
  },
];

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|mts|js|mjs)$/.test(f) ? [p] : [];
  });
}

let errors = 0;
for (const rule of RULES) {
  for (const file of walk(join(ROOT, rule.files))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/^\s*import\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
      if (m[1]) continue;
      const spec = m[2];
      const abs = spec.startsWith('.') ? resolve(dirname(file), spec) : null;
      if (rule.forbid(spec, abs)) {
        console.error(`✗ [${rule.name}] ${relative(ROOT, file)} importa "${spec}"`);
        errors++;
      }
    }
  }
}
// Determinismo (come tests/architecture.test.ts di WoC): il nucleo di combattimento non usa
// caso né orologio di sistema, così due client e un replay danno lo stesso risultato.
for (const file of walk(join(ROOT, 'src/combat'))) {
  const src = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
  for (const banned of ['Math.random', 'Date.now', 'performance.now', 'setTimeout', 'document.', 'window.']) {
    if (src.includes(banned)) {
      console.error(`✗ [nucleo deterministico] ${relative(ROOT, file)} usa ${banned}`);
      errors++;
    }
  }
}
if (errors) {
  console.error(`\n${errors} violazioni dei confini tra moduli`);
  process.exit(1);
}
console.log('✓ confini tra moduli rispettati');
