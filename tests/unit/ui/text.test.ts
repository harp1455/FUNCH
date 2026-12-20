// Vitest: theme text styles become Phaser text configs by the rules of docs/ui/ui-direction.md §4.2-4.4.
import { describe, expect, it, vi } from 'vitest';
import type * as Phaser from 'phaser';
import { formatNumber, letterSpacingFor, setTextColor, textMetrics, textStyle } from '../../../src/ui/text';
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
