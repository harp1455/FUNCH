// Test helper: the source files a src/core module reaches through its relative imports, read
// from disk, so a test can check that a module stays bundleable without Vite (no md scripts).
import { existsSync, readFileSync } from 'node:fs';

/** The `from '…'` and `import('…')` specifiers of a TypeScript source. */
export function importsOf(source: string): string[] {
  return [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

/**
 * Every file reached from `start` through relative imports (`./x` resolves to `./x.ts`), `start`
 * included, as URL to source text. JSON files are listed with their text too.
 * @example importGraph(new URL('../../../src/core/battlePack.ts', import.meta.url))
 */
export function importGraph(start: URL): Map<string, string> {
  const seen = new Map<string, string>();
  const visit = (url: URL): void => {
    if (seen.has(url.href)) return;
    const text = readFileSync(url, 'utf8');
    seen.set(url.href, text);
    if (url.pathname.endsWith('.json')) return;
    for (const spec of importsOf(text)) {
      if (!spec.startsWith('.')) continue;
      const direct = new URL(spec, url);
      visit(existsSync(direct) && /\.[a-z]+$/.test(spec) ? direct : new URL(`${spec}.ts`, url));
    }
  };
  visit(start);
  return seen;
}

/** True when a source calls Vite's import.meta.glob (a comment naming it does not count). */
export function usesGlob(source: string): boolean {
  return /import\.meta\.glob\s*[<(]/.test(source);
}
