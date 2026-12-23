import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convert, descriptionsIn, lineCount, newDocMarkdown, setHeader, setHeading, speakersIn } from '../../src/core/docs';
import { parse } from '../../src/core/parse';
import { serialize } from '../../src/core/serialize';

const ch1 = () => parse(readFileSync(new URL('../fixtures/ch1-01.md', import.meta.url), 'utf8'));

describe('docs helpers', () => {
  it('makes a new doc that parses with a title, an id and no lines', () => {
    const doc = parse(newDocMarkdown(new Date(2026, 11, 20)));
    expect(doc.title).toBe('새 대본');
    expect(doc.scripts[0].scriptId).toBe('new_script');
    expect(doc.scripts[0].items).toHaveLength(0);
    expect(doc.header).toContain('- 작성일: 2026-12-20 · 상태: 초안');
  });

  it('setHeader updates title and id and keeps the body', () => {
    const doc = setHeader(ch1(), '# 바뀐 제목\n\n- 스크립트 ID: `ch1_new`');
    expect(doc.title).toBe('바뀐 제목');
    expect(doc.scripts[0].scriptId).toBe('ch1_new');
    const md = serialize(doc);
    expect(md.startsWith('# 바뀐 제목\n\n- 스크립트 ID: `ch1_new`\n\n---\n')).toBe(true);
    expect(parse(md).scripts[0].items.length).toBe(ch1().scripts[0].items.length);
  });

  it('setHeading reads the id from backticks', () => {
    const doc = parse(readFileSync(new URL('../fixtures/ch1-02.md', import.meta.url), 'utf8'));
    expect(setHeading(doc, 1, '마무리 (`ch1_after`)').scripts[1]).toMatchObject({ heading: '## 마무리 (`ch1_after`)', scriptId: 'ch1_after' });
  });

  it('converts between text kinds keeping the text', () => {
    const item = ch1().scripts[0].items[1];
    const speech = convert(item, 'speech', '태호');
    expect(speech).toMatchObject({ kind: 'speech', speaker: '태호', id: item.id, text: '합격 통지서에는 분명 이렇게 적혀 있었다.' });
    expect(convert(speech, 'player')).toMatchObject({ kind: 'player', open: '"', close: '"' });
  });

  it('lists speakers by use and descriptions once', () => {
    const doc = ch1();
    expect(speakersIn(doc)[0]).toBe('오 지부장');
    expect(speakersIn(doc)).toContain('???');
    expect(descriptionsIn(doc)[0]).toEqual({ tag: '배경', text: '낡은 3층 건물 앞, 낮' });
    expect(lineCount(doc)).toBeGreaterThan(40);
  });

  it('lists only the descriptions a picture key can stand for', () => {
    const doc = parse('- 스크립트 ID: `t`\n---\n[배경: 숙소 공용실, 밤]\n[CG: cg_taeho_gym_01]\n[연출: 열기]\n[모습: 무진 수인]\n[등장: 무진]\n하나\n');
    expect(descriptionsIn(doc)).toEqual([{ tag: '배경', text: '숙소 공용실, 밤' }, { tag: '연출', text: '열기' }]);
  });
});
