// Vitest: frame pacing on fast screens (config frameCap) and the frame meter's summary.
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { defaultTuning, tuningFrom } from '../../../src/core/tuning';
import { shouldStep } from '../../../src/platform/framePace';
import { meterStats, meterText } from '../../../src/platform/frameMeter';

/** Refresh timestamps (ms) of a screen at `hz`, `n` of them, each nudged by `jitter[i % jitter.length]`. */
function ticks(hz: number, n: number, jitter: number[] = [0]): number[] {
  return Array.from({ length: n }, (_, i) => i * (1000 / hz) + jitter[i % jitter.length]);
}

/** How many of `ts` step the game under `cap`, and the gaps (ms) between the steps. */
function run(ts: number[], cap: number): { steps: number; gaps: number[] } {
  let last: number | null = null;
  const gaps: number[] = [];
  let steps = 0;
  for (const t of ts) {
    if (!shouldStep(t, last, cap)) continue;
    if (last !== null) gaps.push(t - last);
    last = t;
    steps++;
  }
  return { steps, gaps };
}

describe('frame pacing', () => {
  it('steps a 120 Hz screen on every other refresh, evenly, with a little timestamp jitter', () => {
    const r = run(ticks(120, 240, [0, 0.5, -0.5, 0.3]), 60);
    expect(r.steps).toBe(120);
    for (const g of r.gaps) expect(g).toBeGreaterThan(14);
    for (const g of r.gaps) expect(g).toBeLessThan(19);
  });

  it('steps 60 Hz and 90 Hz screens on every refresh', () => {
    expect(run(ticks(60, 120, [0, 0.5, -0.5]), 60).steps).toBe(120);
    expect(run(ticks(90, 180, [0, 0.5, -0.5]), 60).steps).toBe(180);
  });

  it('steps a 144 Hz screen at half its rate', () => {
    expect(run(ticks(144, 288), 60).steps).toBe(144);
  });

  it('always steps the first refresh, and every refresh with no cap', () => {
    expect(shouldStep(5, null, 60)).toBe(true);
    expect(run(ticks(120, 240), 0).steps).toBe(240);
  });

  it('caps at 60 in the shipped config', () => {
    expect(defaultTuning.frameCap).toBe(config.frameCap.value);
    expect(defaultTuning.frameCap).toBe(60);
  });

  // On a Galaxy S26+ (Exynos, Xclipse GPU) battles stuttered with MSAA on and ran smoothly with it
  // off (the user's test with the diagnostics panel, 2026-12-20), so the game starts with it off.
  it('starts with MSAA off in the shipped config, and a config of 1 turns it on', () => {
    expect(config.msaa).toEqual({ value: 0, min: 0, max: 1, step: 1 });
    expect(defaultTuning.msaa).toBe(false);
    expect(tuningFrom({ meta: { startChapter: 'ch1' }, msaa: { value: 1 } }).msaa).toBe(true);
  });
});

describe('frame meter', () => {
  it('counts steps and refreshes per second over the window, and the gaps between steps', () => {
    const refresh = ticks(120, 241);
    const steps = refresh.filter((_, i) => i % 2 === 0);
    steps.splice(30, 2); // two missed steps: one 50 ms gap
    const s = meterStats(steps, refresh, 2000, 2000);
    expect(s.hz).toBe(120);
    expect(s.fps).toBe(59);
    expect(Math.round(s.longest)).toBe(50);
    expect(Math.round(s.p95)).toBe(17);
    expect(s.slow).toBe(0.9); // 1 of the window's 117 gaps is over 25 ms
  });

  // F-01: the old meter counted only gaps over 1.5x the median as hitches, so a game stepping
  // evenly on every fourth refresh (30 per second) showed no hitches at all.
  it.each([
    ['every other refresh (60 per second)', 2, 60, 17, 0],
    ['every fourth refresh (30 per second)', 4, 30, 33, 100],
  ])('shows a game stepping on %s by its step gaps, not by the refresh rate', (_, every, fps, p95, slow) => {
    const refresh = ticks(120, 241);
    const steps = refresh.filter((_, i) => i % every === 0);
    const s = meterStats(steps, refresh, 2000, 2000);
    expect(s.hz).toBe(120);
    expect(s.fps).toBe(fps);
    expect(Math.round(s.p95)).toBe(p95);
    expect(Math.round(s.p99)).toBe(p95);
    expect(s.slow).toBe(slow);
  });

  it('reads as one short line', () => {
    expect(meterText({ fps: 60, hz: 120, p95: 16.7, p99: 17.1, longest: 33.4, slow: 0.4 }))
      .toBe('FPS 60 · 화면 120Hz · 간격 p95 17 · p99 17 · 최장 33ms · 25ms 넘음 0.4%');
  });

  it('shows zeros before any frame', () => {
    expect(meterStats([], [], 1000, 2000)).toEqual({ fps: 0, hz: 0, p95: 0, p99: 0, longest: 0, slow: 0 });
  });
});
