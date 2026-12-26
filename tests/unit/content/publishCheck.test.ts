// Vitest: the release checks publish runs (src/core/publishCheck.ts checkUpload): season files,
// then md scripts, then the pack the game would boot with, then its season events; the first
// stage that fails ends them, with the lines the public log prints. The season fixture
// (tests/unit/fixtures/season/pack.json, plain words) stands for an author's season file.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { emptyPack, type UploadFile } from '../../../src/core/distribution';
import { PUBLIC_MALFORMED, PUBLISH_PROBLEMS_SHOWN, UNEXPECTED_TEXT, checkUpload, frameMarksLine, frameMarksLog } from '../../../src/core/publishCheck';
import type { ContentPack } from '../../../src/core/types';
import { loadSeasonPack } from '../fixtures/season';

const OPTS = { packId: 'adult', version: '1.0.9' };
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const file = (name: string, value: unknown): UploadFile => ({ name, data: enc(typeof value === 'string' ? value : JSON.stringify(value)) });

/** The season fixture as one season file that installs over the base pack: its hunt meets the base pack's snowman. */
function winterFile(): Omit<ContentPack, 'id' | 'version'> {
  const { id: _id, version: _version, ...parts } = loadSeasonPack();
  for (const run of Object.values(parts.runs)) run.battles = run.battles.map((b) => b.map(() => 'snowman'));
  return parts;
}

describe('checkUpload', () => {
  it('passes an empty upload with the empty pack buildRelease would ship', () => {
    // Act
    const check = checkUpload(loadBasePack, [], OPTS);

    // Assert
    expect(check).toMatchObject({ ok: true, upload: [], seasons: 0, scripts: 0, frames: [], pack: { id: 'adult', version: '1.0.9' } });
  });

  it('passes a frame (✎ lines still to write) and tells its lines by script id and number, never their text', () => {
    // Arrange: a frame under a scene id of its own, its secret-looking file name and text kept out of the log.
    const frame = ['# 틀 「밤」', '', '- 스크립트 ID: `taeho_frame_1`', '- 상태: 틀', '', '---', '',
      '[메모: ✎ 그림 주문]', '✎1 비밀 지문 자리.', '**태호:** ✎2 비밀 대사 자리.', '[장면 끝]', ''].join('\n');

    // Act
    const check = checkUpload(loadBasePack, [file('scripts/secret-name.md', frame)], OPTS);

    // Assert
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.scripts).toBe(1);
    expect(check.frames).toEqual([{ id: 'taeho_frame_1', lines: [9, 10] }]);
    const log = frameMarksLog(check.frames);
    expect(log).toEqual([
      'frames: taeho_frame_1 has 2 ✎ lines (9, 10)',
      'frames: 2 ✎ lines to write in 1 script (a notice, not a failure: they show on phones as they are)',
    ]);
    expect(log.join('\n')).not.toMatch(/secret|비밀|그림/);
  });

  it('passes a good season file, read into pack.json', () => {
    // Act
    const check = checkUpload(loadBasePack, [file('seasons/winter.json', winterFile())], OPTS);

    // Assert
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.seasons).toBe(1);
    expect(check.upload.map((f) => f.name)).toEqual(['pack.json']);
    expect(Object.keys(check.pack.events ?? {})).toEqual(['winter']);
  });

  it('stops at a season file that cannot be read, before the scripts are looked at', () => {
    // Arrange: a broken season file and a script that could not be read either.
    const upload = [file('seasons/winter.json', '{'), file('scripts/a.md', '# x\n\n- 스크립트 ID: `a`\n\n---\n\n**누구:** 안녕')];

    // Act
    const check = checkUpload(loadBasePack, upload, OPTS);

    // Assert
    expect(check).toEqual({ ok: false, log: ['the uploaded seasons could not be read: uploaded season 1 of 1 is not JSON'] });
  });

  it('heads the boot problems with their count, before any event is checked', () => {
    // Arrange: the fixture as it is names an enemy the base pack lacks, and its event has a bad time too.
    const { id: _id, version: _version, ...parts } = loadSeasonPack();
    parts.events!.winter.opens = '2027-01-01T05:00:00';

    // Act
    const check = checkUpload(loadBasePack, [file('seasons/winter.json', parts)], OPTS);

    // Assert
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.log[0]).toMatch(/^pack\.json would not boot \(\d+ problems\):$/);
    expect(check.log.slice(1).some((l) => l.includes("'slime'"))).toBe(true);
    expect(check.log.some((l) => l.startsWith('events.'))).toBe(false);
  });

  it('checks the season events once the pack boots', () => {
    // Arrange
    const season = winterFile();
    season.events!.winter.closes = '2026-12-01T05:00:00+09:00';

    // Act
    const check = checkUpload(loadBasePack, [file('seasons/winter.json', season)], OPTS);

    // Assert
    expect(check).toEqual({ ok: false, log: ['pack.json has season events the game would leave out (1 problems):', 'events.winter.closes: not after opens'] });
  });

  it('lists at most PUBLISH_PROBLEMS_SHOWN problems under a heading that counts them all', () => {
    // Arrange: 25 events, each closing before it opens.
    const season = winterFile();
    const ev = season.events!.winter;
    season.events = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`winter_${i}`, { ...structuredClone(ev), id: `winter_${i}`, closes: '2026-12-01T05:00:00+09:00' }]));

    // Act
    const check = checkUpload(loadBasePack, [file('seasons/winter.json', season)], OPTS);

    // Assert
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.log[0]).toBe('pack.json has season events the game would leave out (25 problems):');
    expect(check.log).toHaveLength(1 + PUBLISH_PROBLEMS_SHOWN);
  });

  it('says a pack.json that is not JSON would not boot, in a fixed line that never quotes the file, with or without seasons and scripts', () => {
    // Arrange: a pack.json broken in the middle of a line of dialogue (the log is public).
    const secret = '비밀 대사 조각';
    const pack = file('pack.json', `{"id":"adult","scenes":{"x": ${secret} 여기`);
    const script = file('scripts/a.md', '# x\n\n- 스크립트 ID: `a`\n\n---\n\n창밖이 어둡다.\n');
    const uploads = { alone: [pack], withSeason: [pack, file('seasons/winter.json', winterFile())], withScript: [pack, script] };

    for (const [how, upload] of Object.entries(uploads)) {
      // Act
      const check = checkUpload(loadBasePack, upload, OPTS);

      // Assert
      expect(check, how).toEqual({ ok: false, log: ['pack.json would not boot (1 problems):', 'pack.json is not JSON'] });
      if (!check.ok) expect(check.log.join('\n'), how).not.toContain('비밀');
    }
  });

  it('says a pack.json that is JSON but not a pack would not boot', () => {
    // Act
    const check = checkUpload(loadBasePack, [file('pack.json', '["비밀 대사"]')], OPTS);

    // Assert
    expect(check).toEqual({ ok: false, log: ['pack.json would not boot (1 problems):', 'pack.json is not a pack'] });
  });

  it('says a pack whose shape stops the boot check is malformed, without the engine\'s message that quotes it', () => {
    // Arrange: a scene of the base pack whose `next` is a line of text, not a scene or a run to go on to.
    const secret = '비밀 대사 조각';
    const base = loadBasePack(), scene = Object.values(base.scenes)[0];
    const pack = { ...emptyPack(OPTS.packId, OPTS.version), scenes: { [scene.id]: { ...scene, next: secret } } };

    // Act
    const check = checkUpload(loadBasePack, [file('pack.json', pack)], OPTS);

    // Assert
    expect(check).toEqual({ ok: false, log: ['pack.json would not boot (1 problems):', PUBLIC_MALFORMED] });
  });

  it('prints an error no check wrote by its kind alone, never its message, and does not throw', () => {
    // Arrange: a base pack that cannot be had, with an engine-like message quoting text (as JSON.parse's quotes the file).
    const secret = '비밀 대사 조각';
    const base = (): ContentPack => { throw new TypeError(`Cannot use 'in' operator to search for 'scene' in ${secret}`); };

    // Act
    const check = checkUpload(base, [], OPTS);

    // Assert
    expect(check).toEqual({ ok: false, log: [`the uploaded scripts could not be read: ${UNEXPECTED_TEXT('TypeError')}`] });
  });
});

describe('frameMarksLine and frameMarksLog', () => {
  it('lists every line number of a script with few ✎ lines, in the singular for one', () => {
    // Act / Assert
    expect(frameMarksLine({ id: 'taeho_adult_1', lines: [12, 14, 16] })).toBe('frames: taeho_adult_1 has 3 ✎ lines (12, 14, 16)');
    expect(frameMarksLine({ id: 'x', lines: [9] })).toBe('frames: x has 1 ✎ line (9)');
  });

  it('shows at most PUBLISH_PROBLEMS_SHOWN line numbers, then how many more', () => {
    // Arrange: three more ✎ lines than the log shows
    const lines = Array.from({ length: PUBLISH_PROBLEMS_SHOWN + 3 }, (_, i) => 10 + 2 * i);

    // Act
    const line = frameMarksLine({ id: 'taeho_adult_1', lines });

    // Assert
    expect(line).toBe(`frames: taeho_adult_1 has ${lines.length} ✎ lines (${lines.slice(0, PUBLISH_PROBLEMS_SHOWN).join(', ')}, +3 more)`);
  });

  it('prints one line per script with ✎ lines and the totals, and nothing when there are none', () => {
    // Act
    const log = frameMarksLog([{ id: 'a', lines: [7] }, { id: 'b', lines: [9, 11] }]);

    // Assert
    expect(log).toEqual([
      'frames: a has 1 ✎ line (7)',
      'frames: b has 2 ✎ lines (9, 11)',
      'frames: 3 ✎ lines to write in 2 scripts (a notice, not a failure: they show on phones as they are)',
    ]);
    expect(frameMarksLog([])).toEqual([]);
  });
});
