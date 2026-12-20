// Whole-app backup (spec §6): every script and the settings in one JSON file, because clearing
// browser data or uninstalling the app wipes IndexedDB.
import type { Settings } from '../core/settings';
import type { Store, StoredDoc } from './store';

export type Backup = { app: 'funch-script-editor'; v: 1; at: number; docs: StoredDoc[]; settings: Settings };

/** Collects every doc (with its text) and the settings. */
export async function makeBackup(s: Store, now = Date.now()): Promise<Backup> {
  const metas = await s.list();
  const docs = (await Promise.all(metas.map(m => s.get(m.id)))).filter((d): d is StoredDoc => !!d);
  return { app: 'funch-script-editor', v: 1, at: now, docs, settings: await s.settings() };
}

/** Parses a backup file. Throws Error('백업 파일이 아닙니다') for anything else. */
export function readBackup(json: string): Backup {
  let b: unknown;
  try {
    b = JSON.parse(json);
  } catch {
    throw new Error('백업 파일이 아닙니다');
  }
  const ok = !!b && typeof b === 'object' && (b as Backup).app === 'funch-script-editor' && Array.isArray((b as Backup).docs)
    && (b as Backup).docs.every(d => typeof d?.id === 'string' && typeof d?.md === 'string');
  if (!ok) throw new Error('백업 파일이 아닙니다');
  return b as Backup;
}

/** Writes the backup's docs (same id = replaced) and settings into the store. */
export async function restore(s: Store, b: Backup): Promise<{ added: number; replaced: number }> {
  let added = 0, replaced = 0;
  for (const d of b.docs) {
    if (await s.get(d.id)) replaced += 1;
    else added += 1;
    await s.put(d);
  }
  if (b.settings) await s.putSettings(b.settings);
  return { added, replaced };
}
