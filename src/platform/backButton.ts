// The Android back button (critique 11, 통합 할 일 10; spec 2026-12-28-phone-continuity-design §6).
// Inside the Capacitor shell @capacitor/app's `backButton` reaches the game, and the app no longer
// closes by itself on it; in a browser (the PC and web build) Escape stands for it. Quitting is only
// possible in the shell (App.exitApp), or where a check put window.__funchExit.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/**
 * Calls `onBack` on the Android back button (native) and on Escape (a held key repeats nothing).
 * Returns the way to stop.
 * @example const stop = watchBack(() => routeBack(game));
 */
export function watchBack(onBack: () => void): () => void {
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.repeat) onBack();
  };
  window.addEventListener('keydown', key);
  let handle: { remove: () => Promise<void> } | null = null;
  let stopped = false;
  if (Capacitor.isNativePlatform()) {
    void App.addListener('backButton', () => onBack()).then((h) => {
      if (stopped) void h.remove();
      else handle = h;
    }).catch((e: unknown) => console.warn('back: the back button could not be watched', e));
  }
  return () => {
    stopped = true;
    window.removeEventListener('keydown', key);
    void handle?.remove();
  };
}

/** True when the game can quit itself: inside the Capacitor shell, or with a check's window.__funchExit. */
export function canExit(): boolean {
  return typeof window.__funchExit === 'function' || Capacitor.isNativePlatform();
}

/** Quits the game (canExit first): a check's window.__funchExit, else Capacitor's App.exitApp. */
export function exitApp(): void {
  if (typeof window.__funchExit === 'function') {
    window.__funchExit();
    return;
  }
  void App.exitApp().catch((e: unknown) => console.warn('back: the app could not quit', e));
}
