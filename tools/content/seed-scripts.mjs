// Writes the scripts the game bundles (src/core/baseScripts.ts: design/narrative/scripts/*.md
// without the README and the held scenes) to <out dir> as <first script id>.md, the names the
// script server keeps them under (docs/superpowers/specs/2026-12-21-script-server-design.md §8).
//   node tools/content/seed-scripts.mjs <out dir>
// .github/workflows/script-server.yml uploads each to funch/upload/scripts/ when no file of that
// name is there yet. Also writes <out dir>/sources.json, each file name's md in the repository
// (for tools/content/refresh-scripts.mjs). Prints a count only.
import { register } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

register('../balance/core-loader.mjs', import.meta.url);
const core = (p) => import(new URL(`../../src/core/${p}.ts`, import.meta.url).href);
const { scriptSources } = await core('baseScripts');
const { scriptIdOf } = await core('scriptMd');

const [outDir] = process.argv.slice(2);
if (!outDir) {
  console.error('usage: node tools/content/seed-scripts.mjs <out dir>');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
let n = 0;
const sources = {};
for (const [path, md] of Object.entries(scriptSources)) {
  const id = scriptIdOf(md);
  if (!id || !NAME.test(id)) {
    console.error(`${path.replace(/^(\.\.\/)+/, '')}: no script id the server can use as a file name`);
    process.exit(1);
  }
  writeFileSync(join(outDir, `${id}.md`), md);
  // The glob's key is relative to src/core: the repository path is what is left after the ../ steps.
  sources[`${id}.md`] = path.replace(/^(\.\.\/)+/, '');
  n++;
}
writeFileSync(join(outDir, 'sources.json'), JSON.stringify(sources));
console.log(`scripts to seed: ${n}`);
