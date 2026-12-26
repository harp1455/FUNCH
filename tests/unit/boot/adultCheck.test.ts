// Vitest: the 19+ answer is kept on the device apart from the save (src/core/adultCheck.ts):
// asked until the player says yes once, remembered after, and a device that cannot keep the
// answer asks again at the next launch instead of stopping the game.
import { describe, expect, it, vi } from 'vitest';
import { ADULT_KEY, adultConfirmed, confirmAdult } from '../../../src/core/adultCheck';
import type { KeyValueStore } from '../../../src/core/save';

function memStore(init: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return {
    data,
    get: async key => data.get(key) ?? null,
    set: async (key, v) => { data.set(key, v); },
  };
}

/** A store whose reads and writes fail. */
const broken: KeyValueStore = {
  get: async () => { throw new Error('no storage'); },
  set: async () => { throw new Error('no storage'); },
};

describe('adultConfirmed', () => {
  it('asks on a device that has never answered', async () => {
    expect(await adultConfirmed(memStore())).toBe(false);
  });

  it('does not ask again once the answer is kept', async () => {
    const store = memStore();
    expect(await confirmAdult(store)).toBe(true);
    expect(store.data.get(ADULT_KEY)).toBe('1');
    expect(await adultConfirmed(store)).toBe(true);
  });

  it('asks when the kept value is anything but the yes it writes', async () => {
    expect(await adultConfirmed(memStore({ [ADULT_KEY]: '0' }))).toBe(false);
    expect(await adultConfirmed(memStore({ [ADULT_KEY]: 'true' }))).toBe(false);
  });

  it('asks when the device value cannot be read', async () => {
    expect(await adultConfirmed(broken)).toBe(false);
  });

  it('counts the checks\' own switch as an answer, and only when it is exactly true', async () => {
    expect(await adultConfirmed(memStore(), true)).toBe(true);
    expect(await adultConfirmed(memStore(), false)).toBe(false);
    expect(await adultConfirmed(memStore(), undefined)).toBe(false);
  });
});

describe('confirmAdult', () => {
  it('reports a failed write instead of throwing, so the launch goes on and asks again next time', async () => {
    const warn = vi.fn();
    expect(await confirmAdult(broken, warn)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('has finished writing when it resolves', async () => {
    let written = false;
    const slow: KeyValueStore = {
      get: async () => null,
      set: () => new Promise((resolve) => { setTimeout(() => { written = true; resolve(); }, 5); }),
    };
    await confirmAdult(slow);
    expect(written).toBe(true);
  });
});
