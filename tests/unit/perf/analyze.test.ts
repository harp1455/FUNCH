// Vitest: the frame-time analysis reports the game's own step pace (perf review F-01), and refuses
// a recording in which the instrument never hooked the game (F-02).
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { stats, stepPace, summarize } = require('../../../tools/perf/analyze.cjs') as {
  stats: (v: number[]) => { p95: number | null };
  stepPace: (steps: number[][], windows?: number[][]) => { perSec: number | null; p95: number | null; p99: number | null; max: number | null; slowPct: number | null };
  summarize: (d: unknown) => unknown;
};

/** Two seconds of 120 Hz callbacks; Phaser steps on every `every`-th one and each step's JS takes 3 ms. */
function recording(every: number): { frames: number[]; steps: number[][] } {
  const frames = Array.from({ length: 241 }, (_, i) => (i * 1000) / 120);
  const steps = frames.filter((_, i) => i % every === 0).map((t, k) => [t, t + 3, k, 10]);
  return { frames, steps };
}

describe('stepPace (F-01)', () => {
  it.each([
    ['every other callback: 60 steps per second', 2, 60, 16.7, 0],
    ['every fourth callback: 30 steps per second', 4, 30, 33.3, 100],
  ])('tells %s apart, which the callback gaps and the JS time do not', (_, every, perSec, p95, slowPct) => {
    const d = recording(every);
    const pace = stepPace(d.steps);
    expect(pace.perSec).toBe(perSec + 0.5); // n steps over the span of n - 1 gaps
    expect(pace.p95).toBe(p95);
    expect(pace.p99).toBe(p95);
    expect(pace.slowPct).toBe(slowPct);
    const callbacks = d.frames.slice(1).map((t, i) => t - d.frames[i]);
    expect(stats(callbacks).p95).toBe(8.3); // the same in both: the callbacks never slowed down
    expect(stats(d.steps.map(s => s[1] - s[0])).p95).toBe(3); // nor did the JS
  });

  it('counts only the steps inside the windows', () => {
    const d = recording(2);
    const pace = stepPace(d.steps, [[0, 500]]);
    expect(pace.perSec).toBe(62); // 31 steps in 500 ms
    expect(pace.max).toBe(16.7);
  });
});

describe('summarize (F-02)', () => {
  it('refuses a recording with no Phaser steps instead of summarising the callbacks alone', () => {
    expect(() => summarize({ frames: [0, 8.3, 16.7], steps: [], marks: [], cmdSamples: [] })).toThrow(/never hooked the game/);
  });
});
