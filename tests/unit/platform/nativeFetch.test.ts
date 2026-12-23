// Vitest: the Android fetches (src/platform/appUpdate.ts) hand the server's HTTP Date to the clock
// they are given: a positive date is reported, 0 (no Date header) and an older APK's answer
// without one are not, and the bytes and text come through as before. Capacitor is replaced by a
// stand-in plugin, so nothing leaves the machine.
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What the stand-in plugin answers next. */
const answer: { date?: number } = {};

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android' },
  registerPlugin: () => ({
    fetchBytes: async () => ({ data: btoa('ok'), ...answer }),
    fetchText: async () => ({ text: '{"build":1}', ...answer }),
  }),
}));

const { appUpdater, nativeFetchBytes } = await import('../../../src/platform/appUpdate');

const SERVER = Date.parse('2027-01-03T12:00:00+09:00');

beforeEach(() => {
  delete answer.date;
});

describe('nativeFetchBytes', () => {
  it('reports the answer\'s date and gives the bytes', async () => {
    // Arrange
    const seen: number[] = [];
    answer.date = SERVER;

    // Act
    const bytes = await nativeFetchBytes((ms) => seen.push(ms))!('https://cdn.example.com/funch/live/manifest.json');

    // Assert
    expect(new TextDecoder().decode(bytes)).toBe('ok');
    expect(seen).toEqual([SERVER]);
  });

  it('reports nothing for a date of 0 or an answer without one (an older APK)', async () => {
    // Arrange
    const seen: number[] = [];
    const fetchBytes = nativeFetchBytes((ms) => seen.push(ms))!;

    // Act
    answer.date = 0;
    await fetchBytes('https://cdn.example.com/a');
    delete answer.date;
    await fetchBytes('https://cdn.example.com/b');

    // Assert
    expect(seen).toEqual([]);
  });

  it('works without an observer, as before', async () => {
    answer.date = SERVER;
    expect(new TextDecoder().decode(await nativeFetchBytes()!('https://cdn.example.com/a'))).toBe('ok');
  });
});

describe('appUpdater on Android', () => {
  it('reports latest.json\'s date and gives its text', async () => {
    // Arrange
    const seen: number[] = [];
    answer.date = SERVER;

    // Act
    const text = await appUpdater((ms) => seen.push(ms))!.fetchText('https://example.com/latest.json');

    // Assert
    expect(text).toBe('{"build":1}');
    expect(seen).toEqual([SERVER]);
  });
});
