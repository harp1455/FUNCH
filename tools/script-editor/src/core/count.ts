// Character counts by the game's rule (docs/handoff/03-content-pack-format.md §4.3): UTF-16 code
// units, i.e. JavaScript string.length, with {{user}} counted at the longest player name.

/** Yellow above `warn`, red above `max` (spec §4.1). */
export const LIMITS = {
  text: { warn: 80, max: 120 },
  speaker: { warn: 4, max: 8 },
  choice: { warn: 20, max: 30 },
} as const;

export type Limit = { warn: number; max: number };
export type Level = 'ok' | 'warn' | 'over';

/** The placeholder the game swaps for the player's name, and the chip the editor shows for it. */
export const USER_TOKEN = '{{user}}';
export const USER_CHIP = '🅄';
/** Longest player name the game allows (config playerNameMax). */
export const NAME_MAX = 8;

/** UTF-16 length of `s`, each {{user}} counted as NAME_MAX. @example u16('담당관 {{user}}입니다') // 15 */
export function u16(s: string): number {
  return s.split(USER_TOKEN).join('x'.repeat(NAME_MAX)).length;
}

/** 'ok', 'warn' (over the recommended length) or 'over' (over the maximum). */
export function level(n: number, lim: Limit): Level {
  if (n > lim.max) return 'over';
  if (n > lim.warn) return 'warn';
  return 'ok';
}

const PARTICLE = /\{\{user\}\}(은|는|이|가|을|를|과|와|의|으로|로|에게|께)/;

/** True when a particle that depends on the name's final consonant is glued to {{user}}. */
export function particleAfterUser(s: string): boolean {
  return PARTICLE.test(s);
}

/** Shows {{user}} as the chip. */
export function toChip(s: string): string {
  return s.split(USER_TOKEN).join(USER_CHIP);
}

/** Turns typed chips back into {{user}}. */
export function fromChip(s: string): string {
  return s.split(USER_CHIP).join(USER_TOKEN);
}
