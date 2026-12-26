// Vitest: the Android updater (src/platform/appUpdate.ts) hands the popup's stop to the plugin
// (spec 2026-12-26-first-run-and-content-download §3.7): cancel() calls the plugin's cancel, and a
// download the plugin then rejects takes its progress listener away as a finished one does.
// Capacitor is replaced by a stand-in plugin, so nothing leaves the machine.
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What the stand-in plugin was asked to do. */
const calls = { cancel: 0, listening: 0 };
/** Rejects the stand-in's download in flight (what the plugin does when cancel cuts it). */
let stop: ((e: Error) => void) | null = null;
/** The progress listener of the download in flight. */
let progress: ((e: { done: number; total: number }) => void) | null = null;

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android' },
  registerPlugin: () => ({
    addListener: async (_event: string, fn: (e: { done: number; total: number }) => void) => {
      calls.listening++;
      progress = fn;
      return { remove: async () => { calls.listening--; progress = null; } };
    },
    download: () => new Promise<void>((_resolve, reject) => { stop = reject; }),
    cancel: async () => {
      calls.cancel++;
      stop?.(new Error('the download was stopped'));
    },
  }),
}));

const { appUpdater } = await import('../../../src/platform/appUpdate');

const APK = { url: 'https://example.com/funch-99.apk', sha256: 'ab'.repeat(32), size: 4_200_000 };

beforeEach(() => {
  calls.cancel = 0;
  calls.listening = 0;
  stop = null;
  progress = null;
});

describe('appUpdater on Android: cancel', () => {
  it('asks the plugin to stop the download', async () => {
    // Arrange
    const updater = appUpdater()!;

    // Act
    await updater.cancel?.();

    // Assert
    expect(calls.cancel).toBe(1);
  });

  it('a download the plugin stops rejects, and its progress listener is removed', async () => {
    // Arrange
    const updater = appUpdater()!;
    const seen: [number, number][] = [];
    const running = updater.download(APK.url, APK.sha256, (done, total) => seen.push([done, total]));
    const outcome = running.then(() => 'done', (e: Error) => e.message);
    await vi.waitFor(() => expect(progress).not.toBeNull());
    progress!({ done: APK.size / 2, total: APK.size });

    // Act
    await updater.cancel?.();

    // Assert
    expect(await outcome).toBe('the download was stopped');
    expect(seen).toEqual([[APK.size / 2, APK.size]]);
    expect(calls).toEqual({ cancel: 1, listening: 0 });
  });
});
