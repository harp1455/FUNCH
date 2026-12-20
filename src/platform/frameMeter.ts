// The frame meter: a line of text in the top-left corner showing how the game is running on this
// device (steps per second, the screen's refresh rate, the longest gap and how many hitches in the
// last two seconds). It is off by default; five taps on the title's version label turn it on or
// off, and the choice is kept on the device. It is plain HTML over the canvas, so it costs the
// game no texture uploads.

/** Where the on/off choice is kept (localStorage). */
const METER_KEY = 'funch.meter';
/** The window the meter reports on, and how often it updates (ms). */
const WINDOW_MS = 2000;
const UPDATE_MS = 500;

/** The meter's numbers. */
export type MeterStats = { fps: number; hz: number; longest: number; hitches: number };

/**
 * Summarises the steps and refreshes (timestamps in ms, ascending) that fall in the `windowMs`
 * before `now`: steps and refreshes per second, the longest gap between steps, and the hitches —
 * gaps more than 1.5 times the usual (median) gap.
 * @example meterStats(stepTimes, refreshTimes, performance.now(), 2000)
 */
export function meterStats(steps: number[], refresh: number[], now: number, windowMs: number): MeterStats {
  const from = now - windowMs;
  const inWin = (t: number): boolean => t > from && t <= now;
  const perSec = (n: number): number => Math.round(n / (windowMs / 1000));
  const gaps: number[] = [];
  for (let i = 1; i < steps.length; i++) if (inWin(steps[i])) gaps.push(steps[i] - steps[i - 1]);
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  return {
    fps: perSec(steps.filter(inWin).length),
    hz: perSec(refresh.filter(inWin).length),
    longest: sorted.length ? sorted[sorted.length - 1] : 0,
    hitches: gaps.filter(g => g > 1.5 * median).length,
  };
}

/** The meter's line. @example meterText({ fps: 60, hz: 120, longest: 17, hitches: 0 }) // 'FPS 60 · 화면 120Hz · 최장 17ms · 끊김 0' */
export function meterText(s: MeterStats): string {
  return `FPS ${s.fps} · 화면 ${s.hz}Hz · 최장 ${Math.round(s.longest)}ms · 끊김 ${s.hitches}`;
}

/** True when the meter is switched on on this device. */
export function meterOn(): boolean {
  try { return localStorage.getItem(METER_KEY) === '1'; } catch { return false; }
}

let stop: (() => void) | null = null;

/** Shows the meter and points the step feed (meterStep) at it. */
function showMeter(): void {
  const steps: number[] = [], refresh: number[] = [];
  const el = document.createElement('div');
  el.id = 'frame-meter';
  Object.assign(el.style, {
    position: 'fixed', left: 'calc(8px + env(safe-area-inset-left))', top: 'calc(8px + env(safe-area-inset-top))', zIndex: '20', pointerEvents: 'none', padding: '2px 6px',
    font: '12px/1.4 monospace', color: '#E8E0D4', background: 'rgba(0,0,0,0.6)', whiteSpace: 'nowrap',
  });
  document.body.appendChild(el);
  let alive = true;
  const tick = (t: number): void => { if (!alive) return; refresh.push(t); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const timer = setInterval(() => {
    const now = performance.now(), keep = now - WINDOW_MS - 100;
    while (steps.length && steps[0] < keep) steps.shift();
    while (refresh.length && refresh[0] < keep) refresh.shift();
    el.textContent = meterText(meterStats(steps, refresh, now, WINDOW_MS));
  }, UPDATE_MS);
  stop = () => { alive = false; clearInterval(timer); el.remove(); stop = null; };
  feed = () => { steps.push(performance.now()); };
}

/** The current step feed (a no-op while the meter is off). */
let feed: () => void = () => {};

/** Call on every game step: feeds the meter when it is shown. */
export function meterStep(): void { feed(); }

/** Shows the meter when it is switched on on this device. Call once at boot. */
export function startMeter(): void {
  if (meterOn() && !stop) showMeter();
}

/** Turns the meter on or off on this device (and shows or hides it now). Returns whether it is on. */
export function toggleMeter(): boolean {
  const on = !meterOn();
  try { localStorage.setItem(METER_KEY, on ? '1' : '0'); } catch { /* not kept: shown for this session only */ }
  if (on && !stop) showMeter();
  if (!on && stop) { stop(); feed = () => {}; }
  return on;
}
