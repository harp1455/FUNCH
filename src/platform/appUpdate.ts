// The Android side of the app update (src/core/appUpdate.ts is the pure part): the AppUpdate
// plugin in android/app/src/main/java/com/funch/game/AppUpdatePlugin.java reads the installed
// versionCode, fetches latest.json (and content-server files) without the WebView's CORS rules, downloads the APK into the
// app's cache checking its SHA-256 (and stops that download when the player says 나중에 while it
// runs), and opens Android's installer. Android always asks the player
// to confirm an install (and, the first time, to allow FUNCH as an install source); nothing is
// installed silently. On the web there is no updater: the page is the newest build already.
// Each fetch also hands over the server's HTTP Date, which the game's clock for season events
// learns the server's time from (src/platform/serverClock.ts); an older APK's plugin sends none.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { base64ToBytes } from '../core/distribution';

/** What the title's update popup drives. */
export type Updater = {
  /** The installed APK's versionCode. */
  installedBuild(): Promise<number>;
  /** Whether Android lets FUNCH open its installer (the "install unknown apps" setting). */
  canInstall(): Promise<boolean>;
  fetchText(url: string): Promise<string>;
  /** Downloads the APK, reporting progress; rejects when it fails, is stopped or its SHA-256 differs. */
  download(url: string, sha256: string, onProgress: (done: number, total: number) => void): Promise<void>;
  /**
   * Stops the download in flight (나중에 while it runs): its `download` then rejects and what came
   * so far is thrown away. Optional: a stand-in may have none, and the download then runs on.
   */
  cancel?(): Promise<void>;
  /** Opens Android's installer on the downloaded APK. */
  install(): Promise<void>;
  /** Opens the "install unknown apps" setting for FUNCH. */
  openInstallSettings(): Promise<void>;
};

/** Where a fetch reports the server's HTTP Date (ms since the epoch): GameCtx.clock's observe. */
export type ServerDateObserver = (serverMs: number) => void;

/**
 * The Android plugin's methods. `date` is the answer's HTTP Date header in ms since the epoch
 * (HttpURLConnection.getDate()), 0 when it had none; absent from an APK built before it was added.
 */
type AppUpdatePlugin = {
  info(): Promise<{ build: number; canInstall: boolean }>;
  canInstall(): Promise<{ value: boolean }>;
  fetchText(o: { url: string }): Promise<{ text: string; date?: number }>;
  fetchBytes(o: { url: string }): Promise<{ data: string; date?: number }>;
  download(o: { url: string; sha256: string }): Promise<void>;
  cancel(): Promise<void>;
  install(): Promise<void>;
  openInstallSettings(): Promise<void>;
  addListener(event: 'progress', fn: (e: { done: number; total: number }) => void): Promise<PluginListenerHandle>;
};

declare global {
  interface Window {
    /** A stand-in updater for the Playwright checks (tests/integration/update.spec.ts); never set by the game. */
    __funchUpdater?: Updater;
  }
}

let registered: AppUpdatePlugin | null = null;

/** The Android plugin, registered once. */
function plugin(): AppUpdatePlugin {
  registered ??= registerPlugin<AppUpdatePlugin>('AppUpdate');
  return registered;
}

/** Hands a fetch's `date` to `onDate` when it is a positive number (0 or none: the server sent no Date). */
function report(date: unknown, onDate: ServerDateObserver | undefined): void {
  if (onDate && typeof date === 'number' && date > 0) onDate(date);
}

function nativeUpdater(onDate: ServerDateObserver | undefined): Updater {
  const plugin_ = plugin();
  return {
    installedBuild: async () => (await plugin_.info()).build,
    canInstall: async () => (await plugin_.canInstall()).value,
    fetchText: async (url) => {
      const r = await plugin_.fetchText({ url });
      report(r.date, onDate);
      return r.text;
    },
    download: async (url, sha256, onProgress) => {
      const sub = await plugin_.addListener('progress', e => onProgress(e.done, e.total));
      try {
        await plugin_.download({ url, sha256 });
      } finally {
        await sub.remove();
      }
    },
    cancel: () => plugin_.cancel(),
    install: () => plugin_.install(),
    openInstallSettings: () => plugin_.openInstallSettings(),
  };
}

/**
 * The updater for this platform: the plugin in the Android app, a test's stand-in, else null (web).
 * The plugin's fetchText reports each answer's HTTP Date to `onDate` (a stand-in reports none).
 * @example const updater = appUpdater(ctx.clock.observe);
 */
export function appUpdater(onDate?: ServerDateObserver): Updater | null {
  if (typeof window !== 'undefined' && window.__funchUpdater) return window.__funchUpdater;
  return Capacitor.getPlatform() === 'android' ? nativeUpdater(onDate) : null;
}

/**
 * How the Android app fetches content-server files: through the plugin, outside the WebView, so
 * the server needs no CORS rules for the app's https://localhost page. Each answer's HTTP Date
 * goes to `onDate`. Null elsewhere (the web build uses the browser's fetch).
 * @example updateContent({ ..., fetchBytes: nativeFetchBytes(clock.observe) ?? fetchBytes })
 */
export function nativeFetchBytes(onDate?: ServerDateObserver): ((url: string) => Promise<Uint8Array>) | null {
  if (Capacitor.getPlatform() !== 'android') return null;
  return async url => {
    const r = await plugin().fetchBytes({ url });
    report(r.date, onDate);
    return base64ToBytes(r.data);
  };
}
