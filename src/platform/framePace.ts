// Frame pacing for fast screens (config frameCap). A 120 Hz phone asks for a frame every 8.3 ms,
// half the time a 60 Hz screen gives the game to update and draw; when a frame takes longer, the
// screen shows frames unevenly. Pacing lets a refresh step the game only when enough time has
// passed since the last step, so a 120 Hz (or 144 Hz) screen steps on every other refresh, at an
// even pace, while 60 Hz and 90 Hz screens step on every refresh. A skipped refresh draws nothing,
// and the screen keeps showing the last frame.
import type * as Phaser from 'phaser';

/**
 * How soon after the last step a refresh may step again, as a share of one capped frame (60 cap:
 * 9.7 ms, halfway between a 120 Hz refresh, 8.3 ms, and a 90 Hz one, 11.1 ms). The browser stamps
 * each refresh with its vsync time, so the gaps come in whole refreshes and sit well clear of it.
 */
export const PACE_SHARE = 0.58;

/**
 * True when a refresh at `now` (ms) should step the game, given the last step at `last` (ms, null
 * before the first) and the cap in frames per second (0 = step every refresh).
 * @example shouldStep(16.7, 0, 60) // true; shouldStep(8.3, 0, 60) // false
 */
export function shouldStep(now: number, last: number | null, cap: number): boolean {
  if (cap <= 0 || last === null) return true;
  return now - last >= (1000 / cap) * PACE_SHARE;
}

/**
 * Paces Phaser's loop: wraps the frame callback its requestAnimationFrame wrapper calls, now and
 * every time the loop starts again (it restarts after the page was hidden). Does nothing for cap 0.
 * @example paceLoop(game.loop, tuning.frameCap);
 */
export function paceLoop(loop: Phaser.Core.TimeStep, cap: number): void {
  if (cap <= 0) return;
  let last: number | null = null;
  const paced = (step: FrameRequestCallback): FrameRequestCallback => (time: number) => {
    if (!shouldStep(time, last, cap)) return;
    last = time;
    step(time);
  };
  const raf = loop.raf;
  raf.callback = paced(raf.callback);
  const start = raf.start.bind(raf);
  raf.start = (callback: FrameRequestCallback, forceSetTimeOut: boolean, delay: number): void => {
    last = null;
    start(paced(callback), forceSetTimeOut, delay);
  };
}
