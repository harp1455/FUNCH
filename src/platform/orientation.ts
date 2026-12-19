// Native-only landscape lock. The manifest already pins sensorLandscape; this keeps the
// plugin-level lock in step. On the web it does nothing, and it never blocks boot.

import { Capacitor } from '@capacitor/core';
import { ScreenOrientation } from '@capacitor/screen-orientation';

/** Locks the screen to landscape inside the Capacitor shell; a no-op in browsers. Errors are ignored. */
export async function lockLandscape(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await ScreenOrientation.lock({ orientation: 'landscape' });
  } catch {
    // The manifest lock still applies; nothing to do.
  }
}
