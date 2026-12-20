import type { Item, ScriptDoc } from './model';

function blanks(out: string[], n: number): void {
  for (let i = 0; i < n; i++) out.push('');
}

function emit(out: string[], item: Item): void {
  blanks(out, item.gap);
  switch (item.kind) {
    case 'speech': out.push(`**${item.speaker}:** ${item.text}`); return;
    case 'player': out.push(`${item.open}${item.text}${item.close}`); return;
    case 'narration': out.push(item.text); return;
    case 'direction': out.push(`[${item.tag}: ${item.text}]`); return;
    case 'flow': out.push(`[${item.text}]`); return;
    case 'memo': out.push(item.raw); return;
    case 'choice': {
      out.push(`> **${item.title}**`);
      item.options.forEach((o, i) => out.push(`> ${i + 1}. ${o.text}${o.effects !== null ? ` → ${o.effects}` : ''}`));
      item.options.forEach((o, i) => {
        if (o.branch === null) return;
        blanks(out, o.markerGap);
        out.push(`**(${i + 1} 선택)**`);
        for (const b of o.branch) emit(out, b);
      });
      if (item.join) {
        blanks(out, item.joinGap);
        out.push('**(합류)**');
      }
      return;
    }
  }
}

/**
 * Writes a document back to md in the FUNCH script format (tools/script-editor/FORMAT.md).
 * For a document from parse(), the result equals the parsed text (line ends normalised to \n).
 * @example const md = serialize(parse(text)); // === text
 */
export function serialize(doc: ScriptDoc): string {
  const out: string[] = [...doc.header];
  for (const s of doc.scripts) {
    if (s.heading !== null) {
      blanks(out, s.headingGap);
      out.push(s.heading);
    }
    for (const item of s.items) emit(out, item);
  }
  blanks(out, doc.trail);
  return out.join('\n') + (doc.eol ? '\n' : '');
}
