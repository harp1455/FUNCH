// The first launch's content download (critique 34; docs/handoff/06-distribution.md §5): with a
// content server and nothing installed, Boot asks before it fetches, shows how far it is, and lets
// the player put it off or stop it. Whatever the answer, the game goes on: with the release
// (staged here, swapped in by Boot right after) or with the base content. This is the screen's
// logic only: the check and the fetch are injected (src/core/update.ts checkContent, stageUpdate)
// and the drawing is src/scenes/firstDownload.ts.
// Pure apart from its injected dependencies: no Phaser, no DOM.
import { withTimeout } from './boot';
import type { StageResult } from './contentApply';

/**
 * What the check of the server's list found (src/core/update.ts ContentCheck); `R` is the list a
 * fetch is then made from.
 */
export type FirstCheck<R extends { version: string }> =
  | { kind: 'disabled' | 'offline' | 'wrongPack' | 'needAppUpdate' | 'none' }
  | { kind: 'staged'; version: string }
  | { kind: 'update'; remote: R; bytes: number; count: number };

/** What the first-run screen shows. */
export type FirstRunState =
  /** Waiting for the server's list (the boot mark stays up; no card). */
  | { kind: 'checking' }
  /** 받기 / 나중에, with the size to fetch. */
  | { kind: 'ask'; version: string; bytes: number }
  /** The bar; `stopping` once 그만 받기 was pressed and the file in flight is finishing. */
  | { kind: 'downloading'; version: string; done: number; total: number; stopping: boolean }
  /** 다시 받기 / 나중에. What was fetched is kept, so another try goes on from there. */
  | { kind: 'failed'; version: string; bytes: number }
  /** 다시 시도 / 나중에: the server did not answer. */
  | { kind: 'offline' }
  /** 계속: the game could not boot with this release's pack. */
  | { kind: 'invalid'; version: string }
  /** 계속: the release needs a newer app. */
  | { kind: 'needAppUpdate' }
  /** Fetched: Boot swaps it in and starts. */
  | { kind: 'done'; version: string };

/** How the first-run screen ended. */
export type FirstRunOutcome =
  /** The release is staged: Boot commits it and boots with it, without a reload. */
  | { kind: 'staged'; version: string }
  /** The player went on without it; `version` (when known) is not asked about again this session. */
  | { kind: 'skipped'; version: string | null }
  /** There was nothing to fetch; no screen was shown. */
  | { kind: 'nothing' };

/** The first-run screen's state and its buttons. A button that does not belong to the state does nothing. */
export type FirstRun = {
  readonly state: FirstRunState;
  /** 받기, 다시 받기. */
  download(): void;
  /** 나중에, 계속. */
  skip(): void;
  /** 그만 받기: stops between files. */
  stop(): void;
  /** 다시 시도: asks the server again. */
  retry(): void;
  /** Resolves once, when the screen is over. Never rejects. */
  readonly done: Promise<FirstRunOutcome>;
};

/**
 * Starts the first-run download: checks at once (`checkTimeoutMs` at most, config
 * contentFirstCheckMs; no answer in time counts as no connection), then waits for the buttons.
 * `onChange` is called with every state after the first 'checking'. A release the player already
 * put off in this session (`putOff`) is skipped without a screen.
 * @example
 * const run = startFirstRun({ check: () => checkContent(opts), stage: (remote, o) => stageUpdate({ ...opts, remote, ...o }), checkTimeoutMs: tuning.contentFirstCheckMs, onChange: s => card.render(s) });
 * const outcome = await run.done;
 */
export function startFirstRun<R extends { version: string }>(deps: {
  check: () => Promise<FirstCheck<R>>;
  stage: (remote: R, o: { onProgress: (done: number, total: number) => void; cancelled: () => boolean }) => Promise<StageResult>;
  checkTimeoutMs: number;
  onChange: (state: FirstRunState) => void;
  /** Whether the player already put this release off in this session (a reload of the page then goes on without asking again). */
  putOff?: (version: string) => boolean;
  /** The bounded wait (src/core/boot.ts withTimeout); injected in the unit tests. */
  timeout?: <T>(p: Promise<T>, ms: number, fallback: T) => Promise<T>;
}): FirstRun {
  const timeout = deps.timeout ?? withTimeout;
  let state: FirstRunState = { kind: 'checking' };
  let found: Extract<FirstCheck<R>, { kind: 'update' }> | null = null;
  let stop = false;
  let over = false;
  let resolveDone: (outcome: FirstRunOutcome) => void = () => undefined;
  const done = new Promise<FirstRunOutcome>((resolve) => { resolveDone = resolve; });
  const finish = (outcome: FirstRunOutcome): void => {
    over = true;
    resolveDone(outcome);
  };
  const set = (next: FirstRunState): void => {
    state = next;
    deps.onChange(next);
  };

  const check = async (): Promise<void> => {
    let result: FirstCheck<R>;
    try {
      result = await timeout(deps.check(), deps.checkTimeoutMs, { kind: 'offline' });
    } catch {
      result = { kind: 'offline' };
    }
    if (result.kind === 'update') {
      const { version } = result.remote;
      if (deps.putOff?.(version)) return finish({ kind: 'skipped', version });
      found = result;
      set({ kind: 'ask', version, bytes: result.bytes });
    } else if (result.kind === 'offline' || result.kind === 'needAppUpdate') set({ kind: result.kind });
    else finish({ kind: 'nothing' });
  };

  const fetchIt = async (offer: Extract<FirstCheck<R>, { kind: 'update' }>): Promise<void> => {
    const { version } = offer.remote;
    stop = false;
    set({ kind: 'downloading', version, done: 0, total: offer.bytes, stopping: false });
    let result: StageResult;
    try {
      result = await deps.stage(offer.remote, {
        onProgress: (got, total) => set({ kind: 'downloading', version, done: got, total, stopping: stop }),
        cancelled: () => stop,
      });
    } catch {
      result = 'failed';
    }
    if (result === 'staged') {
      set({ kind: 'done', version });
      finish({ kind: 'staged', version });
    } else if (result === 'cancelled') finish({ kind: 'skipped', version });
    else if (result === 'invalid') set({ kind: 'invalid', version });
    else set({ kind: 'failed', version, bytes: offer.bytes });
  };

  void check();
  return {
    get state() {
      return state;
    },
    done,
    download() {
      if (!over && (state.kind === 'ask' || state.kind === 'failed') && found) void fetchIt(found);
    },
    skip() {
      if (over) return;
      if (state.kind === 'ask' || state.kind === 'failed' || state.kind === 'invalid') finish({ kind: 'skipped', version: state.version });
      else if (state.kind === 'offline' || state.kind === 'needAppUpdate') finish({ kind: 'skipped', version: null });
    },
    stop() {
      if (over || state.kind !== 'downloading' || state.stopping) return;
      stop = true;
      set({ ...state, stopping: true });
    },
    retry() {
      if (over || state.kind !== 'offline') return;
      set({ kind: 'checking' });
      void check();
    },
  };
}
