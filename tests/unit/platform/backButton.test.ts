// Vitest: the Android back button (src/platform/backButton.ts; 통합 할 일 10, spec
// 2026-12-28-phone-continuity-design §6). Escape stands for it in a browser, once a press (a held key
// repeats nothing); inside the shell @capacitor/app's `backButton` reaches the game and Escape is left
// to Android (which turns it into the back button), and stopping takes the listener away, also when it
// stops before the listener is in place. The game can quit or go to the back only in the shell (each by
// its own call) or where a check put window.__funchExit. Capacitor is replaced by stand-ins, and window
// by a bare EventTarget.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The stand-in shell: whether the game runs in it, its back listener, and what it was asked. */
const shell = {
  native: false,
  listener: null as (() => void) | null,
  removed: 0,
  exits: 0,
  minimized: 0,
  /** Holds addListener's answer until release() (a listener not yet in place). */
  hold: false,
  release: (): void => {},
};

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => shell.native } }));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (name: string, fn: () => void) => {
      expect(name).toBe('backButton');
      const handle = { remove: async () => { shell.removed += 1; shell.listener = null; } };
      shell.listener = fn;
      if (!shell.hold) return Promise.resolve(handle);
      return new Promise((done) => { shell.release = () => done(handle); });
    },
    exitApp: async () => { shell.exits += 1; },
    minimizeApp: async () => { shell.minimized += 1; },
  },
}));

const { canExit, exitApp, toBackground, watchBack } = await import('../../../src/platform/backButton');

/** A key going down on the window, as a browser sends it. */
function key(k: string, repeat = false): void {
  window.dispatchEvent(Object.assign(new Event('keydown'), { key: k, repeat }));
}

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  Object.assign(shell, { native: false, listener: null, removed: 0, exits: 0, minimized: 0, hold: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('watchBack', () => {
  it('calls back once for Escape, not for a repeat or another key, and not after it stopped', () => {
    // Arrange
    const onBack = vi.fn();
    const stop = watchBack(onBack);

    // Act
    key('Escape');
    key('Escape', true);
    key('Enter');
    stop();
    key('Escape');

    // Assert
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(shell.listener).toBeNull(); // a browser adds no shell listener
  });

  it('calls back for the shell\'s back button, and stopping takes its listener away', async () => {
    // Arrange
    shell.native = true;
    const onBack = vi.fn();
    const stop = watchBack(onBack);
    await Promise.resolve();

    // Act
    shell.listener!();
    stop();
    await Promise.resolve();

    // Assert
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(shell.removed).toBe(1);
  });

  it('leaves Escape alone inside the shell, where Android brings it as the back button', async () => {
    // Arrange
    shell.native = true;
    const onBack = vi.fn();
    const stop = watchBack(onBack);
    await Promise.resolve();

    // Act
    key('Escape');
    stop();

    // Assert
    expect(onBack).not.toHaveBeenCalled();
  });

  it('takes the shell\'s listener away when it stopped before the listener was in place', async () => {
    // Arrange
    shell.native = true;
    shell.hold = true;
    const stop = watchBack(vi.fn());

    // Act
    stop();
    shell.release();
    await new Promise((done) => setTimeout(done, 0));

    // Assert
    expect(shell.removed).toBe(1);
  });
});

describe('canExit, exitApp and toBackground', () => {
  it('cannot quit in a browser', () => {
    expect(canExit()).toBe(false);
  });

  it('quits with App.exitApp, and goes to the back with App.minimizeApp, inside the shell', async () => {
    // Arrange
    shell.native = true;

    // Act + Assert
    expect(canExit()).toBe(true);
    exitApp();
    await Promise.resolve();
    expect([shell.exits, shell.minimized]).toEqual([1, 0]);
    toBackground();
    await Promise.resolve();
    expect([shell.exits, shell.minimized]).toEqual([1, 1]);
  });

  it('tells a check\'s window.__funchExit which it was where one is set, not the shell', () => {
    // Arrange
    const seam = vi.fn();
    (window as unknown as { __funchExit: (how: string) => void }).__funchExit = seam;

    // Act
    const can = canExit();
    exitApp();
    toBackground();

    // Assert
    expect(can).toBe(true);
    expect(seam.mock.calls).toEqual([['quit'], ['background']]);
    expect(shell.exits).toBe(0);
    expect(shell.minimized).toBe(0);
  });
});
