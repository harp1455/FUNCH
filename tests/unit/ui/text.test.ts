// Vitest: theme text styles become Phaser text configs by the rules of docs/ui/ui-direction.md §4.2-4.4.
import { describe, expect, it, vi } from 'vitest';
import type * as Phaser from 'phaser';
import { fitText, formatNumber, letterSpacingFor, setTextColor, splitTwoLines, textMetrics, textStyle } from '../../../src/ui/text';
import { loadTheme } from '../../../src/ui/theme';

const theme = loadTheme();

describe('textStyle', () => {
  it('takes family, weight and size from the theme, never a system font', () => {
    const s = textStyle(theme, 'label', theme.colors.bg);
    expect(s.fontFamily).toBe(theme.fonts.display);
    expect(s.fontStyle).toBe(String(theme.text.label.weight));
    expect(s.fontSize).toBe(`${theme.text.label.size}px`);
    expect(s.color).toBe(theme.colors.bg);
  });

  it('wraps by word (어절) when a width is given, and not otherwise', () => {
    expect(textStyle(theme, 'dialogue', theme.colors.text, { wrapWidth: 1440 }).wordWrap)
      .toEqual({ width: 1440, useAdvancedWrap: true });
    expect(textStyle(theme, 'label', theme.colors.text).wordWrap).toBeUndefined();
  });
});

describe('textMetrics', () => {
  it('makes one line exactly size x lineHeight tall, so layouts can count lines', () => {
    const m = textMetrics(theme.text.dialogue);
    expect(m.fontSize).toBe(Math.round(theme.text.dialogue.size * theme.text.dialogue.lineHeight));
    expect(m.ascent + m.descent).toBe(m.fontSize);
    expect(m.ascent).toBeGreaterThan(m.descent);
  });
});

describe('letterSpacingFor', () => {
  it('tightens display type by 1% from 44px up', () => {
    expect(letterSpacingFor(theme.text.heading)).toBeCloseTo(-0.01 * theme.text.heading.size, 6);
    expect(letterSpacingFor(theme.text.label)).toBe(0); // 36px display: untouched
  });

  it('opens small number type by 4% at 26px and below', () => {
    expect(letterSpacingFor(theme.text.numberSmall)).toBeCloseTo(0.04 * theme.text.numberSmall.size, 6);
    expect(letterSpacingFor(theme.text.numberStat)).toBe(0);
  });

  it('leaves body type alone', () => {
    expect(letterSpacingFor(theme.text.dialogue)).toBe(0);
  });
});

describe('formatNumber', () => {
  it('groups thousands with commas (doc §4.4: "12,480")', () => {
    expect(formatNumber(12480)).toBe('12,480');
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(1234567)).toBe('1,234,567');
  });

  it('rounds to a whole number first', () => {
    expect(formatNumber(999.6)).toBe('1,000');
  });
});

describe('setTextColor', () => {
  /** A Text stand-in: Phaser's setColor re-renders and re-uploads the text every time it is called. */
  const fakeText = (color: string) => {
    const t = { style: { color }, setColor: vi.fn((c: string) => { t.style.color = c; return t; }) };
    return t;
  };

  it('re-colours a text whose colour changes', () => {
    const t = fakeText('#000000');
    setTextColor(t as unknown as Phaser.GameObjects.Text, '#FFFFFF');
    expect(t.setColor).toHaveBeenCalledTimes(1);
    expect(t.style.color).toBe('#FFFFFF');
  });

  it('leaves a text alone when the colour is the same (no re-render, no upload)', () => {
    const t = fakeText('#C42537');
    setTextColor(t as unknown as Phaser.GameObjects.Text, '#C42537');
    expect(t.setColor).not.toHaveBeenCalled();
  });
});

/** A stand-in text: each character 20 px wide, each line 30 px tall (the longest line sets the width). */
function fakeText(): Phaser.GameObjects.Text & { scale: number } {
  const t = {
    text: '', scale: 1,
    get width() { return Math.max(...t.text.split('\n').map(l => [...l].length)) * 20; },
    get height() { return t.text.split('\n').length * 30; },
    setText(s: string) { t.text = s; return t; },
    setScale(s: number) { t.scale = s; return t; },
  };
  return t as unknown as Phaser.GameObjects.Text & { scale: number };
}

describe('splitTwoLines', () => {
  it('breaks at the space that leaves the two lines most even', () => {
    expect(splitTwoLines('폭주 러닝머신')).toBe('폭주\n러닝머신');
    expect(splitTwoLines('아주 긴 적 이름')).toBe('아주 긴\n적 이름');
  });

  it('gives null for a name with no space', () => {
    expect(splitTwoLines('강태호')).toBeNull();
  });
});

describe('fitText', () => {
  it('leaves a name that fits at full size', () => {
    const t = fakeText();
    fitText(t, '강태호', { w: 88, h: 50 });
    expect(t.text).toBe('강태호');
    expect(t.scale).toBe(1);
  });

  it('shrinks a slightly long name to the room', () => {
    const t = fakeText();
    fitText(t, '폭주 덤벨', { w: 88, h: 50 });
    expect(t.text).toBe('폭주 덤벨');
    expect(t.scale).toBeCloseTo(88 / 100);
  });

  it('puts a long name with a space on two lines rather than make it tiny', () => {
    const t = fakeText();
    fitText(t, '폭주 러닝머신', { w: 88, h: 50 }, 0.75);
    expect(t.text).toBe('폭주\n러닝머신');
    expect(t.width * t.scale).toBeLessThanOrEqual(88);
    expect(t.height * t.scale).toBeLessThanOrEqual(50);
    expect(t.scale).toBeGreaterThanOrEqual(0.75);
  });

  it('cuts the end with … only when nothing else fits, and what is left fits', () => {
    const t = fakeText();
    fitText(t, '아주아주아주긴이름', { w: 88, h: 50 }, 0.75);
    expect(t.text.endsWith('…')).toBe(true);
    expect(t.width * t.scale).toBeLessThanOrEqual(88);
    expect(t.scale).toBe(0.75);
  });

  it('with breakWords fills two lines, breaking inside a word too long for one, rather than cut it short', () => {
    // Arrange: 20 characters with no space, a room of 10 characters by two lines.
    const t = fakeText(), title = '겨울지부송년회와눈길토벌대작전개막축제야';

    // Act
    fitText(t, title, { w: 200, h: 60 }, 0.8, { breakWords: true });

    // Assert
    expect(t.text).toBe('겨울지부송년회와눈길\n토벌대작전개막축제야');
    expect(t.width * t.scale).toBeLessThanOrEqual(200);
    expect(t.height * t.scale).toBeLessThanOrEqual(60);
  });

  it('with breakWords breaks at a space when the rest fits the second line, and inside the long word when it would not', () => {
    const t = fakeText();
    fitText(t, '눈 내리는 지부송년회와토벌대', { w: 200, h: 60 }, 0.8, { breakWords: true });
    expect(t.text).toBe('눈 내리는\n지부송년회와토벌대');
    fitText(t, '겨울 지부송년회와눈길토벌대작전', { w: 200, h: 60 }, 0.8, { breakWords: true });
    expect(t.text).toBe('겨울 지부송년회와눈\n길토벌대작전');
  });

  it('with breakWords cuts the second line with … when two lines are not enough', () => {
    const t = fakeText();
    fitText(t, '가나다라마바사아자차카타파하가나다라마바사아자차카타', { w: 200, h: 60 }, 0.8, { breakWords: true });
    const [first, second] = t.text.split('\n');
    expect(first).toBe('가나다라마바사아자차');
    expect(second.endsWith('…')).toBe(true);
    expect(t.width * t.scale).toBeLessThanOrEqual(200);
  });

  it('without breakWords still never breaks a name inside a word', () => {
    const t = fakeText();
    fitText(t, '겨울지부송년회와눈길토벌대작전개막축제야', { w: 200, h: 60 }, 0.8);
    expect(t.text.includes('\n')).toBe(false);
    expect(t.text.endsWith('…')).toBe(true);
  });

  it('starts again from the full name each time (a chip that grows shows more)', () => {
    const t = fakeText();
    fitText(t, '아주아주아주긴이름', { w: 88, h: 50 }, 0.75);
    fitText(t, '아주아주아주긴이름', { w: 400, h: 50 }, 0.75);
    expect(t.text).toBe('아주아주아주긴이름');
    expect(t.scale).toBe(1);
  });
});
