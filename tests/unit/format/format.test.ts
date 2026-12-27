// Vitest: sizes as the player reads them, and the particle after a name (src/core/format.ts).
import { describe, expect, it } from 'vitest';
import { formatBytes, josa, formatProgress, percent, signed } from '../../../src/core/format';

const KB = 1024, MB = 1024 * 1024;

describe('formatBytes', () => {
  it('writes megabytes with one decimal', () => {
    expect(formatBytes(23.4 * MB)).toBe('23.4 MB');
    expect(formatBytes(MB)).toBe('1.0 MB');
  });

  it('writes whole kilobytes under one megabyte', () => {
    expect(formatBytes(512 * KB)).toBe('512 KB');
    expect(formatBytes(1500)).toBe('1 KB');
  });

  it('never writes 1024 KB: that is one megabyte', () => {
    expect(formatBytes(MB - 1)).toBe('1.0 MB');
  });

  it('writes a file smaller than a kilobyte as 1 KB and nothing as 0 KB', () => {
    expect(formatBytes(10)).toBe('1 KB');
    expect(formatBytes(0)).toBe('0 KB');
  });

  it('treats a negative or broken size as nothing', () => {
    expect(formatBytes(-5)).toBe('0 KB');
    expect(formatBytes(Number.NaN)).toBe('0 KB');
  });
});

describe('formatProgress', () => {
  it('writes both numbers in the unit of the total', () => {
    expect(formatProgress(12.3 * MB, 23.4 * MB)).toBe('12.3 / 23.4 MB');
    expect(formatProgress(100 * KB, 23.4 * MB)).toBe('0.1 / 23.4 MB');
    expect(formatProgress(100 * KB, 400 * KB)).toBe('100 / 400 KB');
  });

  it('never shows more than the total', () => {
    expect(formatProgress(30 * MB, 23.4 * MB)).toBe('23.4 / 23.4 MB');
  });
});

describe('percent', () => {
  it('is a whole number from 0 to 100, rounded down', () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(3, 3)).toBe(100);
    expect(percent(5, 3)).toBe(100);
  });

  it('is 0 when the total is unknown', () => {
    expect(percent(10, 0)).toBe(0);
    expect(percent(10, -1)).toBe(0);
  });
});

describe('josa', () => {
  it('picks the particle that fits a name\'s last syllable', () => {
    expect(josa('강태호', '이가')).toBe('강태호가');
    expect(josa('백이준', '이가')).toBe('백이준이');
    expect(josa('백이준', '은는')).toBe('백이준은');
    expect(josa('무진', '을를')).toBe('무진을');
    expect(josa('태호', '과와')).toBe('태호와');
  });

  it('takes 로 after ㄹ and after a vowel, 으로 after another final consonant', () => {
    expect(josa('케어실', '으로로')).toBe('케어실로');
    expect(josa('로비', '으로로')).toBe('로비로');
    expect(josa('편성', '으로로')).toBe('편성으로');
  });

  it('gives the vowel form after a word that does not end in Hangul', () => {
    expect(josa('kai', '이가')).toBe('kai가');
    expect(josa('', '은는')).toBe('는');
  });
});

describe('signed', () => {
  it('writes a change with + from 0 up and the minus sign U+2212 below 0, as the care buttons do', () => {
    // Act / Assert: one sign on every screen that shows the same gauge (reward panel, bond call, care room).
    expect(signed(10)).toBe('+10');
    expect(signed(0)).toBe('+0');
    expect(signed(-34)).toBe('−34');
    expect(signed(-34)).not.toContain('-');
  });
});
