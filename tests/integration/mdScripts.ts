// The md story scripts as the game reads them, for specs that drive them (Playwright runs in Node,
// where the game's Vite glob is not available): parseScriptsMd on the file that holds the id.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseScriptsMd, scriptIdsOf } from '../../src/core/scriptMd';
import type { ScriptLine } from '../../src/core/types';

const DIR = resolve('design/narrative/scripts');
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { name: string; aka?: string[] }>;

/** Speaker label (name or alias) to character id, as castOf() builds it for the base pack. */
const cast: Record<string, string> = {};
for (const [id, c] of Object.entries(characters)) for (const label of [c.name, ...(c.aka ?? [])]) cast[label] = id;

/**
 * The parsed lines of the md script with this id.
 * @example const intro = mdScript('ch1_intro');
 */
export function mdScript(id: string): ScriptLine[] {
  for (const f of readdirSync(DIR).filter(n => n.endsWith('.md'))) {
    const md = readFileSync(resolve(DIR, f), 'utf8');
    if (scriptIdsOf(md).includes(id)) return parseScriptsMd(md, { file: f, cast }).find((s) => s.id === id)!.lines;
  }
  throw new Error(`no md script '${id}'`);
}
