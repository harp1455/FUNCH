// The editor app's (APK) update check, the same as the game's (src/core/appUpdate.ts at the
// repository root). The script-editor workflow, run by hand on main, puts the newest signed APK and
// a latest.json describing it in the GitHub release `script-editor-latest` (UPDATE_URL). At launch
// the app reads it and, when its build is newer than the installed one, offers to download and
// install it (updater.ts does the Android side). This file is the pure part: no I/O of its own.

/** Where the newest release is described. */
export const UPDATE_URL = 'https://github.com/harp1455/FUNCH/releases/download/script-editor-latest/latest.json';

/** What latest.json says about the newest APK. */
export type LatestApk = {
  /** The APK's versionCode: the script-editor workflow's run number, so a later build is always larger. */
  build: number;
  /** The app's version name when it was built. */
  version: string;
  /** The commit it was built from (7 characters). */
  commit: string;
  /** The APK's file name in the same release (no path), e.g. `funch-script-editor-75.apk`. */
  apk: string;
  /** The APK's SHA-256, 64 lowercase hex digits: the download is checked against it. */
  sha256: string;
  /** The APK's size in bytes. */
  size: number;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads a parsed latest.json; null when it is not one the release workflow wrote. */
export function parseLatest(raw: unknown): LatestApk | null {
  if (!isObj(raw)) return null;
  const { build, version, commit, apk, sha256, size } = raw;
  if (!(typeof build === 'number' && Number.isInteger(build) && build > 0)) return null;
  if (typeof version !== 'string' || typeof commit !== 'string') return null;
  if (!(typeof apk === 'string' && /^[\w.-]+\.apk$/.test(apk) && !apk.startsWith('.'))) return null;
  if (!(typeof sha256 === 'string' && /^[0-9a-f]{64}$/.test(sha256))) return null;
  if (!(typeof size === 'number' && Number.isInteger(size) && size > 0)) return null;
  return { build, version, commit, apk, sha256, size };
}

/** True when `latest` is a newer build than the installed one. */
export function updateDue(latest: LatestApk | null, installedBuild: number): latest is LatestApk {
  return latest !== null && latest.build > installedBuild;
}

/** The APK's address: its name resolved against latest.json's own address (the same release). */
export function apkUrl(latestUrl: string, apk: string): string {
  return new URL(apk, latestUrl).href;
}

/** An update to offer: the newer release and the build installed now. */
export type UpdateOffer = { latest: LatestApk; installed: number };

/** What checkForUpdate needs (injected: the native side on Android, stubs in tests). */
export type UpdateCheck = {
  /** latest.json's address (UPDATE_URL); '' checks nothing. */
  url: string;
  /** The installed APK's versionCode. */
  installedBuild: () => Promise<number>;
  /** Fetches a text file (latest.json). */
  fetchText: (url: string) => Promise<string>;
  warn: (...args: unknown[]) => void;
};

/**
 * Reads latest.json and returns an offer when it names a newer build, else null. Never throws:
 * offline, a bad file or anything else gives null and one warning, and the app goes on.
 * @example const offer = await checkForUpdate({ url, installedBuild, fetchText, warn: console.warn });
 */
export async function checkForUpdate(c: UpdateCheck): Promise<UpdateOffer | null> {
  if (c.url === '') return null;
  try {
    const latest = parseLatest(JSON.parse(await c.fetchText(c.url)));
    if (latest === null) {
      c.warn('app update: latest.json is not in the expected shape');
      return null;
    }
    const installed = await c.installedBuild();
    return updateDue(latest, installed) ? { latest, installed } : null;
  } catch (e) {
    c.warn('app update: could not check', e);
    return null;
  }
}
