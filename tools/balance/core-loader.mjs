// Lets plain Node (22.18+, TypeScript type stripping on by default) import src/core as Vite does:
// a relative import without an extension resolves to its `.ts` file, and a `.json` import
// (data/*.json, imported without an attribute in the source) loads as a module exporting it.
// Registered by ult-sim.mjs; core only, so nothing here knows of Phaser or the browser.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Node resolve hook: `./x` → `./x.ts` when that file exists. */
export async function resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$|\.json$/.test(specifier) && context.parentURL) {
    const url = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
  }
  return next(specifier, context);
}

/** Node load hook: a `.json` file becomes `export default <its parsed text>`. */
export async function load(url, context, next) {
  if (url.endsWith('.json')) {
    const json = readFileSync(fileURLToPath(url), 'utf8');
    return { format: 'module', source: `export default ${json};`, shortCircuit: true };
  }
  return next(url, context);
}
