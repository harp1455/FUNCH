import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Item } from '../../src/core/model';
import { parse } from '../../src/core/parse';
import { next, start, view, type Cursor } from '../../src/core/play';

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

  it('starts from a chosen item', () => {
    const s = ch1();
    const target = s.items[10];
    expect(view(start(s, target.id))?.id).toBe(target.id);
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
