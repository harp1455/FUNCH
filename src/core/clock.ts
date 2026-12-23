// The season events' clock (spec 2026-12-23-seasons-ranking-board §2.4, without its server): the
// time a season opens and closes by is checked against the content server's HTTP Date, not taken
// from the device alone. Each observation keeps `offset` = server - device, and `floor` = the
// latest server time seen; the time is device + offset, never before the floor. So setting the
// device back cannot reopen a season once the server has been seen past it, and a device set far
// ahead never locks anything for good: the floor only ever comes from a server's date. Before the
// first observation (a web build that never fetches, an old APK) the time is the device's.
// Pure state and arithmetic; src/platform/serverClock.ts keeps the state and stores it.

/**
 * The earliest server date taken as real: 2026-01-01T00:00:00Z. A missing header reads 0, and a
 * date before this (a server or proxy with an unset clock) would pull every season back.
 */
export const CLOCK_SANE_FROM = Date.UTC(2026, 0, 1);

/**
 * The first server date no longer taken as real: 2100-01-01T00:00:00Z. The floor only rises, so
 * one far-future date (a broken header) would otherwise hold every season shut for good.
 */
export const CLOCK_SANE_UNTIL = Date.UTC(2100, 0, 1);

/** What the clock knows from the server. Plain JSON data (stored by src/platform/serverClock.ts). */
export type ClockState = {
  /** Server time minus device time (ms) at the latest observation; null before the first. */
  offset: number | null;
  /** The latest server time seen (ms since the epoch); 0 before the first. Never a device time. */
  floor: number;
};

/** A clock that has seen no server yet: it reads the device's time. */
export const NO_SERVER: ClockState = Object.freeze({ offset: null, floor: 0 });

/**
 * True when `ms` is a server date to believe: a whole number of ms from CLOCK_SANE_FROM up to
 * (not at) CLOCK_SANE_UNTIL. A missing date (0), NaN or text is not one.
 * @example saneServerTime(Date.parse('Wed, 23 Dec 2026 20:00:00 GMT')) // true
 */
export function saneServerTime(ms: unknown): ms is number {
  return Number.isSafeInteger(ms) && (ms as number) >= CLOCK_SANE_FROM && (ms as number) < CLOCK_SANE_UNTIL;
}

/**
 * The clock after the server said `serverMs` when the device said `deviceMs`: the offset from this
 * observation, the floor raised to `serverMs` if it is later. A date saneServerTime refuses (or a
 * device time that is not a number) leaves `state` as it is (the same object).
 * @example state = observe(state, Date.parse(response.headers.get('date')), Date.now());
 */
export function observe(state: ClockState, serverMs: number, deviceMs: number): ClockState {
  if (!saneServerTime(serverMs) || !Number.isFinite(deviceMs)) return state;
  return { offset: serverMs - deviceMs, floor: Math.max(state.floor, serverMs) };
}

/**
 * The time (ms since the epoch) at device time `deviceMs`: max(device + offset, floor) once a
 * server was observed, else max(device, floor).
 * @example eventPhase(ev, now(state, Date.now()))
 */
export function now(state: ClockState, deviceMs: number): number {
  return Math.max(deviceMs + (state.offset ?? 0), state.floor);
}

/**
 * The clock stored as `text` (serializeClock), read leniently: anything that does not read (no
 * text, not JSON, wrong types) is NO_SERVER, a floor that saneServerTime refuses is 0, an offset
 * that is not a finite number is null. Never throws.
 * @example const state = parseClock(await store.get(CLOCK_KEY));
 */
export function parseClock(text: string | null | undefined): ClockState {
  if (typeof text !== 'string') return NO_SERVER;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return NO_SERVER;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return NO_SERVER;
  const { offset, floor } = v as Record<string, unknown>;
  return {
    offset: typeof offset === 'number' && Number.isFinite(offset) ? offset : null,
    floor: saneServerTime(floor) ? floor : 0,
  };
}

/** The text parseClock reads back. */
export function serializeClock(state: ClockState): string {
  return JSON.stringify({ offset: state.offset, floor: state.floor });
}

/** How far the clock may move from what is stored before it is worth storing again (config clockSave*). */
export type ClockSaveLimits = {
  /** The offset changed by at least this much (ms): the device clock was changed, or drifted. */
  driftMs: number;
  /** The floor rose by at least this much (ms). */
  floorMs: number;
};

/**
 * True when `next` should replace the stored `saved`: the first observation, an offset moved by
 * at least `driftMs`, or a floor risen by at least `floorMs`. Network delays move the offset by
 * a little on every check, and the floor rises with each, so most checks store nothing.
 * @example if (clockWorthSaving(saved, state, { driftMs: 60_000, floorMs: 600_000 })) store(state);
 */
export function clockWorthSaving(saved: ClockState, next: ClockState, limits: ClockSaveLimits): boolean {
  if (next.offset === null) return false;
  if (saved.offset === null) return true;
  return Math.abs(next.offset - saved.offset) >= limits.driftMs || next.floor - saved.floor >= limits.floorMs;
}
