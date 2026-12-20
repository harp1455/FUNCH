// Vitest: which seed the game boots with (R30). The address's ?seed= wins; else config `seed`;
// config 0 means a fresh seed at every launch, drawn once at boot (never by the game rules).
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { chooseSeed } from '../../../src/core/seed';

/** A stand-in for crypto.getRandomValues that counts its calls. */
function freshFrom(values: number[]): { fresh: () => number; calls: () => number } {
  let n = 0;
  return { fresh: () => values[n++ % values.length], calls: () => n };
}

describe('chooseSeed', () => {
  it('takes the address seed over the config seed and never draws a fresh one', () => {
    const f = freshFrom([99]);
    expect(chooseSeed('7', 3, f.fresh)).toBe(7);
    expect(chooseSeed('7', 0, f.fresh)).toBe(7);
    expect(f.calls()).toBe(0);
  });

  it('takes a non-zero config seed when the address has none', () => {
    const f = freshFrom([99]);
    expect(chooseSeed(null, 3, f.fresh)).toBe(3);
    expect(f.calls()).toBe(0);
  });

  it('draws a fresh seed when the config seed is 0, so two launches roll differently', () => {
    const f = freshFrom([123456789, 987654321]);
    expect(chooseSeed(null, 0, f.fresh)).toBe(123456789);
    expect(chooseSeed(null, 0, f.fresh)).toBe(987654321);
    expect(f.calls()).toBe(2);
  });

  it('ignores an address seed that is empty, 0 or not a number', () => {
    const f = freshFrom([42]);
    expect(chooseSeed('', 3, f.fresh)).toBe(3);
    expect(chooseSeed('0', 3, f.fresh)).toBe(3);
    expect(chooseSeed('abc', 0, f.fresh)).toBe(42);
  });

  it('keeps a fresh seed a whole unsigned 32-bit number', () => {
    expect(chooseSeed(null, 0, () => 2 ** 32 + 5)).toBe(5);
    expect(chooseSeed(null, 0, () => -1)).toBe(2 ** 32 - 1);
  });
});

describe('the shipped config seed', () => {
  it('is 0 (a fresh seed every launch) and sits on one line as {value,min,max,step} with min 0', () => {
    expect(config.seed).toMatchObject({ value: 0, min: 0 });
    expect(config.seed.max).toBeGreaterThan(0);
    expect(config.seed.step).toBe(1);
  });
});
