// The Android app going to the back and coming to the front (@capacitor/app pause and resume),
// which inside the shell is the one sure sign: the page's own visibilitychange may not come, and
// the document's `pause`/`resume` events never do there (spec 2026-12-30-sound-design rule 6).
// Inside the shell only: on the web @capacitor/app only repeats visibilitychange (pause while
// document.hidden, else resume), which the player already watches.
import { App } from '@capacitor/app';

/**
 * Calls `away(true)` when the app goes to the back and `away(false)` when it comes back.
 * @example new SoundPlayer({ ...deps, watchApp: Capacitor.isNativePlatform() ? watchAppPause : undefined }); // BootScene
 */
export function watchAppPause(away: (yes: boolean) => void): void {
  const warn = (e: unknown): void => console.warn('sound: the app pause could not be watched', e);
  App.addListener('pause', () => away(true)).catch(warn);
  App.addListener('resume', () => away(false)).catch(warn);
}
