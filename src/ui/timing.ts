// Timing math for the dialogue typewriter, auto mode and the danger button's hold.
// Lengths are UTF-16 code units (`string.length`), as the global constraints require.
// Pure: no Phaser, so it is unit-tested in Node.

/**
 * Characters on screen `elapsedMs` after a line started at `charsPerSec`, between 0 and `total`.
 * A speed of 0 or less shows the whole line at once.
 * @example charsShown(500, tuning.textSpeed, revealTotal(lines))
 */
export function charsShown(elapsedMs: number, charsPerSec: number, total: number): number {
  if (charsPerSec <= 0) return total;
  return Math.max(0, Math.min(total, Math.floor((elapsedMs * charsPerSec) / 1000)));
}

/** The characters of already-wrapped lines, not counting the breaks between them. @example revealTotal(['ab', 'c']) // 3 */
export function revealTotal(lines: readonly string[]): number {
  let n = 0;
  for (const l of lines) n += l.length;
  return n;
}

/**
 * The first `count` characters of already-wrapped lines, joined by `\n`. Typing into lines that
 * were wrapped once for the whole text keeps a word from jumping to the next line mid-type.
 * A cut never splits a surrogate pair: the pair's second half comes along.
 * @example revealLines(text.getWrappedText(full), charsShown(ms, speed, total))
 */
export function revealLines(lines: readonly string[], count: number): string {
  const out: string[] = [];
  let left = count;
  for (const line of lines) {
    if (left <= 0) break;
    if (line.length <= left) {
      out.push(line);
      left -= line.length;
      continue;
    }
    let cut = left;
    const c = line.charCodeAt(cut - 1);
    if (c >= 0xd800 && c <= 0xdbff) cut += 1; // a high surrogate: keep its low half with it
    out.push(line.slice(0, cut));
    break;
  }
  return out.join('\n');
}

/**
 * How long auto mode waits after a line of `length` characters is complete (doc §3.11: in
 * proportion to the line's length).
 * @example autoWaitMs(line.text.length, tuning.autoWaitBaseMs, tuning.autoWaitPerCharMs)
 */
export function autoWaitMs(length: number, baseMs: number, perCharMs: number): number {
  return baseMs + length * perCharMs;
}

/**
 * How far a hold-to-confirm has filled, 0..1. A hold time of 0 or less is full at once.
 * @example holdProgress(heldMs, tuning.dangerHoldMs) >= 1 // confirm
 */
export function holdProgress(heldMs: number, holdMs: number): number {
  if (holdMs <= 0) return 1;
  return Math.max(0, Math.min(1, heldMs / holdMs));
}
