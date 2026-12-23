// The game's clock for season events (src/core/clock.ts is the pure part): it learns the server's
// time from the HTTP Date of the fetches the Android app already makes (the content manifest
// every couple of minutes, latest.json; src/platform/appUpdate.ts reports them), keeps what it
// learned in the key-value store under CLOCK_KEY (apart from the save, so a new game or a save
// recovery keeps it), and stores it again only when it has moved enough to matter. A web build
// that never fetches, and an old APK whose plugin reports no date, read the device's time.
import {
  NO_SERVER, clockWorthSaving, now as clockNow, observe as observeClock, parseClock, serializeClock, type ClockState,
} from '../core/clock';
import type { KeyValueStore } from '../core/save';

/** The key-value store key the clock is kept under (not part of the save). */
export const CLOCK_KEY = 'funch.clock';

/** What the screens read the time from (GameCtx.clock), and what a fetch tells the server's time to. */
export type ServerClock = {
  /** The time in ms since the epoch: the device's, checked against the server's (core/clock.ts now). */
  now(): number;
  /** A server's HTTP Date (ms since the epoch), seen just now. One core/clock.ts refuses is ignored. */
  observe(serverMs: number): void;
};

/** What loadServerClock needs. */
export type ServerClockOptions = {
  /** Where the clock is kept (localStorage on the web, Preferences on Android). */
  store: KeyValueStore;
  /** How far the clock moves before it is stored again (config clockSaveDriftMs, clockSaveFloorMs). */
  saveDriftMs: number;
  saveFloorMs: number;
  /** The device's time in ms since the epoch; Date.now by default. */
  deviceNow?: () => number;
  /**
   * A time a check pins the clock to, asked on every now(): a finite number replaces the clock's
   * time, anything else leaves it. The game passes window.__funchNow (src/env.d.ts).
   */
  pinned?: () => number | undefined;
  /** Where a failed read or write of the store is reported (console.warn in the game). */
  warn?: (...args: unknown[]) => void;
};

/**
 * The game's clock, with what CLOCK_KEY holds in `store` (unreadable: none). Writes go to the
 * store one after another, never in parallel, and a failed one is only warned about: the clock
 * keeps working for this launch.
 * @example const clock = await loadServerClock({ store, saveDriftMs: 60_000, saveFloorMs: 600_000 });
 * @example nativeFetchBytes(clock.observe) // the Android fetches report the server's Date to it
 */
export async function loadServerClock(o: ServerClockOptions): Promise<ServerClock> {
  const deviceNow = o.deviceNow ?? (() => Date.now());
  const warn = o.warn ?? (() => {});
  const limits = { driftMs: o.saveDriftMs, floorMs: o.saveFloorMs };
  let state: ClockState = NO_SERVER;
  try {
    state = parseClock(await o.store.get(CLOCK_KEY));
  } catch (e) {
    warn('clock: could not read the stored clock; using the device clock until the server is seen', e);
  }
  let saved = state;
  let writing: Promise<void> = Promise.resolve();
  return {
    now() {
      const pin = o.pinned?.();
      return typeof pin === 'number' && Number.isFinite(pin) ? pin : clockNow(state, deviceNow());
    },
    observe(serverMs) {
      state = observeClock(state, serverMs, deviceNow());
      if (!clockWorthSaving(saved, state, limits)) return;
      saved = state;
      const text = serializeClock(state);
      writing = writing.then(() => o.store.set(CLOCK_KEY, text)).catch((e: unknown) => warn('clock: could not store the clock', e));
    },
  };
}
