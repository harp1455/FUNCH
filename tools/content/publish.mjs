// Builds a content release from a copy of the server's upload folder (docs/handoff/06-distribution.md).
//   node tools/content/publish.mjs <upload dir> <out dir> <version>
// Reads <upload dir>/pack.json (optional), <upload dir>/art/*.webp|png, <upload dir>/sound/*.mp3|m4a|ogg, the author's season files
// <upload dir>/seasons/*.json (each a part of a pack, added to pack.json by src/core/uploadSeasons.ts;
// an id pack.json or another season file already has stops the release) and the script server's
// <upload dir>/scripts/*.md (read into the pack by src/core/uploadScripts.ts, over pack.json's
// scripts of the same id, with the season files' characters among the speakers), builds the release with src/core/distribution.ts buildRelease (pack id and minimum app version from data/config.json
// meta), checks the pack the game would boot with (boot.ts packProblems over the base pack) and
// its season events (events.ts eventProblems: the game would leave a bad one out, so the author
// fixes it first), and writes every file to <out dir> under its release path, manifest.json last.
// The checks and the lines a failed one prints are src/core/publishCheck.ts checkUpload, which
// the unit tests run too (tests/unit/content/seasonGuide.test.ts holds the 09 guide's §9 to them).
// The workflow (.github/workflows/content.yml) uploads <out dir>. Its log is public: it prints
// counts and content ids, never file contents or names: checkUpload prints only the lines its checks
// write, never an engine's error message (JSON.parse's quotes the file). After the release line it
// lists the md scripts that still have frame (✎) lines to write (src/core/publishCheck.ts
// frameMarksLog: a script id and its line numbers each, then the totals; nothing when there are
// none), a notice that never stops the release and, like the rest, never prints a line's text.
// Exit 1 when pack.json is not JSON, a season file or a script md cannot be read, the pack would
// not boot, or a season event has a problem.
import { register } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

register('../balance/core-loader.mjs', import.meta.url);
const core = (p) => import(new URL(`../../src/core/${p}.ts`, import.meta.url).href);
const { buildRelease, SOUND_MAX_BYTES } = await core('distribution');
const { loadBasePack } = await core('content');
const { checkUpload, frameMarksLog } = await core('publishCheck');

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
const check = checkUpload(loadBasePack, files, { packId: meta.contentPackId, version });
if (!check.ok) {
  // The lines name content ids and a file's place in the list, never a file's name or its text.
  console.error(check.log.join('\n'));
  process.exit(1);
}
const { upload, seasons, scripts, frames, pack: installed } = check;
const release = await buildRelease({ packId: meta.contentPackId, version, minAppVersion: meta.appVersion, upload });
for (const f of release.files) {
  const p = join(outDir, ...f.path.split('/'));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.data);
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(release.manifest, null, 2));
const pictures = release.files.filter((f) => f.path.startsWith('art/')).length;
const sounds = release.files.filter((f) => f.path.startsWith('sound/')).length;
const bytes = release.files.reduce((n, f) => n + f.data.length, 0);
const packFrom = files.some((f) => f.name === 'pack.json') ? 'from the upload folder' : scripts + seasons > 0 ? 'made for the season files and scripts' : '(empty)';
console.log(`release ${version}: ${pictures} pictures, ${sounds} sounds, ${seasons} season files, ${scripts} scripts from md, pack.json ${packFrom}, ${Object.keys(installed.events ?? {}).length} season events, ${(bytes / 1024).toFixed(0)} KB; ${release.skipped.length} files left out (raw_ originals, other formats of a sound, and names that are not pictures or sounds)`);
// Counts only, never a file's name: the log is public.
if (release.refused.tooBig > 0) console.log(`::warning::${release.refused.tooBig} sounds left out: over ${SOUND_MAX_BYTES / 1024 / 1024} MiB (a phone cannot fetch them)`);
if (release.refused.notSound > 0) console.log(`::warning::${release.refused.notSound} sounds left out: the bytes are not the sound type the name says`);
// Script ids and line numbers only, never a line's text: frames still to write, not a failure.
for (const line of frameMarksLog(frames)) console.log(line);
