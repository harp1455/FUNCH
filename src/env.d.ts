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
    /**
     * Test seam: true counts as the 19+ question already answered on this device (src/core/adultCheck.ts),
     * so a check that is not about that question starts past it. Set with page.addInitScript, which
     * runs again after every reload. Never set by the game.
     */
    __funchAdult?: boolean;
    /**
     * Test seam: false turns the battle guides off (spec 2026-12-26-battle-teaching §1, BattleScene),
     * so a check that is not about them plays as a device that has seen them all, and reads nothing
     * from the store. Set with page.addInitScript (tests/integration/game.ts open). Never set by the game.
     */
    __funchGuide?: boolean;
    /**
     * Test seam: a slow device. Awaited before a story reads its own pictures (StoryScene), before
     * the album reads a whole CG (AlbumScene) and before the lobby or care room reads the CG picked as
     * its backdrop (stageBackdrop.ts), with the keys about to be read. Never set by the game.
     * @example window.__funchArtDelay = () => new Promise(done => setTimeout(done, 1500));
     */
    __funchArtDelay?: (keys: readonly string[]) => Promise<void>;
    /**
     * Test seam: the app can quit or go to the back (src/platform/backButton.ts canExit), and doing so
     * calls this ('quit' for App.exitApp, 'background' for App.minimizeApp) instead of Capacitor, so a
     * browser check sees the lobby's and the title's 「게임을 끝낼까요?」 card, what 끝내기 does, and the
     * back button on Boot's cards. Set with page.addInitScript. Never set by the game.
     */
    __funchExit?: (how: 'quit' | 'background') => void;
  }
}

export {};
