// Decides which of the script server's copies of the bundled scripts are brought up to the
// repository's md (src/core/scriptRefresh.ts planRefresh): a copy that is byte for byte an earlier
// git version of its md is replaced; a copy anybody edited (in the script editor) is kept; a name
// the server lacks is left alone (the seed adds it; someone may have deleted or moved it).
//   node tools/content/refresh-scripts.mjs <seed dir> <server dir> <plan file>
// <seed dir> is tools/content/seed-scripts.mjs's output (the md now, and sources.json); <server dir>
// holds the server's copies by the same names (a name it lacks: none on the server). Writes the
// plan, one "<action> <name>" a line, to <plan file>, and prints only counts and the ids of the
// kept edited copies (the bundled scripts' ids, which the repository already shows). Needs the
// whole git history (actions/checkout fetch-depth: 0).
import { register } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

register('../balance/core-loader.mjs', import.meta.url);
const { planRefresh } = await import(new URL('../../src/core/scriptRefresh.ts', import.meta.url).href);

const [seedDir, serverDir, planFile] = process.argv.slice(2);
if (!seedDir || !serverDir || !planFile) {
  console.error('usage: node tools/content/refresh-scripts.mjs <seed dir> <server dir> <plan file>');
  process.exit(2);
}
const sources = JSON.parse(readFileSync(join(seedDir, 'sources.json'), 'utf8'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * Every text the md had on the main line (the first parents of HEAD), where the seed copied it
 * from, merge results included: the paths it had are taken from `git log --follow` (renames), the
 * commits from `git rev-list --first-parent` over those paths, and each commit's text from
 * `git show`, under whichever of the paths it had there.
 */
function pastVersions(path) {
  const paths = new Set([path]);
  for (const line of git('log', '--follow', '--format=', '--name-only', '--', path).split('\n')) {
    if (line.trim() !== '') paths.add(line.trim());
  }
  const commits = git('rev-list', '--first-parent', 'HEAD', '--', ...paths).split('\n').filter(Boolean);
  const out = new Set();
  for (const c of commits) {
    for (const p of paths) {
      try { out.add(git('show', `${c}:${p}`)); } catch { /* not at that path in that commit */ }
    }
  }
  return [...out];
}

const entries = readdirSync(seedDir).filter((f) => f.endsWith('.md')).sort().map((name) => ({
  name,
  current: readFileSync(join(seedDir, name), 'utf8'),
  server: existsSync(join(serverDir, name)) ? readFileSync(join(serverDir, name), 'utf8') : null,
  past: sources[name] ? pastVersions(sources[name]) : [],
}));
const plan = planRefresh(entries);
writeFileSync(planFile, plan.map((p) => `${p.action} ${p.name}`).join('\n') + '\n');
const count = (a) => plan.filter((p) => p.action === a).length;
console.log(`to refresh: ${count('refresh')}, already the same: ${count('same')}, edited and kept: ${count('edited')}, not on the server (left alone): ${count('absent')}`);
const edited = plan.filter((p) => p.action === 'edited').map((p) => p.name.replace(/\.md$/, ''));
if (edited.length > 0) console.log(`kept as edited: ${edited.join(', ')}`);
