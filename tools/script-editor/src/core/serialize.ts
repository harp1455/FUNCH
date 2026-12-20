import type { Choice, Item, ScriptDoc } from './model';

/** The editor row that wrote an md line: script index and item id (a choice owns its option, marker and join lines). */
export type Owner = { scriptIdx: number; itemId: string };

/** md lines with, for each, the row that wrote it (null for header, headings and blank lines). */
type Sink = { lines: string[]; owners: (Owner | null)[]; scriptIdx: number };

function put(out: Sink, line: string, itemId: string | null): void {
  out.lines.push(line);
  out.owners.push(itemId === null ? null : { scriptIdx: out.scriptIdx, itemId });
}

function blanks(out: Sink, n: number): void {
  for (let i = 0; i < n; i++) put(out, '', null);
}

/** Indices of the options that have a branch, in the order they are written: `order` first (as read), then the rest. */
function branchOrder(c: Choice): number[] {
  const has = (k: number) => k >= 0 && k < c.options.length && c.options[k].branch !== null;
  const first = (c.order ?? []).filter(has);
  return [...first, ...c.options.map((_, k) => k).filter(k => has(k) && !first.includes(k))];
}

function emit(out: Sink, item: Item): void {
  blanks(out, item.gap);
  const own = (line: string) => put(out, line, item.id);
  switch (item.kind) {
    case 'speech': own(`**${item.speaker}:** ${item.text}`); return;
    case 'player': own(`${item.open}${item.text}${item.close}`); return;
    case 'narration': own(item.text); return;
    case 'direction': own(`[${item.tag}${item.sep ?? ': '}${item.text}]`); return;
    case 'flow': own(`[${item.text}]`); return;
    case 'memo': own(item.raw); return;
    case 'choice': {
      own(`> **${item.title}**`);
      item.options.forEach((o, i) => own(`> ${o.num ?? i + 1}. ${o.text}${o.effects !== null ? `${o.arrow ?? ' → '}${o.effects}` : ''}`));
      for (const i of branchOrder(item)) {
        const o = item.options[i];
        blanks(out, o.markerGap);
        own(`**(${o.num ?? i + 1} 선택)**`);
        for (const b of o.branch!) emit(out, b);
      }
      if (item.join) {
        blanks(out, item.joinGap);
        own('**(합류)**');
      }
      return;
    }
  }
}

/**
 * Writes a document to md and says which row wrote each line: `owners[k]` is md line k + 1.
 * @example const { md, owners } = serializeMapped(doc); owners[11]?.itemId
 */
export function serializeMapped(doc: ScriptDoc): { md: string; owners: (Owner | null)[] } {
  const out: Sink = { lines: [], owners: [], scriptIdx: 0 };
  for (const h of doc.header) put(out, h, null);
  doc.scripts.forEach((s, k) => {
    out.scriptIdx = k;
    if (s.heading !== null) {
      blanks(out, s.headingGap);
      put(out, s.heading, null);
    }
    for (const item of s.items) emit(out, item);
  });
  blanks(out, doc.trail);
  return { md: out.lines.join('\n') + (doc.eol ? '\n' : ''), owners: out.owners };
}

/**
 * Writes a document back to md in the FUNCH script format (tools/script-editor/FORMAT.md).
 * For a document from parse(), the result equals the parsed text (line ends normalised to \n).
 * @example const md = serialize(parse(text)); // === text
 */
export function serialize(doc: ScriptDoc): string {
  return serializeMapped(doc).md;
}
