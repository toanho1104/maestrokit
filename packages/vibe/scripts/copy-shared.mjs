// Build step: copies the shared content listed in shared-content.json from packages/dev into this package.
// The copies are git-ignored and always replaced; a listed path missing from packages/dev stops the build.
import { cp, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const vibeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devRoot = path.resolve(vibeRoot, '..', 'dev');
const list = JSON.parse(await readFile(path.join(vibeRoot, 'shared-content.json'), 'utf8'));
if (!Array.isArray(list) || !list.every((p) => typeof p === 'string')) {
  console.error('shared-content.json must be an array of paths');
  process.exit(1);
}

const missing = [];
for (const rel of list) {
  try {
    await stat(path.join(devRoot, ...rel.split('/')));
  } catch {
    missing.push(rel);
  }
}
if (missing.length > 0) {
  console.error(`shared content missing from packages/dev: ${missing.join(', ')}`);
  process.exit(1);
}

for (const rel of list) {
  const target = path.join(vibeRoot, ...rel.split('/'));
  await rm(target, { recursive: true, force: true });
  await cp(path.join(devRoot, ...rel.split('/')), target, { recursive: true });
}
console.log(`copied ${list.length} shared paths from packages/dev`);
