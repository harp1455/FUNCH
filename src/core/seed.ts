// Which seed the game boots with (R30). The seed feeds core/rng.ts, the one source of randomness
// the game rules draw from; this only decides where the seed itself comes from. No Phaser, no
// browser: the caller passes the address's value and the fresh-seed source.

/**
 * The game's seed at boot: the address's `?seed=<n>` when it is a non-zero number (checks and
 * replays), else config `seed` when it is not 0, else `fresh()` — a new seed every launch, so the
 * shipped game (config seed 0) does not roll the same augment offers and crits each time.
 * `fresh` is called only in that last case; the game passes crypto.getRandomValues there, which is
 * used for nothing else. The result is a whole unsigned 32-bit number (what makeRng takes).
 * @example const seed = chooseSeed(params.get('seed'), config.seed.value, () => crypto.getRandomValues(new Uint32Array(1))[0]);
 */
export function chooseSeed(asked: string | null, configured: number, fresh: () => number): number {
  const fromAddress = Number(asked ?? '');
  if (Number.isFinite(fromAddress) && fromAddress !== 0) return fromAddress >>> 0;
  if (configured !== 0) return configured >>> 0;
  return fresh() >>> 0;
}
