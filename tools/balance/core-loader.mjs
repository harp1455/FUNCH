// Lets plain Node (22.18+, TypeScript type stripping on by default) import src/core as Vite does:
// a relative import without an extension resolves to its `.ts` file, and a `.json` import
// (data/*.json, imported without an attribute in the source) loads as a module exporting it.
// Registered by sim.mjs (battle-sim.mjs, ult-sim.mjs); core only, so nothing here knows of Phaser or the browser.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Files of the scripts folder that stay out of the game: the README and the held scripts (mirror of the negative globs in src/core/baseScripts.ts). */
const HELD = /^(README\.md|ch1-02-.*\.md|ch1-04-.*\.md)$/;

/** Node resolve hook: `./x` → `./x.ts` when that file exists. */
export async function resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$|\.json$/.test(specifier) && context.parentURL) {
    const url = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
  }
  return next(specifier, context);
}

/** Node load hook: baseScripts.ts is generated from the md folder; a `.json` file becomes `export default <its parsed text>`. */
export async function load(url, context, next) {
  // src/core/baseScripts.ts bundles the md scripts with Vite's import.meta.glob; here the same
  // Record (path as the glob writes it -> md text) is read from disk.
  if (url.endsWith('/src/core/baseScripts.ts')) {
    const dir = new URL('../../design/narrative/scripts/', url);
    const sources = {};
    for (const f of readdirSync(fileURLToPath(dir)).filter((n) => n.endsWith('.md') && !HELD.test(n)).sort()) {
      sources[`../../design/narrative/scripts/${f}`] = readFileSync(fileURLToPath(new URL(f, dir)), 'utf8');
    }
    return { format: 'module', source: `export const scriptSources = ${JSON.stringify(sources)};`, shortCircuit: true };
  }
  if (url.endsWith('.json')) {
    const json = readFileSync(fileURLToPath(url), 'utf8');
    return { format: 'module', source: `export default ${json};`, shortCircuit: true };
  }
  return next(url, context);
}
