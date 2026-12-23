// Vitest: season files in the upload folder (src/core/uploadSeasons.ts): each seasons/*.json is a
// part of a pack added to pack.json at publish; an id that pack.json or another season file
// already has stops the release, and every message names files by place and entries by id only.
import { describe, expect, it } from 'vitest';
import { packProblems } from '../../../src/core/boot';
import type { UploadFile } from '../../../src/core/distribution';
import { dropBadEvents } from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import type { ContentPack } from '../../../src/core/types';
import { withUploadScripts } from '../../../src/core/uploadScripts';
import { SEASON_PARTS, withUploadSeasons } from '../../../src/core/uploadSeasons';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const enc = (s: string) => new TextEncoder().encode(s);
const file = (name: string, value: unknown): UploadFile => ({ name, data: enc(typeof value === 'string' ? value : JSON.stringify(value)) });
const packOf = (files: UploadFile[]) => JSON.parse(new TextDecoder().decode(files.find((f) => f.name === 'pack.json')!.data)) as ContentPack;
const OPTS = { packId: 'adult', version: '1.0.9' };

/** The season fixture as one season file: everything but its id and version. */
function winterFile(): Record<string, unknown> {
  const { id: _id, version: _version, ...parts } = loadSeasonPack();
  return parts;
}

/** The message withUploadSeasons throws for `upload`, or '' when it does not throw. */
function failure(upload: UploadFile[]): string {
  try {
    withUploadSeasons(upload, OPTS);
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}

describe('withUploadSeasons', () => {
  it('leaves an upload with no season file as it is', () => {
    // Arrange
    const upload = [file('art/a.webp', 'x'), file('pack.json', '{"id":"adult"'), file('scripts/a.md', '# x')];

    // Act
    const r = withUploadSeasons(upload, OPTS);

    // Assert
    expect(r).toEqual({ upload, seasons: 0 });
  });

  it('makes a whole season file into the release pack when there is no pack.json, and takes it out', () => {
    // Act
    const r = withUploadSeasons([file('art/event_winter.webp', 'x'), file('seasons/winter.json', winterFile())], OPTS);

    // Assert
    expect(r.seasons).toBe(1);
    expect(r.upload.map((f) => f.name).sort()).toEqual(['art/event_winter.webp', 'pack.json']);
    const pack = packOf(r.upload);
    expect(pack).toMatchObject({ id: 'adult', version: '1.0.9' });
    expect(Object.keys(pack.events!)).toEqual(['winter']);
    expect(pack.characters.minho.name).toBe('민호');
    expect(Object.keys(pack.scenes)).toEqual(['winter_story_1', 'winter_story_2', 'minho_adult_1']);
    expect(pack.scripts.winter_story_1).toEqual(loadSeasonPack().scripts.winter_story_1);
  });

  it('gives a pack the game boots with and whose event this build keeps', () => {
    // Act
    const pack = packOf(withUploadSeasons([file('seasons/winter.json', winterFile())], OPTS).upload);

    // Assert
    expect(packProblems(loadTestPack(), pack)).toEqual([]);
    expect(dropBadEvents(mergePacks([loadTestPack(), pack])).warnings).toEqual([]);
  });

  it('adds every season to pack.json\'s own entries, in file name order, and keeps pack.json\'s id and version', () => {
    // Arrange
    const own = { id: 'adult', version: '7', characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [{ stat: 'hp', step: 10, cost: [5] }],
      scenes: { ch9_extra: { id: 'ch9_extra' } }, scripts: { ch9_extra: [{ text: '그대로', end: true }] } };
    const spring = { events: { spring: { id: 'spring' } }, scripts: { spring_1: [{ text: '봄', end: true }] }, upgrades: [{ stat: 'atk', step: 1, cost: [5] }] };

    // Act
    const r = withUploadSeasons([file('seasons/winter.json', winterFile()), file('pack.json', own), file('seasons/spring.json', spring)], OPTS);

    // Assert
    const pack = packOf(r.upload);
    expect(r.seasons).toBe(2);
    expect(pack).toMatchObject({ id: 'adult', version: '7' });
    expect(Object.keys(pack.events!)).toEqual(['spring', 'winter']);
    expect(Object.keys(pack.scripts)).toEqual(['ch9_extra', 'spring_1', 'winter_story_1', 'winter_story_2', 'minho_adult_1']);
    expect(pack.scenes.ch9_extra).toEqual({ id: 'ch9_extra' });
    expect(pack.upgrades.map((u) => u.stat)).toEqual(['hp', 'atk']);
  });

  it('ignores a season file\'s own id and version: the release\'s stay', () => {
    const r = withUploadSeasons([file('seasons/winter.json', loadSeasonPack())], { packId: 'adult', version: '1.0.10' });
    expect(packOf(r.upload)).toMatchObject({ id: 'adult', version: '1.0.10' });
  });

  it('refuses an id that pack.json already has, naming the part, the id and the file\'s place only', () => {
    // Arrange
    const own = { id: 'adult', version: '7', scenes: { winter_story_1: { id: 'winter_story_1' } } };

    // Act
    const message = failure([file('pack.json', own), file('seasons/a-first.json', { events: {} }), file('seasons/b-winter.json', winterFile())]);

    // Assert
    expect(message).toBe("uploaded season 2 of 2: scenes 'winter_story_1' is already in pack.json");
  });

  it('refuses an id two season files both have, naming both places', () => {
    const rerun = { events: { winter: { id: 'winter' } } };
    expect(failure([file('seasons/one.json', winterFile()), file('seasons/two.json', rerun)]))
      .toBe("uploaded season 2 of 2: events 'winter' is also in uploaded season 1");
  });

  it('refuses an upgrade for a stat pack.json already upgrades, and one without a stat', () => {
    const own = { id: 'adult', version: '7', upgrades: [{ stat: 'hp', step: 10, cost: [5] }] };
    expect(failure([file('pack.json', own), file('seasons/s.json', { upgrades: [{ stat: 'hp', step: 1, cost: [1] }] })]))
      .toBe("uploaded season 1 of 1: upgrades 'hp' is already in pack.json");
    expect(failure([file('seasons/s.json', { upgrades: [{ step: 1 }] })])).toBe('uploaded season 1 of 1: an upgrade has no stat');
  });

  it('refuses a file that is not JSON or not a set of parts, without quoting it', () => {
    // Arrange
    const secret = '{"events": 비밀 문장';

    // Act
    const notJson = failure([file('seasons/secret-name.json', secret)]);
    const notParts = failure([file('seasons/s.json', '["events"]')]);

    // Assert
    expect(notJson).toBe('uploaded season 1 of 1 is not JSON');
    expect(notParts).toBe('uploaded season 1 of 1 is not a set of pack parts');
    expect(notJson).not.toContain('secret-name');
    expect(notJson).not.toContain('비밀');
  });

  it('refuses a part this build does not know, or one of the wrong shape, without naming the author\'s key', () => {
    expect(failure([file('seasons/s.json', { evnts: {} })])).toBe(`uploaded season 1 of 1 has a part that is not one of ${SEASON_PARTS.join(', ')}`);
    expect(failure([file('seasons/s.json', { events: ['winter'] })])).toBe('uploaded season 1 of 1: events is not a set by id');
    expect(failure([file('seasons/s.json', { upgrades: {} })])).toBe('uploaded season 1 of 1: upgrades is not a list');
  });

  it('says pack.json is not JSON without quoting it, when there are season files to add', () => {
    expect(failure([file('pack.json', '{"scripts": "비밀'), file('seasons/s.json', { events: {} })])).toBe('pack.json is not JSON');
  });

  it('takes only seasons/<name>.json: a file in a folder under it, or another type, stays for the release to leave out', () => {
    const r = withUploadSeasons([file('seasons/notes.txt', 'x'), file('seasons/old/winter.json', winterFile()), file('seasons/s.json', { events: {} })], OPTS);
    expect(r.seasons).toBe(1);
    expect(r.upload.map((f) => f.name).sort()).toEqual(['pack.json', 'seasons/notes.txt', 'seasons/old/winter.json']);
  });

  it('lets an uploaded script md use a speaker that only a season file adds', () => {
    // Arrange
    const md = ['# 시험 「winter_story_3」', '', '- 스크립트 ID: `winter_story_3`', '', '---', '', '**민호:** 왔어.', '[장면 끝]', ''].join('\n');
    const seasoned = withUploadSeasons([file('seasons/winter.json', winterFile()), file('scripts/w.md', md)], OPTS).upload;

    // Act
    const pack = packOf(withUploadScripts(loadTestPack(), seasoned, OPTS).upload);

    // Assert
    expect(pack.scripts.winter_story_3[0]).toMatchObject({ speaker: '민호', portrait: [{ char: 'minho', pos: 'center' }] });
    expect(Object.keys(pack.events!)).toEqual(['winter']);
  });
});
