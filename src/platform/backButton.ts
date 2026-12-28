// The Android back button (critique 11, 통합 할 일 10; spec 2026-12-28-phone-continuity-design §6).
// Inside the Capacitor shell @capacitor/app's `backButton` reaches the game, and the app no longer
// closes by itself on it; in a browser (the PC and web build) Escape stands for it. Inside the shell
// the page leaves Escape alone: Android turns an Escape the page did not take into the back button
// (a keyboard on a tablet or a Chromebook), so watching it there too would go back twice. Quitting, or
// sending the app to the back as Android 12 and later do by themselves at the first screen, is only
// possible in the shell (App.exitApp, App.minimizeApp), or where a check put window.__funchExit.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/**
 * Calls `onBack` on the Android back button inside the shell, and on Escape in a browser (a held key
 * repeats nothing). Returns the way to stop.
 * @example const stop = watchBack(() => routeBack(game));
 */
export function watchBack(onBack: () => void): () => void {
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.repeat) onBack();
  };
  let handle: { remove: () => Promise<void> } | null = null;
  let stopped = false;
  if (!Capacitor.isNativePlatform()) window.addEventListener('keydown', key);
  else {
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

/** True when the game can quit or go to the back itself: inside the Capacitor shell, or with a check's window.__funchExit. */
export function canExit(): boolean {
  return typeof window.__funchExit === 'function' || Capacitor.isNativePlatform();
}

/** Quits the game (canExit first; the quit card's 끝내기): a check's window.__funchExit('quit'), else Capacitor's App.exitApp. */
export function exitApp(): void {
  if (typeof window.__funchExit === 'function') {
    window.__funchExit('quit');
    return;
  }
  void App.exitApp().catch((e: unknown) => console.warn('back: the app could not quit', e));
}

/**
 * Sends the app to the back without ending it (canExit first), as Android 12 and later do on the back
 * button at an app's first screen: Boot's cards (a download goes on). A check's
 * window.__funchExit('background'), else Capacitor's App.minimizeApp.
 */
export function toBackground(): void {
  if (typeof window.__funchExit === 'function') {
    window.__funchExit('background');
    return;
  }
  void App.minimizeApp().catch((e: unknown) => console.warn('back: the app could not go to the back', e));
}
