// The Android side of the editor's app update (latest.ts is the pure part), as in the game
// (src/platform/appUpdate.ts at the repository root): the AppUpdate plugin in
// android/app/src/main/java/com/funch/scripts/AppUpdatePlugin.java reads the installed
// versionCode, fetches latest.json without the WebView's CORS rules, downloads the APK into the
// app's cache checking its SHA-256, and opens Android's installer. Android always asks the user to
// confirm an install (and, the first time, to allow this app as an install source); nothing is
// installed silently. On the web there is no updater: the page is the newest build already.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** What the update sheet drives. */
export type Updater = {
  /** The installed APK's versionCode. */
  installedBuild(): Promise<number>;
  /** Whether Android lets this app open its installer (the "install unknown apps" setting). */
  canInstall(): Promise<boolean>;
  fetchText(url: string): Promise<string>;
  /** Downloads the APK, reporting progress; rejects when it fails or its SHA-256 differs. */
  download(url: string, sha256: string, onProgress: (done: number, total: number) => void): Promise<void>;
  /** Opens Android's installer on the downloaded APK. */
  install(): Promise<void>;
  /** Opens the "install unknown apps" setting for this app. */
  openInstallSettings(): Promise<void>;
};

type AppUpdatePlugin = {
  info(): Promise<{ build: number; canInstall: boolean }>;
  canInstall(): Promise<{ value: boolean }>;
  fetchText(o: { url: string }): Promise<{ text: string }>;
  download(o: { url: string; sha256: string }): Promise<void>;
  install(): Promise<void>;
  openInstallSettings(): Promise<void>;
  addListener(event: 'progress', fn: (e: { done: number; total: number }) => void): Promise<PluginListenerHandle>;
};

declare global {
  interface Window {
    /** A stand-in updater for the Playwright checks (tests/e2e/update.spec.ts); never set by the app. */
    __editorUpdater?: Updater;
  }
}

let registered: AppUpdatePlugin | null = null;

/** The Android plugin, registered once. */
function plugin(): AppUpdatePlugin {
  registered ??= registerPlugin<AppUpdatePlugin>('AppUpdate');
  return registered;
}

function nativeUpdater(): Updater {
  const plugin_ = plugin();
  return {
    installedBuild: async () => (await plugin_.info()).build,
    canInstall: async () => (await plugin_.canInstall()).value,
    fetchText: async (url) => (await plugin_.fetchText({ url })).text,
    download: async (url, sha256, onProgress) => {
      const sub = await plugin_.addListener('progress', e => onProgress(e.done, e.total));
      try {
        await plugin_.download({ url, sha256 });
      } finally {
        await sub.remove();
      }
    },
    install: () => plugin_.install(),
    openInstallSettings: () => plugin_.openInstallSettings(),
  };
}

/** The updater for this platform: the plugin in the Android app, a test's stand-in, else null (web). */
export function appUpdater(): Updater | null {
  if (typeof window !== 'undefined' && window.__editorUpdater) return window.__editorUpdater;
  return Capacitor.getPlatform() === 'android' ? nativeUpdater() : null;
}
