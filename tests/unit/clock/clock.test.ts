// Vitest: the season events' clock (src/core/clock.ts): the server's HTTP Date moves it, the
// latest server time seen holds it from going back, absurd dates are ignored, a device set far
// ahead never raises the floor, and the stored text reads back leniently. Deterministic: every
// time is a constant below.
import { describe, expect, it } from 'vitest';
import {
  CLOCK_SANE_FROM, CLOCK_SANE_UNTIL, NO_SERVER, clockWorthSaving, now, observe, parseClock, saneServerTime, serializeClock,
  type ClockState,
} from '../../../src/core/clock';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** The server's time at the first observation: 2027-01-03 12:00 +09:00. */
const SERVER = Date.parse('2027-01-03T12:00:00+09:00');
/** A device clock five hours behind the server. */
const DEVICE_BEHIND = SERVER - 5 * HOUR;
const LIMITS = { driftMs: MINUTE, floorMs: 10 * MINUTE };

describe('saneServerTime', () => {
  it('takes a real date from 2026 on, and refuses a missing one, one before 2026 or one from 2100 on', () => {
    expect(saneServerTime(SERVER)).toBe(true);
    expect(saneServerTime(CLOCK_SANE_FROM)).toBe(true);
    for (const bad of [0, -1, CLOCK_SANE_FROM - 1, CLOCK_SANE_UNTIL, NaN, Infinity, SERVER + 0.5, String(SERVER), null, undefined]) {
      expect(saneServerTime(bad), String(bad)).toBe(false);
    }
  });

  it('puts the bounds at 2026-01-01 and 2100-01-01 (UTC)', () => {
    expect(new Date(CLOCK_SANE_FROM).toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(new Date(CLOCK_SANE_UNTIL).toISOString()).toBe('2100-01-01T00:00:00.000Z');
  });
});

describe('now', () => {
  it('reads the device clock before any server was seen', () => {
    expect(now(NO_SERVER, DEVICE_BEHIND)).toBe(DEVICE_BEHIND);
  });

  it('reads the server time once one was seen, as the device clock moves on', () => {
    // Arrange
    const state = observe(NO_SERVER, SERVER, DEVICE_BEHIND);

    // Act
    const later = now(state, DEVICE_BEHIND + 3 * MINUTE);

    // Assert
    expect(later).toBe(SERVER + 3 * MINUTE);
  });

  it('never reads before the latest server time seen when the device clock is set back', () => {
    // Arrange
    const state = observe(NO_SERVER, SERVER, SERVER);

    // Act: the player sets the phone a month back after the server was seen.
    const back = now(state, SERVER - 30 * DAY);

    // Assert
    expect(back).toBe(SERVER);
  });

  it('holds the floor with no offset too, as a stored clock without one reads', () => {
    expect(now({ offset: null, floor: SERVER }, SERVER - DAY)).toBe(SERVER);
    expect(now({ offset: null, floor: SERVER }, SERVER + DAY)).toBe(SERVER + DAY);
  });
});

describe('observe', () => {
  it('keeps the latest offset and raises the floor to the server time', () => {
    // Arrange
    const first = observe(NO_SERVER, SERVER, DEVICE_BEHIND);

    // Act: two minutes later the device clock was fixed (now on the server's time).
    const second = observe(first, SERVER + 2 * MINUTE, SERVER + 2 * MINUTE);

    // Assert
    expect(first).toEqual({ offset: 5 * HOUR, floor: SERVER });
    expect(second).toEqual({ offset: 0, floor: SERVER + 2 * MINUTE });
  });

  it('never lowers the floor when a server says an earlier time', () => {
    const state = observe(observe(NO_SERVER, SERVER, SERVER), SERVER - HOUR, SERVER);
    expect(state).toEqual({ offset: -HOUR, floor: SERVER });
    expect(now(state, SERVER)).toBe(SERVER);
  });

  it('ignores a missing or absurd server date and gives back the same state', () => {
    // Arrange
    const state = observe(NO_SERVER, SERVER, SERVER);

    // Act & Assert
    for (const bad of [0, CLOCK_SANE_FROM - 1, CLOCK_SANE_UNTIL, NaN]) {
      expect(observe(state, bad, SERVER), String(bad)).toBe(state);
    }
  });

  it('never takes the floor from the device: a phone set years ahead does not lock seasons', () => {
    // Arrange: the phone says four years later before any server is seen.
    const ahead = SERVER + 4 * 365 * DAY;
    const before = now(NO_SERVER, ahead);

    // Act: then the server says its time.
    const state = observe(NO_SERVER, SERVER, ahead);

    // Assert: the floor is the server's time, and the clock reads the server's time from then on.
    expect(before).toBe(ahead);
    expect(state.floor).toBe(SERVER);
    expect(now(state, ahead + MINUTE)).toBe(SERVER + MINUTE);
  });

  it('reads the floor, not the device, once a phone set ahead is fixed and until the server is seen again', () => {
    // Arrange
    const ahead = SERVER + 4 * 365 * DAY;
    const state = observe(NO_SERVER, SERVER, ahead);

    // Act: the player puts the phone back on the right time, five minutes on.
    const fixed = now(state, SERVER + 5 * MINUTE);
    const next = now(observe(state, SERVER + 5 * MINUTE, SERVER + 5 * MINUTE), SERVER + 6 * MINUTE);

    // Assert
    expect(fixed).toBe(SERVER);
    expect(next).toBe(SERVER + 6 * MINUTE);
  });
});

describe('parseClock and serializeClock', () => {
  it('reads back what it stored', () => {
    const state = observe(NO_SERVER, SERVER, DEVICE_BEHIND);
    expect(parseClock(serializeClock(state))).toEqual(state);
    expect(parseClock(serializeClock(NO_SERVER))).toEqual(NO_SERVER);
  });

  it('reads nothing, text that is not JSON, or JSON that is not an object as a clock that saw no server', () => {
    for (const text of [null, undefined, '', '{oops', '[1]', '7', 'null']) {
      expect(parseClock(text), String(text)).toEqual(NO_SERVER);
    }
  });

  it('drops a floor that is not a sane server time and an offset that is not a finite number', () => {
    expect(parseClock(JSON.stringify({ offset: 'x', floor: SERVER }))).toEqual({ offset: null, floor: SERVER });
    expect(parseClock(JSON.stringify({ offset: 1000, floor: 5 }))).toEqual({ offset: 1000, floor: 0 });
    expect(parseClock(JSON.stringify({ offset: 1000, floor: CLOCK_SANE_UNTIL }))).toEqual({ offset: 1000, floor: 0 });
    expect(parseClock('{"offset":1e400,"floor":"soon"}')).toEqual({ offset: null, floor: 0 });
  });
});

describe('clockWorthSaving', () => {
  const saved: ClockState = { offset: 0, floor: SERVER };

  it('stores the first observation', () => {
    expect(clockWorthSaving(NO_SERVER, observe(NO_SERVER, SERVER, SERVER), LIMITS)).toBe(true);
  });

  it('does not store a clock that saw no server, or one that moved only a little', () => {
    expect(clockWorthSaving(NO_SERVER, NO_SERVER, LIMITS)).toBe(false);
    expect(clockWorthSaving(saved, { offset: 800, floor: SERVER + 2 * MINUTE }, LIMITS)).toBe(false);
  });

  it('stores an offset moved by the drift limit or more, either way', () => {
    expect(clockWorthSaving(saved, { offset: MINUTE, floor: SERVER }, LIMITS)).toBe(true);
    expect(clockWorthSaving(saved, { offset: -MINUTE, floor: SERVER }, LIMITS)).toBe(true);
    expect(clockWorthSaving(saved, { offset: MINUTE - 1, floor: SERVER }, LIMITS)).toBe(false);
  });

  it('stores a floor risen by the floor limit or more', () => {
    expect(clockWorthSaving(saved, { offset: 0, floor: SERVER + 10 * MINUTE }, LIMITS)).toBe(true);
    expect(clockWorthSaving(saved, { offset: 0, floor: SERVER + 10 * MINUTE - 1 }, LIMITS)).toBe(false);
  });
});
