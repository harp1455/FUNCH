import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { UploadError, type UploadFile } from '../../../src/core/distribution';
import { withUploadScripts } from '../../../src/core/uploadScripts';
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
    expect(withUploadScripts(loadBasePack(), upload, OPTS)).toEqual({ upload, scripts: 0 });
  });
});
