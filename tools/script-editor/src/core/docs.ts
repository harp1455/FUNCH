// Document-level helpers the screens use: new file template, header edits, kind changes, lookups.
import type { Item, ItemKind, ScriptDoc } from './model';
import { parse } from './parse';

/** The script id a new doc starts with, until the user types its own. */
export const PLACEHOLDER_ID = 'new_script';

/** The md for "새 대본": a header in the drafts' style and an empty body. */
export function newDocMarkdown(d: Date, title = '새 대본'): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `# ${title}\n\n- 작성일: ${day} · 상태: 초안\n- 스크립트 ID(예정): \`${PLACEHOLDER_ID}\`\n\n---\n\n`;
}

/** Replaces the file header (raw md lines) and re-reads the title and first script id from it. */
export function setHeader(doc: ScriptDoc, text: string): ScriptDoc {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (!lines.includes('---')) lines.push('', '---');
  const probe = parse(`${lines.join('\n')}\n`);
  const scripts = doc.scripts.slice();
  scripts[0] = { ...scripts[0], scriptId: probe.scripts[0].scriptId };
  return { ...doc, header: lines, title: probe.title, scripts };
}

/** Changes the `## name (\`id\`)` line of a later script. */
export function setHeading(doc: ScriptDoc, scriptIdx: number, heading: string): ScriptDoc {
  const h = heading.startsWith('## ') ? heading : `## ${heading}`;
  const scripts = doc.scripts.slice();
  scripts[scriptIdx] = { ...scripts[scriptIdx], heading: h, scriptId: /`([A-Za-z0-9_]+)`/.exec(h)?.[1] ?? null };
  return { ...doc, scripts };
}

/** The line's text whatever its kind ('' for a choice). */
export function textOf(it: Item): string {
  switch (it.kind) {
    case 'memo': return it.raw;
    case 'choice': return '';
    default: return it.text;
  }
}

/** Turns a text line into another text kind (speech needs `speaker`), keeping id, gap and text. */
export function convert(it: Item, kind: Extract<ItemKind, 'speech' | 'player' | 'narration'>, speaker = ''): Item {
  const base = { id: it.id, gap: it.gap, text: textOf(it) };
  if (kind === 'speech') return { ...base, kind, speaker };
  if (kind === 'player') return { ...base, kind, open: it.kind === 'player' ? it.open : '"', close: it.kind === 'player' ? it.close : '"' };
  return { ...base, kind };
}

function walk(items: Item[], f: (it: Item) => void): void {
  for (const it of items) {
    f(it);
    if (it.kind === 'choice') for (const o of it.options) if (o.branch) walk(o.branch, f);
  }
}

/** Every speaker name in the document, most used first. */
export function speakersIn(doc: ScriptDoc): string[] {
  const n = new Map<string, number>();
  for (const s of doc.scripts) walk(s.items, it => { if (it.kind === 'speech') n.set(it.speaker, (n.get(it.speaker) ?? 0) + 1); });
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

/** Every `[배경: …]` / `[연출: …]` description in the document, in order of appearance, no repeats. */
export function descriptionsIn(doc: ScriptDoc): { tag: string; text: string }[] {
  const seen = new Set<string>();
  const out: { tag: string; text: string }[] = [];
  for (const s of doc.scripts) walk(s.items, it => {
    if (it.kind === 'direction' && ['배경', '연출'].includes(it.tag.trim()) && !seen.has(it.text)) {
      seen.add(it.text);
      out.push({ tag: it.tag, text: it.text });
    }
  });
  return out;
}

/** Number of lines that hold text (speech, player, narration), branches included. */
export function lineCount(doc: ScriptDoc): number {
  let n = 0;
  for (const s of doc.scripts) walk(s.items, it => { if (it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration') n += 1; });
  return n;
}
