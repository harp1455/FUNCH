// BuildQueue: work split into small steps (one text, one card part), run a frame's budget at a
// time, so building a screen over a live one never freezes it in one long frame (battle feel
// findings P5: the augment pick is built while the 승리 band plays). A step may belong to a part
// (a card): the part can be finished at once when it must be on screen. Pure: no Phaser, so it is
// unit-tested in Node with a fake clock.

/** Steps waiting to run, in order; `K` names the parts steps belong to. */
export class BuildQueue<K> {
  private readonly steps: { run: () => void; part: K | undefined }[] = [];

  /** @param now the clock the frame budget is measured on (ms), e.g. `() => performance.now()` */
  constructor(private readonly now: () => number) {}

  /** Steps left to run. */
  get left(): number {
    return this.steps.length;
  }

  /** Adds a step at the end; `part` groups it with the other steps of one part (a card). */
  add(run: () => void, part?: K): void {
    this.steps.push({ run, part });
  }

  /**
   * Runs steps in order while less than `budgetMs` has passed since the call; at least one when
   * any is left, so a slow step still moves the build on. Returns how many ran.
   * @example update() { this.queue.run(tuning.battle.buildBudgetMs); }
   */
  run(budgetMs: number): number {
    const start = this.now();
    let n = 0;
    while (this.steps.length > 0 && (n === 0 || this.now() - start < budgetMs)) {
      this.steps.shift()!.run();
      n++;
    }
    return n;
  }

  /** Runs now, in order, every step left of `part` (of every part when omitted); the rest stay queued. */
  finish(part?: K): void {
    for (;;) {
      const i = part === undefined ? 0 : this.steps.findIndex(s => s.part === part);
      if (i < 0 || i >= this.steps.length) return;
      this.steps.splice(i, 1)[0].run();
    }
  }
}
