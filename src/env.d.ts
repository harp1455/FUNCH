// Globals the build defines (vite.config.ts `define`) and the page carries.
import type * as Phaser from 'phaser';

declare global {
  /** The commit this bundle was built from (7 characters), or 'local' outside git. */
  const __FUNCH_BUILD__: string;
  /** The APK workflow's run number this bundle was built in (the APK's versionCode); 0 outside CI. */
  const __FUNCH_BUILD_NUMBER__: number;
  /** The distribution server's root the APK was built with (secret R2_PUBLIC_URL), scrambled (src/core/obscure.ts revealText); '' outside that build. */
  const __FUNCH_CONTENT_ROOT__: string;
  interface Window {
    /**
     * The Phaser game, for the frame-time instrument (tools/perf/instrument.js) when it is pasted
     * into a device's console after the game has started (perf review F-02).
     */
    __phaserGame?: Phaser.Game;
    /**
     * Test seam (tests/integration/contentApply.spec.ts): a stand-in content server the boot update
     * check uses instead of the build's, with its own fetch. Never set by the game.
     */
    __funchContent?: { baseUrl: string; fetchBytes?: (url: string) => Promise<Uint8Array> };
    /**
     * Test seam: the time the season events' clock reads (ms since the epoch), asked on every
     * ctx.clock.now() (src/platform/serverClock.ts), so a check pins a moment before the game starts
     * (page.addInitScript) or moves it while the game runs (page.evaluate). Unset, or returning
     * anything but a finite number, the clock runs as it does for players. Never set by the game.
     * @example window.__funchNow = () => Date.parse('2027-01-03T12:00:00+09:00');
     */
    __funchNow?: () => number;
  }
}

export {};
