// Device experiments for the battle-performance check (perf review, "다음 APK의 확인 기준"): the
// diagnostics panel (five taps on the title's version label) can turn the WebGL canvas's MSAA off
// and change the frame cap on this device, so a phone can compare settings without a new build.
// Both take effect on the next start (MSAA is fixed when the WebGL context is made). The choice
// is kept in localStorage; with nothing kept the game uses its defaults (MSAA on, config frameCap).

/** Where the experiment settings are kept (localStorage). */
export const DIAG_KEY = 'funch.diag';

/** The game registry key of this launch's DiagRun (main.ts sets it; the title's panel reads it). */
export const DIAG_REGISTRY_KEY = 'diag';

/** The settings this launch started with, and the game's own. */
export type DiagRun = { running: DiagSettings; defaults: DiagSettings };

/** The frame caps the panel offers: 60 (as shipped), 30, and 0 = no cap (step on every refresh). */
export const CAP_CHOICES: readonly number[] = [60, 30, 0];

/** What the game starts with. */
export type DiagSettings = {
  /** WebGL context antialias (Phaser render.antialiasGL). */
  msaa: boolean;
  /** Frame cap for framePace.paceLoop; 0 = none. */
  cap: number;
};

/**
 * The settings in `text` (what DIAG_KEY holds) over `defaults`: a value that is missing, of the
 * wrong type, or a cap the panel does not offer keeps its default. Never throws.
 * @example parseDiag(localStorage.getItem(DIAG_KEY), { msaa: true, cap: 60 })
 */
export function parseDiag(text: string | null, defaults: DiagSettings): DiagSettings {
  let raw: unknown = null;
  try { raw = text === null ? null : JSON.parse(text); } catch { /* defaults */ }
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    msaa: typeof o.msaa === 'boolean' ? o.msaa : defaults.msaa,
    cap: typeof o.cap === 'number' && CAP_CHOICES.includes(o.cap) ? o.cap : defaults.cap,
  };
}

/** True when `s` is the defaults (the panel shows the settings as untouched). */
export function isDefaultDiag(s: DiagSettings, defaults: DiagSettings): boolean {
  return s.msaa === defaults.msaa && s.cap === defaults.cap;
}

/** The settings kept on this device, over `defaults`. */
export function readDiag(defaults: DiagSettings): DiagSettings {
  try { return parseDiag(localStorage.getItem(DIAG_KEY), defaults); } catch { return defaults; }
}

/** Keeps `s` on this device for the next start; the defaults clear the key. */
export function writeDiag(s: DiagSettings, defaults: DiagSettings): void {
  try {
    if (isDefaultDiag(s, defaults)) localStorage.removeItem(DIAG_KEY);
    else localStorage.setItem(DIAG_KEY, JSON.stringify(s));
  } catch { /* not kept: the next start uses the defaults */ }
}
