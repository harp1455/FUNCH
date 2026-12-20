// The frame meter: two lines of text in the top-left corner showing how the game is running on
// this device. The first line is the pace of the game's own steps — steps per second, the screen's
// refresh rate, the gaps between steps (p95, p99, longest) and the share of gaps over SLOW_GAP_MS —
// measured between consecutive steps, so a game that steps evenly but slowly (every other or every
// fourth refresh) shows it (perf review F-01). The second line says what is being measured: build,
// GPU, canvas size, MSAA, frame cap and the screen (party and speed in a battle). It is off by
// default; the diagnostics panel (five taps on the title's version label) turns it on or off, and
// the choice is kept on the device. It is plain HTML over the canvas, so it costs the game no
// texture uploads.

/** Where the on/off choice is kept (localStorage). */
const METER_KEY = 'funch.meter';
/** The window the meter reports on, and how often it updates (ms). */
const WINDOW_MS = 5000;
const UPDATE_MS = 500;
/** A gap between steps longer than this (ms) is slow: one and a half 60 Hz frames. */
export const SLOW_GAP_MS = 25;

/** The meter's numbers. */
export type MeterStats = {
  /** Game steps per second. */
  fps: number;
  /** Refreshes (requestAnimationFrame callbacks) per second: what the WebView asks for, not the panel. */
  hz: number;
  /** Gaps between consecutive steps (ms): 95th and 99th percentile and the longest. */
  p95: number;
  p99: number;
  longest: number;
  /** Percent of the gaps longer than SLOW_GAP_MS, one decimal. */
  slow: number;
};

/**
 * Summarises the steps and refreshes (timestamps in ms, ascending) that fall in the `windowMs`
 * before `now`: steps and refreshes per second, and the gaps between consecutive steps.
 * @example meterStats(stepTimes, refreshTimes, performance.now(), 5000)
 */
export function meterStats(steps: number[], refresh: number[], now: number, windowMs: number): MeterStats {
  const from = now - windowMs;
  const inWin = (t: number): boolean => t > from && t <= now;
  const perSec = (n: number): number => Math.round(n / (windowMs / 1000));
  const gaps: number[] = [];
  for (let i = 1; i < steps.length; i++) if (inWin(steps[i])) gaps.push(steps[i] - steps[i - 1]);
  const sorted = [...gaps].sort((a, b) => a - b);
  const q = (p: number): number => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);
  const over = gaps.filter(g => g > SLOW_GAP_MS).length;
  return {
    fps: perSec(steps.filter(inWin).length),
    hz: perSec(refresh.filter(inWin).length),
    p95: q(0.95),
    p99: q(0.99),
    longest: sorted.length ? sorted[sorted.length - 1] : 0,
    slow: gaps.length ? Math.round((1000 * over) / gaps.length) / 10 : 0,
  };
}

/**
 * The meter's first line.
 * @example meterText({ fps: 60, hz: 120, p95: 16.7, p99: 17.1, longest: 33.4, slow: 0.4 }) // 'FPS 60 · 화면 120Hz · 간격 p95 17 · p99 17 · 최장 33ms · 25ms 넘음 0.4%'
 */
export function meterText(s: MeterStats): string {
  const ms = (x: number): number => Math.round(x);
  return `FPS ${s.fps} · 화면 ${s.hz}Hz · 간격 p95 ${ms(s.p95)} · p99 ${ms(s.p99)} · 최장 ${ms(s.longest)}ms · ${SLOW_GAP_MS}ms 넘음 ${s.slow}%`;
}

/** True when the meter is switched on on this device. */
export function meterOn(): boolean {
  try { return localStorage.getItem(METER_KEY) === '1'; } catch { return false; }
}

let stop: (() => void) | null = null;
/** The second line's source (set by startMeter). */
let describe: () => string = () => '';

/** Shows the meter and points the step feed (meterStep) at it. */
function showMeter(): void {
  const steps: number[] = [], refresh: number[] = [];
  const el = document.createElement('div');
  el.id = 'frame-meter';
  Object.assign(el.style, {
    position: 'fixed', left: 'calc(8px + env(safe-area-inset-left))', top: 'calc(8px + env(safe-area-inset-top))', zIndex: '20', pointerEvents: 'none', padding: '2px 6px',
    font: '12px/1.4 monospace', color: '#E8E0D4', background: 'rgba(0,0,0,0.6)', whiteSpace: 'pre',
  });
  document.body.appendChild(el);
  let alive = true;
  const tick = (t: number): void => { if (!alive) return; refresh.push(t); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const timer = setInterval(() => {
    const now = performance.now(), keep = now - WINDOW_MS - 100;
    while (steps.length && steps[0] < keep) steps.shift();
    while (refresh.length && refresh[0] < keep) refresh.shift();
    let info = '';
    try { info = describe(); } catch { /* the second line is best effort */ }
    el.textContent = meterText(meterStats(steps, refresh, now, WINDOW_MS)) + (info ? `\n${info}` : '');
  }, UPDATE_MS);
  stop = () => { alive = false; clearInterval(timer); el.remove(); stop = null; };
  feed = () => { steps.push(performance.now()); };
}

/** The current step feed (a no-op while the meter is off). */
let feed: () => void = () => {};

/** Call on every game step: feeds the meter when it is shown. */
export function meterStep(): void { feed(); }

/**
 * Shows the meter when it is switched on on this device. Call once at boot, with what the second
 * line says (build, GPU, canvas, settings, screen).
 * @example startMeter(() => `빌드 ${build} · ${scene}`);
 */
export function startMeter(info: () => string = () => ''): void {
  describe = info;
  if (meterOn() && !stop) showMeter();
}

/** Turns the meter on or off on this device (and shows or hides it now). */
export function setMeter(on: boolean): void {
  try { localStorage.setItem(METER_KEY, on ? '1' : '0'); } catch { /* not kept: shown for this session only */ }
  if (on && !stop) showMeter();
  if (!on && stop) { stop(); feed = () => {}; }
}
