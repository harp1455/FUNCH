// Builds a content release from a copy of the server's upload folder (docs/handoff/06-distribution.md).
//   node tools/content/publish.mjs <upload dir> <out dir> <version>
// Reads <upload dir>/pack.json (optional), <upload dir>/art/*.webp|png and the script server's
// <upload dir>/scripts/*.md (read into the pack by src/core/uploadScripts.ts, over pack.json's
// scripts of the same id), builds the release with src/core/distribution.ts buildRelease (pack id and minimum app version from data/config.json
// meta), checks the pack the game would boot with (boot.ts packProblems over the base pack) and
// its season events (events.ts eventProblems: the game would leave a bad one out, so the author
// fixes it first), and writes every file to <out dir> under its release path, manifest.json last.
// Next to them it writes rules.json (distribution.ts releaseRules: the pack's battle data and
// events, no scripts, scenes or chapters) for the ranking server; no manifest lists it, so the
// game never downloads it. The workflow (.github/workflows/content.yml) uploads <out dir>. Its log
// is public: it prints counts and content ids, never file contents or names. Exit 1 when a script
// md cannot be read, the pack would not boot, or a season event has a problem.
import { register } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

register('../balance/core-loader.mjs', import.meta.url);
const core = (p) => import(new URL(`../../src/core/${p}.ts`, import.meta.url).href);
const { RULES_FILE, buildRelease, releaseRules } = await core('distribution');
const { packProblems } = await core('boot');
const { loadBasePack } = await core('content');
const { dropBadEvents } = await core('events');
const { mergePacks } = await core('packMerge');
const { defaultTuning } = await core('tuning');
const { withUploadScripts } = await core('uploadScripts');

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

const files = walk(uploadDir).map((name) => ({ name, data: new Uint8Array(readFileSync(join(uploadDir, name))) }));
let upload, scripts;
try {
  ({ upload, scripts } = withUploadScripts(loadBasePack(), files, { packId: meta.contentPackId, version }));
} catch (e) {
  // The message names the file by its place in the list and the line, never its name or text.
  console.error(`the uploaded scripts could not be read: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
const release = await buildRelease({ packId: meta.contentPackId, version, minAppVersion: meta.appVersion, upload });
const packFile = release.files.find((f) => f.path === 'pack.json');
let installed, problems;
try {
  installed = JSON.parse(new TextDecoder().decode(packFile.data));
  problems = packProblems(loadBasePack(), installed);
} catch (e) {
  problems = [`pack.json: ${e instanceof Error ? e.message : String(e)}`];
}
if (problems.length > 0) {
  // The problems name content ids, not content text.
  console.error(`pack.json would not boot (${problems.length} problems):\n${problems.slice(0, 20).join('\n')}`);
  process.exit(1);
}
// The game boots without a bad season event (boot.ts loadContent); a release must have none.
const eventProblems = dropBadEvents(mergePacks([loadBasePack(), installed]), defaultTuning).warnings;
if (eventProblems.length > 0) {
  // Like the pack's problems, these name ids, never an event's text.
  console.error(`pack.json has season events the game would leave out (${eventProblems.length} problems):\n${eventProblems.slice(0, 20).join('\n')}`);
  process.exit(1);
}
for (const f of release.files) {
  const p = join(outDir, ...f.path.split('/'));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.data);
}
const rules = releaseRules(installed, release.manifest);
writeFileSync(join(outDir, RULES_FILE), JSON.stringify(rules));
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(release.manifest, null, 2));
const pictures = release.files.filter((f) => f.path.startsWith('art/')).length;
const bytes = release.files.reduce((n, f) => n + f.data.length, 0);
const packFrom = files.some((f) => f.name === 'pack.json') ? 'from the upload folder' : scripts > 0 ? 'made for the scripts' : '(empty)';
console.log(`release ${version}: ${pictures} pictures, ${scripts} scripts from md, pack.json ${packFrom}, ${Object.keys(rules.events).length} season events, ${(bytes / 1024).toFixed(0)} KB; ${release.skipped.length} files left out (raw_ originals, and names that are not pictures); ${RULES_FILE} written for the ranking server (not in the manifest)`);
