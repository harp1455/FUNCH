// Full-screen play in the Capacitor shell. MainActivity hides the status and navigation bars
// (a swipe from an edge shows them for a moment over the game) and hides them again whenever the
// app comes back. A phone keyboard can bring the navigation bar back with it, so the page asks for
// the bars to be hidden again once the keyboard is gone. On the web it does nothing.
import { Capacitor, SystemBars } from '@capacitor/core';

/** Hides the system bars inside the Capacitor shell; a no-op in browsers. Errors are ignored. */
export async function hideSystemBars(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await SystemBars.hide();
  } catch {
    // MainActivity hides them again when the window regains focus.
  }
}
