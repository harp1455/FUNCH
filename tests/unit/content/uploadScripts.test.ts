import { describe, expect, it } from 'vitest';
import { loadBasePack, mergePacks } from '../../../src/core/content';
import { sceneTitle } from '../../../src/core/labels';
import { UploadError, type UploadFile } from '../../../src/core/distribution';
import { teaserOf, withUploadScripts } from '../../../src/core/uploadScripts';
import { validatePack } from '../../../src/core/content';
import type { ContentPack } from '../../../src/core/types';

const enc = (s: string) => new TextEncoder().encode(s);
const file = (name: string, text: string): UploadFile => ({ name, data: enc(text) });
const packOf = (files: UploadFile[]) => JSON.parse(new TextDecoder().decode(files.find((f) => f.name === 'pack.json')!.data)) as ContentPack;
const OPTS = { packId: 'adult', version: '1.0.9' };

/** A one-script md: header with `id`, then the body rows. */
function md(id: string, ...body: string[]): string {
  return [`# 시험 「${id}」`, '', `- 스크립트 ID: \`${id}\``, '', '---', '', ...body, ''].join('\n');
}

describe('withUploadScripts', () => {
  it('leaves an upload with no script md as it is', () => {
    const upload = [file('art/a.webp', 'x'), file('pack.json', '{"id":"adult"}')];
    const r = withUploadScripts(loadBasePack(), upload, OPTS);
    expect(r.scripts).toBe(0);
    expect(r.upload).toEqual(upload);
    expect(r.frames).toEqual([]);
  });

  it('reads each md into an empty pack when there is no pack.json, and takes the md files out', () => {
    const upload = [
      file('art/a.webp', 'x'),
      file('scripts/b.md', md('up_b', '**태호:** 왔어.', '[장면 끝]')),
      file('scripts/a.md', md('up_a', '창밖이 어둡다.', '[장면 끝]')),
    ];
    const r = withUploadScripts(loadBasePack(), upload, OPTS);
    expect(r.scripts).toBe(2);
    expect(r.upload.map((f) => f.name).sort()).toEqual(['art/a.webp', 'pack.json']);
    const pack = packOf(r.upload);
    expect(pack.id).toBe('adult');
    expect(pack.version).toBe('1.0.9');
    expect(Object.keys(pack.scripts).sort()).toEqual(['up_a', 'up_b']);
    expect(pack.scripts.up_b[0]).toMatchObject({ speaker: '태호', text: '왔어.', portrait: [{ char: 'taeho', pos: 'center' }] });
  });

  it('puts an md script over the pack.json script of the same id and keeps the others', () => {
    const pack = { id: 'adult', version: '1', characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [],
      scripts: { ch1_intro: [{ text: 'json 판', end: true }], other: [{ text: '그대로', end: true }] } };
    const r = withUploadScripts(loadBasePack(), [file('pack.json', JSON.stringify(pack)), file('scripts/ch1_intro.md', md('ch1_intro', 'md 판', '[장면 끝]'))], OPTS);
    const out = packOf(r.upload);
    expect(out.scripts.ch1_intro[0].text).toBe('md 판');
    expect(out.scripts.other[0].text).toBe('그대로');
    expect(out.version).toBe('1');
  });

  it('keeps the title each md script shows, over the pack.json title of the same script (critique 47)', () => {
    // Arrange
    const pack = { id: 'adult', version: '1', characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [],
      scripts: {}, scriptTitles: { up_a: '옛 제목', kept: '그대로' } };
    const upload = [file('pack.json', JSON.stringify(pack)), file('scripts/a.md', md('up_a', '줄.', '[장면 끝]'))];

    // Act
    const out = packOf(withUploadScripts(loadBasePack(), upload, OPTS).upload);

    // Assert
    expect(out.scriptTitles).toEqual({ up_a: 'up_a', kept: '그대로' });
  });

  it('gives an md script whose heading has no 「」 an empty title, so the bundled one never shows over it', () => {
    // Arrange: the writer took the 「」 off ch1_intro's heading on the server
    const base = loadBasePack();
    const plain = md('ch1_intro', '줄.', '[장면 끝]').replace(/「ch1_intro」/, '챕터 1 장면 1 대본');

    // Act
    const out = packOf(withUploadScripts(base, [file('scripts/ch1_intro.md', plain)], OPTS).upload);
    const merged = mergePacks([base, out]);

    // Assert
    expect(base.scriptTitles!.ch1_intro).toBe('발령');
    expect(out.scriptTitles).toEqual({ ch1_intro: '' });
    expect(sceneTitle(merged, 'ch1_intro')).toBe('제1장 1화');
  });

  it('knows the speakers the uploaded pack adds', () => {
    const pack = { id: 'adult', version: '1', characters: { nuri: { id: 'nuri', name: '누리' } }, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {} };
    const r = withUploadScripts(loadBasePack(), [file('pack.json', JSON.stringify(pack)), file('scripts/n.md', md('up_n', '**누리:** 안녕.', '[장면 끝]'))], OPTS);
    expect(packOf(r.upload).scripts.up_n[0].portrait).toEqual([{ char: 'nuri', pos: 'center' }]);
  });

  it('names a bad file by its place and line only, never its name or text', () => {
    const upload = [file('scripts/a.md', md('up_a', '줄.', '[장면 끝]')), file('scripts/secret-name.md', md('up_s', '# 비밀 대사', '[장면 끝]'))];
    let message = '';
    try { withUploadScripts(loadBasePack(), upload, OPTS); } catch (e) { message = (e as Error).message; }
    expect(message).toMatch(/^uploaded script 2 of 2, line 7 cannot be read/);
    expect(message).not.toMatch(/secret|비밀/);
  });

  it('says a pack.json that is not JSON, or not a pack, in a fixed line that never quotes the file', () => {
    // Arrange: a pack.json broken in the middle of a line of dialogue, and one that is a list.
    const secret = '비밀 대사 조각';
    const script = file('scripts/a.md', md('up_a', '창밖이 어둡다.', '[장면 끝]'));
    const failure = (pack: string): unknown => {
      try {
        withUploadScripts(loadBasePack(), [file('pack.json', pack), script], OPTS);
        return null;
      } catch (e) {
        return e;
      }
    };

    // Act
    const notJson = failure(`{"id":"adult","scenes":{"x": ${secret} 여기`), list = failure('["비밀"]');

    // Assert
    expect(notJson).toBeInstanceOf(UploadError);
    expect((notJson as Error).message).toBe('pack.json is not JSON');
    expect((list as Error).message).toBe('pack.json is not a pack');
  });

  it('stops when two files hold the same script id', () => {
    const upload = [file('scripts/a.md', md('same', '하나.', '[장면 끝]')), file('scripts/b.md', md('same', '둘.', '[장면 끝]'))];
    expect(() => withUploadScripts(loadBasePack(), upload, OPTS)).toThrow("script id 'same' is in uploaded scripts 1 and 2 of 2");
  });

  it('ignores md files outside the scripts folder', () => {
    const upload = [file('notes.md', 'x'), file('scripts/sub/a.md', 'x')];
    expect(withUploadScripts(loadBasePack(), upload, OPTS)).toEqual({ upload, scripts: 0, frames: [] });
  });

  it('reads a frame like any script and tells its ✎ lines by id and file line, sorted by id', () => {
    // Arrange: two files (z.md holds two scripts), a finished one, and ✎ in a note that never counts.
    const two = [
      ...md('up_z', '**태호:** ✎1 늦었다고 투덜댄다.', '[장면 끝]').split('\n'),
      '---', '', '## 둘째 (`up_b`)', '', '[메모: ✎ 그림 주문]', '"✎2 사과한다."', '[장면 끝]', '',
    ].join('\n');
    const upload = [
      file('scripts/z.md', two),
      file('scripts/a.md', md('up_a', '다 쓴 줄.', '[장면 끝]')),
      file('scripts/m.md', md('up_m', '✎ 창밖을 본다.', '**이준:** ✎ 끼어든다.', '[장면 끝]')),
    ];

    // Act
    const r = withUploadScripts(loadBasePack(), upload, OPTS);

    // Assert: md() puts the body from line 7; z.md's second script starts after its heading (line 12)
    expect(r.scripts).toBe(4);
    expect(r.frames).toEqual([{ id: 'up_b', lines: [15] }, { id: 'up_m', lines: [7, 8] }, { id: 'up_z', lines: [7] }]);
    expect(packOf(r.upload).scripts.up_z[0].text).toBe('✎1 늦었다고 투덜댄다.');
  });
});

describe('teaserOf / scriptTeasers (통합 할 일 5)', () => {
  /** A one-script md whose header has the given extra bullets. */
  const teased = (id: string, ...bullets: string[]) =>
    [`# 시험 「${id}」`, '', `- 스크립트 ID: \`${id}\``, ...bullets, '', '---', '', '줄.', '[장면 끝]', ''].join('\n');

  it('reads the header\'s 예고 bullet, trimmed; none, an empty one or one below the header is null', () => {
    expect(teaserOf(teased('a', '- 예고:  …오늘은 나한테 맡겨 '))).toBe('…오늘은 나한테 맡겨');
    expect(teaserOf(teased('a', '- 예고： 전각 쌍점도'))).toBe('전각 쌍점도');
    expect(teaserOf(teased('a'))).toBeNull();
    expect(teaserOf(teased('a', '- 예고: '))).toBeNull();
    expect(teaserOf([`# 시험`, '', '- 스크립트 ID: `a`', '', '---', '', '- 예고: 본문의 줄', ''].join('\n'))).toBeNull();
  });

  it('puts each file\'s teaser in scriptTeasers under its first script, and adds no key when no file has one', () => {
    // Arrange
    const upload = [file('scripts/a.md', teased('up_a', '- 예고: 오늘 밤은')), file('scripts/b.md', md('up_b', '줄.', '[장면 끝]'))];

    // Act
    const out = packOf(withUploadScripts(loadBasePack(), upload, OPTS).upload);
    const plain = packOf(withUploadScripts(loadBasePack(), [file('scripts/b.md', md('up_b', '줄.', '[장면 끝]'))], OPTS).upload);

    // Assert
    expect(out.scriptTeasers).toEqual({ up_a: '오늘 밤은' });
    expect('scriptTeasers' in plain).toBe(false);
  });

  it('never makes the pack check reject a pack, even for a teaser that is not text', () => {
    const base = loadBasePack();
    expect(validatePack(mergePacks([base, { ...base, scriptTeasers: { taeho_adult_1: '오늘 밤은' } }]))).toEqual([]);
    expect(validatePack(mergePacks([base, { ...base, scriptTeasers: { taeho_adult_1: 7 as unknown as string } }]))).toEqual([]);
  });

  it('leaves a teaser that still holds the frame mark ✎ out, so players never see the slot', () => {
    expect(teaserOf(teased('a', '- 예고: ✎ 한 줄 예고'))).toBeNull();
  });
});
