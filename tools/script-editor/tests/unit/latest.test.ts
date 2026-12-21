// The editor app's update check (src/update/latest.ts), the game's rules.
import { describe, expect, it } from 'vitest';
import { apkUrl, checkForUpdate, parseLatest, UPDATE_URL, updateDue } from '../../src/update/latest';

const latest = { build: 40, version: '0.1.40', commit: 'abc1234', apk: 'funch-script-editor-40.apk', sha256: 'a'.repeat(64), size: 3_000_000 };

describe('latest.json', () => {
  it('reads what the release workflow writes and refuses anything else', () => {
    expect(parseLatest(latest)).toEqual(latest);
    expect(parseLatest({ ...latest, build: 0 })).toBeNull();
    expect(parseLatest({ ...latest, apk: '../x.apk' })).toBeNull();
    expect(parseLatest({ ...latest, sha256: 'xyz' })).toBeNull();
    expect(parseLatest('nope')).toBeNull();
  });

  it('offers only a newer build, from the same release', () => {
    expect(updateDue(parseLatest(latest), 39)).toBe(true);
    expect(updateDue(parseLatest(latest), 40)).toBe(false);
    expect(apkUrl(UPDATE_URL, latest.apk)).toBe('https://github.com/harp1455/FUNCH/releases/download/script-editor-latest/funch-script-editor-40.apk');
  });

  it('never throws: offline gives no offer', async () => {
    const warn: unknown[] = [];
    const none = await checkForUpdate({ url: UPDATE_URL, installedBuild: async () => 1, fetchText: async () => { throw new Error('offline'); }, warn: (...a) => warn.push(a) });
    expect(none).toBeNull();
    expect(warn.length).toBe(1);
    const offer = await checkForUpdate({ url: UPDATE_URL, installedBuild: async () => 1, fetchText: async () => JSON.stringify(latest), warn: () => {} });
    expect(offer).toEqual({ latest, installed: 1 });
  });
});
