import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Item } from '../../src/core/model';
import { parse } from '../../src/core/parse';
import { next, noteOf, positionOf, start, view, type Cursor } from '../../src/core/play';
import { parseScriptsMd } from '../../src/vendor/game/scriptMd';

const ch1 = () => parse(readFileSync(new URL('../fixtures/ch1-01.md', import.meta.url), 'utf8')).scripts[0];
const text = (i: Item | null) => (i && 'text' in i ? i.text : i?.kind ?? null);

/** Advances until a choice (or the end), collecting texts. */
function readUntilChoice(c: Cursor): { c: Cursor; texts: (string | null)[] } {
  const texts: (string | null)[] = [];
  while (!c.done && view(c)?.kind !== 'choice') {
    texts.push(text(view(c)));
    c = next(c);
  }
  return { c, texts };
}

describe('preview cursor', () => {
  it('starts on the first visible line with the background set', () => {
    const c = start(ch1());
    expect(text(view(c))).toBe('합격 통지서에는 분명 이렇게 적혀 있었다.');
    expect(c.bg).toBe('낡은 3층 건물 앞, 낮');
  });

  it('walks choice 1 into its branch and then past the join', () => {
    let { c } = readUntilChoice(start(ch1()));
    c = next(c, 0);
    expect(text(view(c))).toBe('원래는 아니지. 근데 우리 지부에 담당관이 몇 명 있는 줄 알아?');
    c = next(next(c));
    expect(text(view(c))).toBe('그리고 하나 더. 이번 분기 토벌 실적을 못 채우면 우리 지부는 옆 지부랑 통폐합이야.');
  });

  it('tallies affection from the chosen option', () => {
    let { c } = readUntilChoice(start(ch1()));
    c = next(c, 1);
    c = readUntilChoice(c).c;
    c = next(c, 0);
    expect(c.affection).toEqual({ 이준: 1 });
  });

  it('shows a direction note only with the next line', () => {
    const doc = parse('[연출: 문이 열린다]\n\n첫 줄\n\n둘째 줄\n').scripts[0];
    let c = start(doc);
    expect(c.note).toBe('연출: 문이 열린다');
    c = next(c);
    expect(c.note).toBeNull();
  });

  it('shows every direction before a line, so a [CG] or [모습] never hides the caption', () => {
    const c = start(parse('[연출: 털이 걷힌다]\n\n[모습: 무진 기본]\n\n[CG: 닫기]\n\n첫 줄\n').scripts[0]);
    expect(c.note).toBe('연출: 털이 걷힌다 / 모습: 무진 기본 / CG: 닫기');
  });

  it('starts from a chosen line after the doc was saved and read again (review E-06)', () => {
    const md = '- 스크립트 ID: `t`\n---\n하나\n둘\n셋\n';
    const before = parse(md).scripts[0];
    const pos = positionOf(before.items, before.items[2].id)!;
    expect(text(view(start(parse(md).scripts[0], pos)))).toBe('셋');
  });

  it('starts from a line inside a branch', () => {
    const s = ch1();
    const choice = s.items.find(i => i.kind === 'choice' && i.options[1].branch?.length)!;
    if (choice.kind !== 'choice') throw new Error('no choice');
    const inBranch = choice.options[1].branch![0];
    const pos = positionOf(s.items, inBranch.id)!;
    expect(pos.split('.')).toHaveLength(3);
    const c = start(ch1(), pos);
    expect(text(view(c))).toBe(text(inBranch));
  });

  it('a bad position starts at the top', () => {
    expect(text(view(start(ch1(), '999')))).toBe(text(view(start(ch1()))));
  });

  it('reads the outer second branch after an inner choice that ended (review M-02)', () => {
    const s = parse('- 스크립트 ID: `t`\n---\n밖\n> **선택지**\n> 1. 가\n> 2. 나\n**(1 선택)**\n안\n> **선택지**\n> 1. 다\n**(1 선택)**\n다 끝\n[장면 끝]\n**(2 선택)**\n나 끝\n[장면 끝]\n').scripts[0];
    let c = next(start(s));
    expect(view(c)?.kind).toBe('choice');
    c = next(c, 1);
    expect(text(view(c))).toBe('나 끝');
  });

  it('a system notice without a space is shown, and the scene goes on (review M-03)', () => {
    const s = parse('- 스크립트 ID: `t`\n---\n앞\n[시스템:공지]\n뒤\n').scripts[0];
    const read = readUntilChoice(start(s)).texts;
    expect(read).toEqual(['앞', '공지', '뒤']);
  });

  it('counts affection written with a space after the sign (review M-04)', () => {
    const s = parse('- 스크립트 ID: `t`\n---\n문\n> **선택지**\n> 1. 가 → 태호 호감도 + 1\n끝\n').scripts[0];
    const c = next(next(start(s)), 0);
    expect(c.affection).toEqual({ 태호: 1 });
  });

  it('ends at the scene-end flow line', () => {
    let { c } = readUntilChoice(start(ch1()));
    c = readUntilChoice(next(c, 0)).c;
    const rest = readUntilChoice(next(c, 0));
    expect(rest.c.done).toBe(true);
    expect(view(rest.c)).toBeNull();
    expect(rest.texts.at(-1)).toBe('두 사람의 시선이 나에게 모였다. 출근한 지 사십 분. 내 첫 업무는 폭주한 헬스장이었다.');
  });
});

describe('preview of the directives the screen never shows (spec 2026-12-31-script-editor-polish §5)', () => {
  const sc = (body: string) => parse(`# 시험\n\n- 스크립트 ID: \`t\`\n\n---\n\n${body}\n[장면 끝]\n`).scripts[0];
  it('hides [메모] and sound cues without a sound name, and shows the rest with the next line', () => {
    const c = start(sc('[메모: 그림 요청]\n[효과음: sfx_door 문 소리]\n[효과음: ✎ 소리]\n[음악: 끄기]\n[CG: cg_a_01]\n[화면: 흔들림]\n지문.'));
    expect(text(view(c))).toBe('지문.');
    expect(c.note).toBe('♪ 효과음 sfx_door / ♪ 음악 끄기 / CG: cg_a_01 / 화면: 흔들림');
    expect(start(sc('[메모: 메모만]\n[음악: 아직 없음]\n지문.')).note).toBeNull();
  });

  it('shows only the effective music and CG, preserving each sound effect', () => {
    expect(start(sc('[음악: bgm_a]\n확인.\n[음악: 끄기]')).note).toBe('♪ 음악 끄기');
    expect(start(sc('[음악: bgm_a]\n[효과음: sfx_a]\n[음악: bgm_b]\n[효과음: sfx_b]\n[음악: ]\n확인.')).note)
      .toBe('♪ 효과음 sfx_a / ♪ 음악 bgm_b / ♪ 효과음 sfx_b');
    expect(start(sc('[CG: cg_a]\n[CG: 닫기]\n확인.')).note).toBe('CG: 닫기');
    expect(start(sc('[음악: bgm_a]\n확인.\n[음악: 끄기]\n> **선택지**\n> 1. 예\n> 2. 아니오\n\n마침.')).note).toBe('♪ 음악 끄기');
  });

  it('plays a sound cue where the game does: dropped at a branch end, with the line before a choice or the scene end', () => {
    const md = (body: string) => `# 시험\n\n- 스크립트 ID: \`t\`\n\n---\n\n${body}\n[장면 끝]\n`;
    const heardOn = (body: string) => parseScriptsMd(md(body), { file: 't.md', cast: {} })[0].lines.filter(l => l.sfx?.length).map(l => [l.text, l.sfx]);
    // before (2 선택): the game drops it, so the line after the join has none
    const fork = '앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n[효과음: sfx_door]\n\n**(2 선택)**\n둘.\n\n**(합류)**\n뒤.';
    expect(heardOn(fork)).toEqual([]);
    let c = next(start(sc(fork)));
    expect(view(c)?.kind).toBe('choice');
    c = next(c, 0);
    expect(text(view(c))).toBe('하나.');
    c = next(c);
    expect(text(view(c))).toBe('뒤.');
    expect(c.note).toBeNull();
    // before the scene end: with the last line, and not again at the end
    expect(heardOn('마지막 줄.\n[효과음: sfx_hit]')).toEqual([['마지막 줄.', ['sfx_hit']]]);
    c = start(sc('마지막 줄.\n[효과음: sfx_hit]'));
    expect(c.note).toBe('♪ 효과음 sfx_hit');
    c = next(c);
    expect(c.done).toBe(true);
    expect(c.note).toBeNull();
    // before a choice: with the line that carries it
    const ask = '앞.\n[효과음: sfx_x]\n> **선택지**\n> 1. 가\n> 2. 나\n\n뒤.';
    expect(heardOn(ask)).toEqual([['앞.', ['sfx_x']]]);
    c = start(sc(ask));
    expect(c.note).toBe('♪ 효과음 sfx_x');
    c = next(c);
    expect(view(c)?.kind).toBe('choice');
    expect(c.note).toBeNull();
  });

  it('plays a sound cue after a (합류) right before the scene end on the one path that reaches it, as the game does', () => {
    const md = (body: string) => `# 시험\n\n- 스크립트 ID: \`t\`\n\n---\n\n${body}\n[장면 끝]\n`;
    const heardOn = (body: string) => parseScriptsMd(md(body), { file: 't.md', cast: {} })[0].lines.filter(l => l.sfx?.length).map(l => [l.text, l.sfx]);
    /** The note on each line the preview shows, picking `picks` at the choices in turn. */
    const notes = (body: string, picks: number[]) => {
      const seen: [string | null, string | null][] = [];
      let c = start(sc(body));
      for (let k = 0; !c.done && k < 40; k++) {
        const it = view(c);
        seen.push([text(it), c.note]);
        c = it?.kind === 'choice' ? next(c, picks.shift()) : next(c);
      }
      return seen;
    };
    // one path reaches the (합류), the other ended: the cue sounds on that path's last line
    const one = '앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n[장면 끝]\n\n**(2 선택)**\n둘.\n\n**(합류)**\n[효과음: sfx_door]';
    expect(heardOn(one)).toEqual([['둘.', ['sfx_door']]]);
    expect(notes(one, [1])).toEqual([['앞.', null], ['choice', null], ['둘.', '♪ 효과음 sfx_door']]);
    expect(notes(one, [0])).toEqual([['앞.', null], ['choice', null], ['하나.', null]]);
    // both paths reach it: the game has no one line to put it on
    const two = '앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n\n**(2 선택)**\n둘.\n\n**(합류)**\n[효과음: sfx_door]';
    expect(heardOn(two)).toEqual([]);
    expect(notes(two, [1])).toEqual([['앞.', null], ['choice', null], ['둘.', null]]);
    // the one path runs through an inner choice that is the last row of its branch
    const inner = '앞.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n하나.\n[장면 끝]\n\n**(2 선택)**\n둘.\n> **선택지**\n> 1. 다\n> 2. 라\n\n**(1 선택)**\n셋.\n[장면 끝]\n\n**(2 선택)**\n넷.\n\n**(합류)**\n\n**(합류)**\n[효과음: sfx_door]';
    expect(heardOn(inner)).toEqual([['넷.', ['sfx_door']]]);
    expect(notes(inner, [1, 1])).toEqual([['앞.', null], ['choice', null], ['둘.', null], ['choice', null], ['넷.', '♪ 효과음 sfx_door']]);
    expect(notes(inner, [1, 0])).toEqual([['앞.', null], ['choice', null], ['둘.', null], ['choice', null], ['셋.', null]]);
  });

  it('says a direction note as the game would', () => {
    expect(noteOf('메모', '그림')).toBeNull();
    expect(noteOf('음악', 'bgm_story 잔잔하게')).toBe('♪ 음악 bgm_story');
    expect(noteOf('효과음', '')).toBeNull();
    expect(noteOf('연출', '경보음')).toBe('연출: 경보음');
  });
});
