// Vitest: sizes as the player reads them (src/core/format.ts).
import { describe, expect, it } from 'vitest';
import { formatBytes, formatProgress, percent } from '../../../src/core/format';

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
