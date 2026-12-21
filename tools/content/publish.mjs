// Builds a content release from a copy of the server's upload folder (docs/handoff/06-distribution.md).
//   node tools/content/publish.mjs <upload dir> <out dir> <version>
// Reads <upload dir>/pack.json (optional) and <upload dir>/art/*.webp|png, builds the release with
// src/core/distribution.ts buildRelease (pack id and minimum app version from data/config.json
// meta), checks the pack the game would boot with (boot.ts packProblems over the base pack), and
// writes every file to <out dir> under its release path, manifest.json last. The workflow
// (.github/workflows/content.yml) uploads <out dir>. Its log is public: it prints counts, never
// file contents. Exit 1 when the pack would not boot.
import { register } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

register('../balance/core-loader.mjs', import.meta.url);
const core = (p) => import(new URL(`../../src/core/${p}.ts`, import.meta.url).href);
const { buildRelease } = await core('distribution');
const { packProblems } = await core('boot');
const { loadBasePack } = await core('content');

const [uploadDir, outDir, version] = process.argv.slice(2);
if (!uploadDir || !outDir || !/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('usage: node tools/content/publish.mjs <upload dir> <out dir> <major.minor.patch>');
  process.exit(2);
}
const meta = JSON.parse(readFileSync(new URL('../../data/config.json', import.meta.url), 'utf8')).meta;

/** Every file under `dir`, as `/`-separated paths relative to it. */
function walk(dir) {
  const out = [];
  const visit = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) visit(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  visit(dir);
  return out.sort();
}

const upload = walk(uploadDir).map((name) => ({ name, data: new Uint8Array(readFileSync(join(uploadDir, name))) }));
const release = await buildRelease({ packId: meta.contentPackId, version, minAppVersion: meta.appVersion, upload });
const packFile = release.files.find((f) => f.path === 'pack.json');
let problems;
try {
  problems = packProblems(loadBasePack(), JSON.parse(new TextDecoder().decode(packFile.data)));
} catch (e) {
  problems = [`pack.json: ${e instanceof Error ? e.message : String(e)}`];
}
if (problems.length > 0) {
  // The problems name content ids, not content text.
  console.error(`pack.json would not boot (${problems.length} problems):\n${problems.slice(0, 20).join('\n')}`);
  process.exit(1);
}
for (const f of release.files) {
  const p = join(outDir, ...f.path.split('/'));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.data);
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(release.manifest, null, 2));
const pictures = release.files.filter((f) => f.path.startsWith('art/')).length;
const bytes = release.files.reduce((n, f) => n + f.data.length, 0);
console.log(`release ${version}: ${pictures} pictures, pack.json ${upload.some((f) => f.name === 'pack.json') ? 'from the upload folder' : '(empty)'}, ${(bytes / 1024).toFixed(0)} KB; ${release.skipped.length} files left out (names that are not pictures)`);
