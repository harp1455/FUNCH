// Vitest: the app (APK) update check: reading the game-latest release's latest.json, deciding
// whether it is newer than the installed build, and where its APK is.
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { apkUrl, checkForUpdate, parseLatest, updateDue, type LatestApk } from '../../../src/core/appUpdate';

const LATEST: LatestApk = { build: 75, version: '0.1.0', commit: 'abc1234', apk: 'funch-75.apk', sha256: 'a'.repeat(64), size: 6711820 };

describe('parseLatest', () => {
  it('reads a latest.json the release workflow writes', () => {
    expect(parseLatest(JSON.parse(JSON.stringify(LATEST)))).toEqual(LATEST);
  });

  it.each([
    ['not an object', 'x'],
    ['a build that is not a whole number above 0', { ...LATEST, build: '75' }],
    ['a zero build', { ...LATEST, build: 0 }],
    ['an apk name with a path', { ...LATEST, apk: '../evil.apk' }],
    ['an apk name that is not an .apk', { ...LATEST, apk: 'funch-75.zip' }],
    ['a sha256 that is not 64 hex digits', { ...LATEST, sha256: 'xyz' }],
    ['a size that is not a number', { ...LATEST, size: '1' }],
  ])('refuses %s', (_, raw) => {
    expect(parseLatest(raw)).toBeNull();
  });
});

describe('updateDue', () => {
  it('is true only for a build newer than the installed one', () => {
    expect(updateDue(LATEST, 74)).toBe(true);
    expect(updateDue(LATEST, 75)).toBe(false);
    expect(updateDue(LATEST, 90)).toBe(false);
    expect(updateDue(null, 1)).toBe(false);
  });
});

describe('apkUrl', () => {
  it('finds the APK next to latest.json in the same release', () => {
    expect(apkUrl('https://github.com/o/r/releases/download/game-latest/latest.json', 'funch-75.apk'))
      .toBe('https://github.com/o/r/releases/download/game-latest/funch-75.apk');
  });
});

describe('checkForUpdate', () => {
  const url = 'https://example.test/game-latest/latest.json';

  it('returns the newer build with the installed one', async () => {
    const got = await checkForUpdate({ url, installedBuild: async () => 60, fetchText: async () => JSON.stringify(LATEST), warn: () => {} });
    expect(got).toEqual({ latest: LATEST, installed: 60 });
  });

  it('returns null when the installed build is as new', async () => {
    expect(await checkForUpdate({ url, installedBuild: async () => 75, fetchText: async () => JSON.stringify(LATEST), warn: () => {} })).toBeNull();
  });

  it('returns null and warns once when the check fails (offline, bad JSON, wrong shape)', async () => {
    for (const fetchText of [
      async () => { throw new Error('offline'); },
      async () => '{not json',
      async () => JSON.stringify({ build: 'x' }),
    ]) {
      const warned: unknown[][] = [];
      expect(await checkForUpdate({ url, installedBuild: async () => 1, fetchText, warn: (...a) => warned.push(a) })).toBeNull();
      expect(warned).toHaveLength(1);
    }
  });

  it('checks nothing when no address is set', async () => {
    let asked = false;
    expect(await checkForUpdate({ url: '', installedBuild: async () => 1, fetchText: async () => { asked = true; return ''; }, warn: () => {} })).toBeNull();
    expect(asked).toBe(false);
  });
});

describe('shipped config', () => {
  it("points at the game-latest release's latest.json", () => {
    expect(config.meta.appUpdateUrl).toBe('https://github.com/harp1455/FUNCH/releases/download/game-latest/latest.json');
  });
});
