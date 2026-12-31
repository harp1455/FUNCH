import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convert, descriptionsIn, FRAME_MARK, frameSlots, hasKey, isFrameItem, isFrameText, keyBefore, lineCount, newDocMarkdown, nextFrame, setHeader, setHeading, speakersIn } from '../../src/core/docs';
import { checkForGame } from '../../src/core/gameCheck';
import type { Choice } from '../../src/core/model';
import { DEFAULT_SETTINGS } from '../../src/core/settings';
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

describe('frame slots (✎ lines still to write)', () => {
  const md = () => readFileSync(new URL('../fixtures/frame.md', import.meta.url), 'utf8');
  const frame = () => parse(md());
  const keys = (d: ReturnType<typeof parse>) => frameSlots(d).map(f => f.key);

  it('uses a frame fixture that comes back byte for byte and that the game reads', () => {
    expect(serialize(frame())).toBe(md());
    expect(checkForGame(frame(), DEFAULT_SETTINGS).ok).toBe(true);
  });

  it('takes ✎ anywhere in the text, quotes included', () => {
    expect(FRAME_MARK).toBe('\u270E');
    expect(isFrameText('✎3 담당관의 시선이 손끝에 머문다.')).toBe(true);
    expect(isFrameText('"✎ 괜찮냐고 묻는다."')).toBe(true);
    expect(isFrameText('괜찮다니까.')).toBe(false);
  });

  it('lists narration, speech, player lines and options in the order they are shown, branches after their options', () => {
    // Arrange
    const d = frame();
    const items = d.scripts[0].items;
    const choice = items.find((i): i is Choice => i.kind === 'choice')!;
    // Act
    const slots = frameSlots(d);
    // Assert
    const kinds = items.filter(i => slots.some(f => f.key === i.id)).map(i => i.kind);
    expect(kinds).toEqual(['narration', 'speech', 'player']);
    expect(slots.map(f => f.key).slice(3)).toEqual([`o:${choice.options[0].id}`, choice.options[0].branch![0].id]);
    expect(slots.every(f => f.scriptIdx === 0)).toBe(true);
  });

  it('never counts [메모], [효과음], [음악] or memo lines, but counts other directions', () => {
    const d = parse('- 스크립트 ID: `t`\n---\n[메모: ✎ 그림]\n[효과음: ✎ 문]\n[음악:✎ 밤]\n- ✎ 적어 둠\n[연출: ✎ 자막]\n지문.\n');
    const items = d.scripts[0].items;
    expect(items.map(isFrameItem)).toEqual([false, false, false, false, true, false]);
    expect(keys(d)).toEqual([items[4].id]);
  });

  it('counts an option by its own text, quotes and all, and only while it carries ✎', () => {
    const d = parse('- 스크립트 ID: `t`\n---\n지문.\n> **선택지**\n> 1. "✎ 묻는다."\n> 2. "괜찮아."\n');
    const c = d.scripts[0].items[1] as Choice;
    expect(c.options[0].text).toBe('"✎ 묻는다."');
    expect(keys(d)).toEqual([`o:${c.options[0].id}`]);
  });

  it('counts a speaker left to choose and an option whose effects carry ✎, as the publish log does', () => {
    // Arrange: the game reads both (speaker '✎', option flag '✎x'); src/core/frameMarks.ts counts both rows
    const d = parse('- 스크립트 ID: `t`\n---\n**✎:** 누가 말한다.\n> **선택지**\n> 1. 가 → 플래그 ✎x\n> 2. 나\n');
    const [speech, choice] = d.scripts[0].items as [ReturnType<typeof parse>['scripts'][0]['items'][0], Choice];
    // Act / Assert
    expect(isFrameItem(speech)).toBe(true);
    expect(keys(d)).toEqual([speech.id, `o:${choice.options[0].id}`]);
  });

  it('finds the slot of every script, with its script index', () => {
    const d = parse('- 스크립트 ID: `a`\n---\n✎ 하나\n\n---\n\n## 둘 (`b`)\n\n✎ 둘\n');
    expect(frameSlots(d).map(f => f.scriptIdx)).toEqual([0, 1]);
  });

  it('goes to the next slot after a row, wrapping to the first, and starts at the top without one', () => {
    // Arrange
    const d = frame();
    const slots = frameSlots(d);
    const plain = d.scripts[0].items.find(i => i.kind === 'speech' && i.text === '괜찮다니까.')!;
    // Act / Assert
    expect(nextFrame(d, null)).toEqual(slots[0]);
    expect(nextFrame(d, slots[0].key)).toEqual(slots[1]);
    expect(nextFrame(d, plain.id)).toEqual(slots[3]);
    expect(nextFrame(d, slots[4].key)).toEqual(slots[0]);
    expect(nextFrame(d, 'gone')).toEqual(slots[0]);
    expect(nextFrame(ch1(), null)).toBeNull();
  });

  it('keyBefore gives the place before a row or option that went, so the next ✎ is the one after it', () => {
    const d = parse('- 스크립트 ID: `t`\n---\n✎ 맨 앞.\n\n> **선택지**\n> 1. 가\n> 2. ✎ 둘째\n> 3. ✎ 셋째\n\n다음.\n');
    const c = d.scripts[0].items[1] as Choice;
    const [o1, o2, o3] = c.options;
    const gone = { ...d, scripts: [{ ...d.scripts[0], items: [d.scripts[0].items[0], { ...c, options: [o1, o3] }, d.scripts[0].items[2]] }] };
    expect(hasKey(d, `o:${o2.id}`)).toBe(true);
    expect(hasKey(gone, `o:${o2.id}`)).toBe(false);
    const k = keyBefore(d, gone, `o:${o2.id}`);
    expect(k).toBe(`o:${o1.id}`);
    expect(nextFrame(gone, k)!.key).toBe(`o:${o3.id}`);
    // nothing before: null, so the next ✎ is looked for from the top
    expect(keyBefore(d, gone, d.scripts[0].items[0].id)).toBeNull();
  });
});
