// The battle screen's presentation math (docs/ui/ui-direction.md §3.8; the battle feel pass): what
// changed in a readout's view, and how the turn-order strip's chips move when the queue advances.
// Pure: no Phaser, so it is unit-tested in Node.

/**
 * True when two flat views (a card's, a cell's) have the same fields with the same values, so the
 * readout can skip redrawing. Null is an empty slot.
 * @example if (sameView(this.view, v)) return; // nothing to redraw
 */
export function sameView(a: Readonly<Record<string, unknown>> | null, b: Readonly<Record<string, unknown>> | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.is(a[k], b[k]));
}

/** How the strip's chips move from one queue to the next. */
export type OrderMoves = {
  /** Units still queued: their chip slides from slot `from` to slot `to`. */
  staying: { uid: string; from: number; to: number }[];
  /** Units new to the queue: a chip comes in at slot `to`. */
  entering: { uid: string; to: number }[];
  /** Units no longer queued: their chip leaves. */
  leaving: string[];
  /** The unit that newly leads the strip, or null when the head did not change (or the queue is empty). */
  newHead: string | null;
};

/**
 * The chip moves from queue `prev` to queue `next` (uids, the actor first; a uid is queued once).
 * @example orderMoves(['a0', 'e0', 'a1'], ['e0', 'a1']) // a0 leaves, e0 and a1 slide one slot left
 */
export function orderMoves(prev: readonly string[], next: readonly string[]): OrderMoves {
  const staying: OrderMoves['staying'] = [], entering: OrderMoves['entering'] = [];
  next.forEach((uid, to) => {
    const from = prev.indexOf(uid);
    if (from >= 0) staying.push({ uid, from, to });
    else entering.push({ uid, to });
  });
  const leaving = prev.filter(uid => !next.includes(uid));
  const newHead = next.length > 0 && next[0] !== prev[0] ? next[0] : null;
  return { staying, entering, leaving, newHead };
}
