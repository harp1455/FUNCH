// Vitest: the lost result's tip and streak help (spec docs/superpowers/specs/2026-12-26-battle-teaching-design.md
// §5): the tip line for why the battle was lost (with the AUTO line after a big attack under AUTO), and
// the help the result offers first once the same hunt was lost lossHelpAt times in a row.
import { describe, expect, it } from 'vitest';
import { LOSS_CAUSE_NAMES, lossHelp, lossTip } from '../../../src/core/lossTip';
import type { LossCause } from '../../../src/core/battleGuide';
import { BLOCK_ASSISTS } from '../../../src/core/settings';

/** The longest tip line the result's board fits on one line (body text, the board's inner width). */
const LINE_MAX = 30;
const CAUSES: LossCause[] = ['big', 'rounds', 'worn'];

describe('lossTip', () => {
  it('tells how to meet a big attack, in the spec table words', () => {
    // Act
    const tip = lossTip('big', false);

    // Assert
    expect(tip).toEqual(['큰 공격은 고리가 원에 닿을 때 눌러 막는다.']);
  });

  it('adds that 막기 is still pressed by hand when AUTO was on for a big attack', () => {
    // Act
    const tip = lossTip('big', true);

    // Assert
    expect(tip).toEqual(['큰 공격은 고리가 원에 닿을 때 눌러 막는다.', 'AUTO 중에도 막기는 직접 누른다.']);
  });

  it('tells how to finish sooner when the round limit ran out, AUTO or not', () => {
    // Act
    const tips = [lossTip('rounds', false), lossTip('rounds', true)];

    // Assert
    expect(tips).toEqual([['약점을 찔러 자세를 무너뜨리고 전원 협공으로 몰아친다.'], ['약점을 찔러 자세를 무너뜨리고 전원 협공으로 몰아친다.']]);
  });

  it('points to 강화 and weak skills when the party was worn down, AUTO or not', () => {
    // Act
    const tips = [lossTip('worn', false), lossTip('worn', true)];

    // Assert
    const worn = ['편성에서 강화하면 버티기 쉽다.', '약점 스킬로 자세를 깎는다.'];
    expect(tips).toEqual([worn, worn]);
  });

  it('keeps every line short enough for one line of the board, and gives each cause a name', () => {
    // Act
    const lines = CAUSES.flatMap((c) => [...lossTip(c, false), ...lossTip(c, true)]);

    // Assert
    for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(LINE_MAX);
    for (const c of CAUSES) expect(LOSS_CAUSE_NAMES[c].length, c).toBeGreaterThan(0);
  });

  it('returns a new list each time, so a caller cannot change the next tip', () => {
    // Arrange
    const first = lossTip('worn', false);

    // Act
    first.push('x');

    // Assert
    expect(lossTip('worn', false)).toHaveLength(2);
  });
});

describe('lossHelp', () => {
  it('offers nothing below the threshold', () => {
    // Act
    const helps = BLOCK_ASSISTS.flatMap((b) => [lossHelp(b.id, 0, 2), lossHelp(b.id, 1, 2)]);

    // Assert
    expect(helps.every((h) => h === null)).toBe(true);
  });

  it('offers 넉넉하게 when 막기 판정 is 직접, at the threshold', () => {
    // Act
    const help = lossHelp('tap', 2, 2);

    // Assert
    expect(help).toMatchObject({ kind: 'easy', lost: 2, offer: { label: '넉넉하게로 바꾸기', done: '넉넉하게로 바꿨다', block: 'easy' } });
    expect(help!.line).toBe('같은 토벌에서 2번 연달아 졌다');
  });

  it('offers 자동 when 막기 판정 is 넉넉하게, and counts the losses in the line', () => {
    // Act
    const help = lossHelp('easy', 3, 2);

    // Assert
    expect(help).toMatchObject({ kind: 'auto', lost: 3, offer: { label: '자동으로 바꾸기', done: '자동으로 바꿨다', block: 'auto' } });
    expect(help!.line).toBe('같은 토벌에서 3번 연달아 졌다');
  });

  it('recommends 편성·강화 with no setting to change when 막기 판정 is already 자동', () => {
    // Act
    const help = lossHelp('auto', 2, 2);

    // Assert
    expect(help).toMatchObject({ kind: 'party', lost: 2, offer: null });
    expect(help!.hint).toContain('편성·강화');
  });

  it('goes by the threshold it is given: at 1 the first loss already gets help', () => {
    // Act
    const helps = [lossHelp('tap', 1, 1), lossHelp('tap', 2, 3)];

    // Assert
    expect(helps[0]?.kind).toBe('easy');
    expect(helps[1]).toBeNull();
  });

  it('gives every help a hint, and every offer a setting other than the one it replaces', () => {
    // Act
    const helps = BLOCK_ASSISTS.map((b) => ({ from: b.id, help: lossHelp(b.id, 5, 2)! }));

    // Assert
    for (const { from, help } of helps) {
      expect(help.hint.length, from).toBeGreaterThan(0);
      if (help.offer) expect(help.offer.block, from).not.toBe(from);
    }
  });
});
