// The battle screen's presentation math (docs/ui/ui-direction.md §3.8; the battle feel pass): what
// changed in a readout's view, and how the turn-order strip's chips move when the queue advances.
// Pure: no Phaser, so it is unit-tested in Node.

import type { Block } from '../core/battle';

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

/** The beats of one action, in ms from its start (at the battle's speed). */
export type ActionBeats = {
  /** The hit lands: the end of the wind-up and the strike. */
  impact: number;
  /** How long the hit holds (the true hit-stop: attacker, target and sparks frozen). */
  hitStop: number;
  /** Control goes on to the next actor: the hold, then the attacker's settle back to its slot. */
  release: number;
};

/**
 * When one action's hit lands and when the fight moves on (§3.3, §3.8): the actor winds up
 * (motion windUp), strikes (strike), the hit holds (hitStop) and the actor settles back (settle).
 * Every beat is divided by `speed` (1, or config battleFastScale at 2×).
 * @example actionBeats(theme.motion, 1) // { impact: 200, hitStop: 70, release: 490 }
 */
export function actionBeats(m: Record<'windUp' | 'strike' | 'hitStop' | 'settle', { ms: number }>, speed: number): ActionBeats {
  const impact = (m.windUp.ms + m.strike.ms) / speed, hitStop = m.hitStop.ms / speed;
  return { impact, hitStop, release: impact + hitStop + m.settle.ms / speed };
}

/**
 * The field's offset `k` (0..1) of the way through a hit's shake: `swings` half-swings side to
 * side (and half as far up and down, out of step), fading linearly from `amp` px to rest, on whole
 * pixels (no text shimmer). No randomness: the same moment always gives the same offset.
 * @example field.setPosition(shakeOffset(0.25, knobs.shakePx, knobs.shakeSwings).x, …)
 */
export function shakeOffset(k: number, amp: number, swings: number): { x: number; y: number } {
  const fade = amp * Math.max(0, 1 - k), a = Math.PI * swings * k;
  return { x: Math.round(fade * Math.sin(a)) || 0, y: Math.round(fade * 0.5 * Math.sin(a * 1.5)) || 0 };
}

/**
 * A number counting from `from` to `to` at eased progress `k` (0..1), in at most `steps` whole
 * steps (each step a re-render of a text, so the count stays cheap): the first step shows as soon
 * as k > 0, and k = 1 is exactly `to`.
 * @example countValue(120, 104, 0.5, 8) // 112
 */
export function countValue(from: number, to: number, k: number, steps: number): number {
  const d = Math.abs(to - from);
  if (k <= 0 || d === 0) return from;
  if (k >= 1) return to;
  const size = Math.max(1, Math.ceil(d / Math.max(1, steps)));
  return from + Math.sign(to - from) * Math.min(d, Math.ceil((k * d) / size) * size);
}

/** The beats of the ultimate cut-in, in ms (at the battle's speed). */
export type CutinBeats = {
  /** The dim and the band come in. */
  in: number;
  /** The band holds (the picture's moment). */
  hold: number;
  /** The band leaves while the actor strikes; the hit lands at its end. */
  out: number;
  /** The whole cut-in, start to hit: motion cutin. */
  total: number;
};

/**
 * The ultimate cut-in's beats (spec 2026-12-20-battle-ultimate §2): over motion cutin in all, the
 * band comes in over bandIn, holds, and leaves over panelOut — the hit lands as it has left. A
 * cutin shorter than bandIn + panelOut shares its time between them (no hold). Divided by
 * `speed` (1, or config battleFastScale at 2×).
 * @example cutinBeats(theme.motion, 1) // { in: 280, hold: 460, out: 160, total: 900 }
 */
export function cutinBeats(m: Record<'cutin' | 'bandIn' | 'panelOut', { ms: number }>, speed: number): CutinBeats {
  const total = m.cutin.ms;
  const inn = Math.min(m.bandIn.ms, total / 2), out = Math.min(m.panelOut.ms, total - inn);
  return { in: inn / speed, hold: (total - inn - out) / speed, out: out / speed, total: total / speed };
}

/** The 막기 ring's timing (config block*): when it closes, and how far off that a tap still counts. */
export type BlockTiming = { windupMs: number; goodMs: number; perfectMs: number };

/**
 * How a tap `at` ms after the 막기 ring started is judged.
 * @example judgeBlock(1000, { windupMs: 1050, goodMs: 220, perfectMs: 90 }) // 'perfect'
 */
export function judgeBlock(at: number, t: BlockTiming): Block {
  const off = Math.abs(at - t.windupMs);
  return off <= t.perfectMs ? 'perfect' : off <= t.goodMs ? 'good' : 'miss';
}

/** The 막기 results from worst to best. */
const BLOCK_RANK: readonly Block[] = ['miss', 'good', 'perfect'];

/**
 * The least a 막기 ring gives under the setting 막기 판정 (spec 2026-12-26-battle-teaching §3): what
 * it gives when it closes untapped, and the floor under a tap. 자동 ('auto') is 'good'; 직접 and
 * 넉넉하게 are 'miss' (넉넉하게 widens the windows instead, core settings applySettings).
 * @example ringFloor(ctx.settings.block) // 'good' with 막기 판정 자동
 */
export function ringFloor(assist: 'tap' | 'easy' | 'auto'): Block {
  return assist === 'auto' ? 'good' : 'miss';
}

/**
 * A tap `at` ms into the ring, judged (judgeBlock) and never below `floor`.
 * @example tapBlock(400, timing, 'good') // 'good': far too early, but 자동 keeps it 'good'
 */
export function tapBlock(at: number, t: BlockTiming, floor: Block): Block {
  const got = judgeBlock(at, t);
  return BLOCK_RANK.indexOf(got) >= BLOCK_RANK.indexOf(floor) ? got : floor;
}

/**
 * When a ring nobody tapped is over, in ring ms: a ring with a 'miss' floor runs out its good window
 * (a late tap still counts); one whose floor is 'good' closes as the perfect window passes, as
 * nothing a tap could still give would beat the floor.
 * @example ringEnds({ windupMs: 1050, goodMs: 220, perfectMs: 90 }, 'good') // 1140
 */
export function ringEnds(t: BlockTiming, floor: Block): number {
  return floor === 'miss' ? t.windupMs + t.goodMs : floor === 'good' ? t.windupMs + t.perfectMs : t.windupMs;
}
