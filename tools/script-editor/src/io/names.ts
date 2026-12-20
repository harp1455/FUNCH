// File names for exports (spec §7).
import type { ScriptDoc } from '../core/model';

const UNSAFE = /[\\/:*?"<>|]/g;

/** `<first script id or doc name>.md` and `.scripts.json`, with characters files cannot hold replaced by `_`. */
export function fileNames(doc: ScriptDoc, docName: string): { md: string; json: string } {
  const base = (doc.scripts[0]?.scriptId ?? docName.trim().replace(UNSAFE, '_')) || '대본';
  return { md: `${base}.md`, json: `${base}.scripts.json` };
}

/** funch-scripts-backup-YYYYMMDD.json, by the device's local date. */
export function backupName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `funch-scripts-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
}
