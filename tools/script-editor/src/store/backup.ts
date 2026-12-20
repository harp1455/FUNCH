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

const NOT_BACKUP = '백업 파일이 아닙니다';
const isStr = (x: unknown): x is string => typeof x === 'string';
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Why a backup's settings cannot be used, or null when they can. */
function badSettings(x: unknown): string | null {
  if (x === undefined || x === null) return null;
  if (typeof x !== 'object') return '설정이 올바르지 않습니다';
  const s = x as Partial<Settings>;
  if (s.cast !== undefined && !(Array.isArray(s.cast) && s.cast.every(c => !!c && Array.isArray(c.names) && c.names.every(isStr) && isStr(c.charId) && isStr(c.color)))) {
    return '설정의 등장인물 표가 올바르지 않습니다';
  }
  if (s.artKeys !== undefined && !(typeof s.artKeys === 'object' && s.artKeys !== null && Object.values(s.artKeys).every(isStr))) {
    return '설정의 그림 키 표가 올바르지 않습니다';
  }
  if (s.heroName !== undefined && !isStr(s.heroName)) return '설정의 주인공 이름이 올바르지 않습니다';
  return null;
}

/**
 * Parses and checks a backup file before anything is written (review E-04): this app's backup,
 * version 1, every doc complete, no id twice, settings in shape. Throws an Error that says what is wrong.
 */
export function readBackup(json: string): Backup {
  let b: unknown;
  try {
    b = JSON.parse(json);
  } catch {
    throw new Error(NOT_BACKUP);
  }
  if (!b || typeof b !== 'object' || (b as Backup).app !== 'funch-script-editor' || !Array.isArray((b as Backup).docs)) throw new Error(NOT_BACKUP);
  const bk = b as Backup;
  if (bk.v !== 1) throw new Error(`이 앱이 읽지 못하는 백업 형식입니다 (형식 ${String(bk.v)})`);
  const ids = new Set<string>();
  for (const [k, d] of bk.docs.entries()) {
    if (!d || !isStr(d.id) || d.id === '' || !isStr(d.md) || !isStr(d.name) || !isNum(d.createdAt) || !isNum(d.updatedAt)) {
      throw new Error(`백업의 ${k + 1}번째 대본에 빠진 값이 있습니다`);
    }
    if (ids.has(d.id)) throw new Error(`백업 안에 같은 대본이 두 번 들어 있습니다 (${d.name || d.id})`);
    ids.add(d.id);
  }
  const bad = badSettings(bk.settings);
  if (bad) throw new Error(bad);
  return bk;
}

/** Writes the backup's docs (same id = replaced, the replaced text kept as a version) and settings,
 * all in one go: a failure part-way writes nothing (review E-03). */
export async function restore(s: Store, b: Backup): Promise<{ added: number; replaced: number }> {
  return s.restoreAll(b.docs, b.settings ?? null);
}
