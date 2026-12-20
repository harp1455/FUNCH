// Vitest: the build queue (src/scenes/buildQueue.ts) that builds the augment pick a frame's budget
// at a time while the 승리 band plays (P5 of the battle feel findings). Pure: a fake clock, no Phaser.
import { describe, expect, it } from 'vitest';
import { BuildQueue } from '../../../src/scenes/buildQueue';

/** A clock that only moves when a step says so. */
function fakeClock(): { now: () => number; advance: (ms: number) => void } {
  let t = 0;
  return { now: () => t, advance: ms => { t += ms; } };
}

describe('BuildQueue', () => {
  it('runs steps in the order they were added, while the frame budget lasts', () => {
    const clock = fakeClock(), done: number[] = [];
    const q = new BuildQueue<string>(clock.now);
    for (let i = 0; i < 5; i++) q.add(() => { done.push(i); clock.advance(3); });
    expect(q.run(7)).toBe(3); // started at 0, 3 and 6 ms; the budget is used by 9
    expect(done).toEqual([0, 1, 2]);
    expect(q.left).toBe(2);
    expect(q.run(7)).toBe(2);
    expect(done).toEqual([0, 1, 2, 3, 4]);
    expect(q.left).toBe(0);
  });

  it('always runs one step, even when that step alone is over the budget', () => {
    const clock = fakeClock(), done: string[] = [];
    const q = new BuildQueue<string>(clock.now);
    q.add(() => { done.push('slow'); clock.advance(40); });
    q.add(() => done.push('next'));
    expect(q.run(0)).toBe(1);
    expect(done).toEqual(['slow']);
  });

  it('runs nothing when it is empty', () => {
    const q = new BuildQueue<string>(fakeClock().now);
    expect(q.run(10)).toBe(0);
    expect(q.left).toBe(0);
  });

  it('finishes one part at once, in order, and leaves the other parts queued in order', () => {
    const clock = fakeClock(), done: string[] = [];
    const q = new BuildQueue<string>(clock.now);
    q.add(() => done.push('a1'), 'a');
    q.add(() => done.push('b1'), 'b');
    q.add(() => done.push('a2'), 'a');
    q.add(() => done.push('b2'), 'b');
    q.finish('b');
    expect(done).toEqual(['b1', 'b2']);
    expect(q.left).toBe(2);
    q.run(100);
    expect(done).toEqual(['b1', 'b2', 'a1', 'a2']);
  });

  it('finishes everything left when no part is named', () => {
    const clock = fakeClock(), done: string[] = [];
    const q = new BuildQueue<string>(clock.now);
    q.add(() => { done.push('x'); clock.advance(50); }, 'a');
    q.add(() => { done.push('y'); clock.advance(50); });
    q.finish();
    expect(done).toEqual(['x', 'y']);
    expect(q.left).toBe(0);
  });

  it('runs a step a step added, in the same pass when the budget allows', () => {
    const clock = fakeClock(), done: string[] = [];
    const q = new BuildQueue<string>(clock.now);
    q.add(() => { done.push('outer'); q.add(() => done.push('inner')); });
    q.run(10);
    expect(done).toEqual(['outer', 'inner']);
  });
});
