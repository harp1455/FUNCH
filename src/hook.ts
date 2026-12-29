// What a check can read and drive: the one-shot's game-state hook, so a
// one-shot's scripted runs carry over when it grows into this layout. A canvas
// shows nothing to page snapshots, so Playwright drives the game through here.
//
//   window.game         scene, state, press(code), hold(code, on), step(n, draw); with the
//                       core loop marked (loop()), events too
//   window.GAME_CLOCK   a clock a check may inject before the game starts
//   window.GAME_AUDIO   an AudioContext a check may inject
//   window.__funchNow   the season events' time a check may pin or move (src/env.d.ts, ctx.clock)
//   window.__funchAdult true: the 19+ question counts as answered (src/core/adultCheck.ts; tests/integration/game.ts open sets it)
//   window.__funchGuide false: no battle guides (BattleScene; tests/integration/game.ts open sets it unless a check wants them)
//   ?manual=1           the loop does not run; only step() moves the game
//   ?scene=<name>       start in that scene
//   ?battle=<n>         with ?scene=Battle, the run's n-th battle (src/scenes/runSession.ts sessionFor)
//   ?seed=<n>           the seed, instead of data/config.json's (src/core/seed.ts chooseSeed)
//   ?updateEvery=<ms>   check for a content release and an APK that often (config contentCheckMs, appCheckMs)
//   ?updateGap=<ms>     coming back to the game checks again once this long has passed (config resumeCheckGapMs)
//   ?contentAsk=<bytes> a content release found while the game runs is asked about before it is fetched
//                       from this size on, 0 for every one (config contentAskBytes)
//   ?artWait=<ms>       a story waits that long for its own pictures, and that long once more for what has not
//                       come (config storyArtTimeoutMs, storyArtRetryMs); so do the album's whole CGs and the
//                       rooms' backdrop CG; window.__funchArtDelay (src/env.d.ts) holds their reading back as a
//                       slow device does
//
// Players never see any of it. window.game is set once the game can be driven; a library that
// starts after the page loads (Phaser, PixiJS) sets it then, and until then window.game is the
// canvas (an element's id is a window property), so a check waits for window.game.step.

/** The hook the checks call, as window.game. */
export interface GameHook {
  readonly scene: string;
  readonly state: unknown;
  /** The key (a KeyboardEvent.code) goes down for one step. */
  press(code: string): void;
  /** The key is held down, or let go. */
  hold(code: string, on: boolean): void;
  /** Runs n steps of the game, then draws unless draw is false. */
  step(n?: number, draw?: boolean): void;
  /** The core loop's log: the loop() steps (act, result, reward). A check empties it after each step. */
  readonly events?: unknown[];
}

/** A clock in seconds. */
export interface Clock {
  now(): number;
}

declare global {
  interface Window {
    game?: GameHook;
    GAME_CLOCK?: Clock;
    GAME_AUDIO?: AudioContext;
  }
}

/** The address options. */
export const params = new URLSearchParams(location.search);

/** True when ?manual=1 is in the address: the loop does not run. */
export const manual = params.get('manual') === '1';

/** The clock a check injected, else the page's own. */
export const clock: Clock = window.GAME_CLOCK ?? { now: () => performance.now() / 1000 };

/** An AudioContext a check injected, else a new one. */
export function audioContext(): AudioContext {
  return window.GAME_AUDIO ?? new AudioContext();
}

/** Puts the hook on window.game. */
export function install(hook: GameHook): void {
  window.game = hook;
}
