// Vitest: the pure timing math behind DialogueBox (typewriter, auto wait) and the danger Button (hold).
import { describe, expect, it } from 'vitest';
import { autoWaitMs, charsShown, holdProgress, revealLines, revealTotal } from '../../../src/ui/timing';

describe('charsShown', () => {
  it('reveals charsPerSec characters per second, rounded down', () => {
    expect(charsShown(0, 40, 100)).toBe(0);
    expect(charsShown(24, 40, 100)).toBe(0); // 0.96 characters
    expect(charsShown(25, 40, 100)).toBe(1);
    expect(charsShown(1000, 40, 100)).toBe(40);
  });

  it('never passes the total and never goes below zero', () => {
    expect(charsShown(60_000, 40, 12)).toBe(12);
    expect(charsShown(-50, 40, 12)).toBe(0);
  });

  it('shows everything at once when the speed is zero or less (instant text)', () => {
    expect(charsShown(0, 0, 12)).toBe(12);
    expect(charsShown(0, -1, 12)).toBe(12);
  });
});

describe('revealLines / revealTotal', () => {
  const lines = ['늦었군. 오늘 밤', '토벌은 셋이서 간다.'];

  it('counts UTF-16 code units of the wrapped lines, not the breaks between them', () => {
    expect(revealTotal(lines)).toBe(lines[0].length + lines[1].length);
    expect(revealTotal([])).toBe(0);
  });

  it('cuts across line breaks, keeping the break once the next line has started', () => {
    expect(revealLines(lines, 0)).toBe('');
    expect(revealLines(lines, 3)).toBe('늦었군');
    expect(revealLines(lines, lines[0].length)).toBe(lines[0]);
    expect(revealLines(lines, lines[0].length + 2)).toBe(`${lines[0]}\n토벌`);
    expect(revealLines(lines, 999)).toBe(lines.join('\n'));
  });

  it('never splits a surrogate pair', () => {
    const pair = ['a\u{1F525}b']; // a, U+1F525 (2 code units), b
    expect(revealLines(pair, 1)).toBe('a');
    expect(revealLines(pair, 2)).toBe('a\u{1F525}');
    expect(revealLines(pair, 3)).toBe('a\u{1F525}');
    expect(revealLines(pair, 4)).toBe('a\u{1F525}b');
  });
});

describe('autoWaitMs', () => {
  it('waits a base time plus a time per character', () => {
    expect(autoWaitMs(0, 1000, 50)).toBe(1000);
    expect(autoWaitMs(80, 1000, 50)).toBe(5000);
  });
});

describe('holdProgress', () => {
  it('rises linearly from 0 to 1 over the hold time and stays at 1', () => {
    expect(holdProgress(0, 600)).toBe(0);
    expect(holdProgress(300, 600)).toBe(0.5);
    expect(holdProgress(599, 600)).toBeLessThan(1);
    expect(holdProgress(600, 600)).toBe(1);
    expect(holdProgress(5000, 600)).toBe(1);
  });

  it('is 0 before the hold starts and 1 at once when no hold is needed', () => {
    expect(holdProgress(-10, 600)).toBe(0);
    expect(holdProgress(0, 0)).toBe(1);
  });
});
