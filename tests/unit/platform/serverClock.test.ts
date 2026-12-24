// Vitest: the game's clock for season events (src/platform/serverClock.ts): what it reads from the
// key-value store, when it stores again, the time a check pins, and that a failing store never
// stops it. An in-memory store and an injected device clock: nothing real is read.
import { describe, expect, it } from 'vitest';
import { serializeClock } from '../../../src/core/clock';
import type { KeyValueStore } from '../../../src/core/save';
import { CLOCK_KEY, loadServerClock, type ServerClockOptions } from '../../../src/platform/serverClock';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SERVER = Date.parse('2027-01-03T12:00:00+09:00');

/** A Map-backed store that counts its writes. */
function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string>; writes: number } {
  const data = new Map(Object.entries(initial));
  const store = {
    data, writes: 0,
    async get(k: string) { return data.get(k) ?? null; },
    async set(k: string, v: string) { store.writes++; data.set(k, v); },
  };
  return store;
}

/** A device clock a test moves by hand. */
function deviceClock(start: number): { now: () => number; set(ms: number): void } {
  let t = start;
  return { now: () => t, set(ms) { t = ms; } };
}

/** Options with the shipped limits (config clockSaveDriftMs 60 s, clockSaveFloorMs 10 min). */
function options(store: KeyValueStore, device: () => number, extra: Partial<ServerClockOptions> = {}): ServerClockOptions {
  return { store, deviceNow: device, saveDriftMs: MINUTE, saveFloorMs: 10 * MINUTE, ...extra };
}

/** Lets the queued store writes run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('loadServerClock', () => {
  it('reads the device clock when nothing is stored and no server was seen', async () => {
    const device = deviceClock(SERVER - HOUR);
    const clock = await loadServerClock(options(memoryStore(), device.now));
    expect(clock.now()).toBe(SERVER - HOUR);
  });

  it('follows the server once it reports its date, and stores the first observation', async () => {
    // Arrange
    const store = memoryStore();
    const device = deviceClock(SERVER - 5 * HOUR);
    const clock = await loadServerClock(options(store, device.now));

    // Act
    clock.observe(SERVER);
    device.set(SERVER - 5 * HOUR + 2 * MINUTE);
    await settle();

    // Assert
    expect(clock.now()).toBe(SERVER + 2 * MINUTE);
    expect(store.data.get(CLOCK_KEY)).toBe(serializeClock({ offset: 5 * HOUR, floor: SERVER }));
  });

  it('keeps the stored floor at the next launch, so setting the phone back does not go back in time', async () => {
    // Arrange: an earlier launch saw the server at SERVER.
    const store = memoryStore({ [CLOCK_KEY]: serializeClock({ offset: 0, floor: SERVER }) });
    const device = deviceClock(SERVER - 10 * 24 * HOUR);

    // Act
    const clock = await loadServerClock(options(store, device.now));

    // Assert
    expect(clock.now()).toBe(SERVER);
  });

  it('stores again only when the clock moved enough: not on every two-minute check', async () => {
    // Arrange
    const store = memoryStore();
    const device = deviceClock(SERVER);
    const clock = await loadServerClock(options(store, device.now));
    clock.observe(SERVER);
    await settle();

    // Act: four checks two minutes apart with a little network delay, then one past ten minutes.
    for (let i = 1; i <= 4; i++) {
      device.set(SERVER + i * 2 * MINUTE + 300);
      clock.observe(SERVER + i * 2 * MINUTE);
    }
    await settle();
    const quiet = store.writes;
    device.set(SERVER + 10 * MINUTE);
    clock.observe(SERVER + 10 * MINUTE);
    await settle();

    // Assert
    expect(quiet).toBe(1);
    expect(store.writes).toBe(2);
  });

  it('stores at once when the device clock was changed (the offset jumped)', async () => {
    // Arrange
    const store = memoryStore();
    const device = deviceClock(SERVER);
    const clock = await loadServerClock(options(store, device.now));
    clock.observe(SERVER);

    // Act: the player sets the phone an hour back; the next check sees it.
    device.set(SERVER - HOUR + 2 * MINUTE);
    clock.observe(SERVER + 2 * MINUTE);
    await settle();

    // Assert
    expect(store.writes).toBe(2);
    expect(store.data.get(CLOCK_KEY)).toBe(serializeClock({ offset: HOUR, floor: SERVER + 2 * MINUTE }));
  });

  it('ignores a server date of 0 (no Date header) and stores nothing', async () => {
    const store = memoryStore();
    const clock = await loadServerClock(options(store, () => SERVER - HOUR));
    clock.observe(0);
    await settle();
    expect(clock.now()).toBe(SERVER - HOUR);
    expect(store.writes).toBe(0);
  });

  it('reads the pinned time while a check pins one, and its own time again once unpinned', async () => {
    // Arrange
    let pin: number | undefined = SERVER + 3 * 24 * HOUR;
    const clock = await loadServerClock(options(memoryStore(), () => SERVER, { pinned: () => pin }));

    // Act
    const pinned = clock.now();
    pin = undefined;

    // Assert
    expect(pinned).toBe(SERVER + 3 * 24 * HOUR);
    expect(clock.now()).toBe(SERVER);
  });

  it('keeps working when the store cannot be read or written, and says so', async () => {
    // Arrange
    const warned: unknown[][] = [];
    const broken: KeyValueStore = {
      async get() { throw new Error('no storage'); },
      async set() { throw new Error('full'); },
    };
    const clock = await loadServerClock(options(broken, () => SERVER - HOUR, { warn: (...a) => warned.push(a) }));

    // Act
    clock.observe(SERVER);
    await settle();

    // Assert
    expect(clock.now()).toBe(SERVER);
    expect(warned.map((w) => w[0])).toEqual([
      'clock: could not read the stored clock; using the device clock until the server is seen',
      'clock: could not store the clock',
    ]);
  });
});
