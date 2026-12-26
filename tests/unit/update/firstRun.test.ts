// Vitest: the first launch's content download (src/core/firstRun.ts): the player is asked with
// the size, sees the progress, can put it off or stop it, and a failed download can be tried
// again; whatever happens the game goes on, with the release or with the base content.
import { describe, expect, it, vi } from 'vitest';
import type { StageResult } from '../../../src/core/contentApply';
import { startFirstRun, type FirstCheck, type FirstRunState } from '../../../src/core/firstRun';

type Remote = { version: string };
const UPDATE: FirstCheck<Remote> = { kind: 'update', remote: { version: '1.0.2' }, bytes: 2400, count: 3 };

/** A promise the test settles by hand. */
function gate<T>(): { promise: Promise<T>; open: (v: T) => void } {
  let open: (v: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => { open = resolve; });
  return { promise, open };
}

/** Lets the pending promise callbacks run. */
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function setup(opts: {
  checks?: FirstCheck<Remote>[];
  stage?: (o: { onProgress: (done: number, total: number) => void; cancelled: () => boolean }) => Promise<StageResult>;
} = {}) {
  const checks = [...(opts.checks ?? [UPDATE])];
  const states: FirstRunState[] = [];
  const check = vi.fn(async () => checks.shift() ?? UPDATE);
  const stage = vi.fn((_remote: Remote, o: Parameters<NonNullable<typeof opts.stage>>[0]) => (opts.stage ?? (async () => 'staged' as const))(o));
  const run = startFirstRun<Remote>({
    check, stage, checkTimeoutMs: 8000, timeout: p => p, onChange: s => states.push(s),
  });
  return { run, states, check, stage, kinds: () => states.map(s => s.kind) };
}

describe('startFirstRun', () => {
  it('starts by checking, then asks with the release and its size', async () => {
    const { run, states } = setup();
    expect(run.state).toEqual({ kind: 'checking' });
    await settle();
    expect(run.state).toEqual({ kind: 'ask', version: '1.0.2', bytes: 2400 });
    expect(states.at(-1)).toEqual(run.state);
  });

  it('shows the progress while it downloads, then ends with the staged release', async () => {
    const { run, states } = setup({
      stage: async (o) => {
        o.onProgress(800, 2400);
        o.onProgress(2400, 2400);
        return 'staged';
      },
    });
    await settle();
    run.download();
    expect(await run.done).toEqual({ kind: 'staged', version: '1.0.2' });
    expect(states.filter(s => s.kind === 'downloading')).toEqual([
      { kind: 'downloading', version: '1.0.2', done: 0, total: 2400, stopping: false },
      { kind: 'downloading', version: '1.0.2', done: 800, total: 2400, stopping: false },
      { kind: 'downloading', version: '1.0.2', done: 2400, total: 2400, stopping: false },
    ]);
    expect(run.state).toEqual({ kind: 'done', version: '1.0.2' });
  });

  it('goes on with the base content when the player says later, naming the release put off', async () => {
    const { run, stage } = setup();
    await settle();
    run.skip();
    expect(await run.done).toEqual({ kind: 'skipped', version: '1.0.2' });
    expect(stage).not.toHaveBeenCalled();
  });

  it('offers another try after a failed download, and the second try can succeed', async () => {
    const results: StageResult[] = ['failed', 'staged'];
    const { run, stage } = setup({ stage: async () => results.shift()! });
    await settle();
    run.download();
    await settle();
    expect(run.state).toEqual({ kind: 'failed', version: '1.0.2', bytes: 2400 });
    run.download();
    expect(await run.done).toEqual({ kind: 'staged', version: '1.0.2' });
    expect(stage).toHaveBeenCalledTimes(2);
  });

  it('counts a download that throws as failed', async () => {
    const { run } = setup({ stage: async () => { throw new Error('disk full'); } });
    await settle();
    run.download();
    await settle();
    expect(run.state.kind).toBe('failed');
    run.skip();
    expect(await run.done).toEqual({ kind: 'skipped', version: '1.0.2' });
  });

  it('stops a download between files when the player says so and goes on with the base content', async () => {
    const g = gate<StageResult>();
    let cancelled: () => boolean = () => false;
    const { run } = setup({ stage: (o) => { cancelled = o.cancelled; return g.promise; } });
    await settle();
    run.download();
    expect(cancelled()).toBe(false);
    run.stop();
    expect(cancelled()).toBe(true);
    expect(run.state).toMatchObject({ kind: 'downloading', stopping: true });
    g.open('cancelled');
    expect(await run.done).toEqual({ kind: 'skipped', version: '1.0.2' });
  });

  it('keeps a download that finished before the stop was seen', async () => {
    const g = gate<StageResult>();
    const { run } = setup({ stage: () => g.promise });
    await settle();
    run.download();
    run.stop();
    g.open('staged');
    expect(await run.done).toEqual({ kind: 'staged', version: '1.0.2' });
  });

  it('says so when the server cannot be reached, checks again on 다시 시도 and goes on without it on 나중에', async () => {
    const { run, check } = setup({ checks: [{ kind: 'offline' }, { kind: 'offline' }] });
    await settle();
    expect(run.state).toEqual({ kind: 'offline' });
    run.retry();
    expect(run.state).toEqual({ kind: 'checking' });
    await settle();
    expect(check).toHaveBeenCalledTimes(2);
    expect(run.state).toEqual({ kind: 'offline' });
    run.skip();
    expect(await run.done).toEqual({ kind: 'skipped', version: null });
  });

  it('treats a check that does not answer in time, or that throws, as no connection', async () => {
    const late = startFirstRun<Remote>({
      check: () => new Promise(() => undefined), stage: async () => 'staged', checkTimeoutMs: 8000,
      timeout: async (_p, _ms, fallback) => fallback, onChange: () => undefined,
    });
    await settle();
    expect(late.state).toEqual({ kind: 'offline' });
    const thrown = startFirstRun<Remote>({
      check: async () => { throw new Error('no network'); }, stage: async () => 'staged', checkTimeoutMs: 8000,
      timeout: p => p, onChange: () => undefined,
    });
    await settle();
    expect(thrown.state).toEqual({ kind: 'offline' });
  });

  it('tells the player when the app must be updated first, and goes on', async () => {
    const { run } = setup({ checks: [{ kind: 'needAppUpdate' }] });
    await settle();
    expect(run.state).toEqual({ kind: 'needAppUpdate' });
    run.skip();
    expect(await run.done).toEqual({ kind: 'skipped', version: null });
  });

  it('tells the player when this app cannot use the release, and puts that release off', async () => {
    const { run } = setup({ stage: async () => 'invalid' });
    await settle();
    run.download();
    await settle();
    expect(run.state).toEqual({ kind: 'invalid', version: '1.0.2' });
    run.skip();
    expect(await run.done).toEqual({ kind: 'skipped', version: '1.0.2' });
  });

  it.each<FirstCheck<Remote>>([{ kind: 'disabled' }, { kind: 'wrongPack' }, { kind: 'none' }, { kind: 'staged', version: '1.0.2' }])(
    'shows nothing and goes on when there is nothing to fetch ($kind)', async (found) => {
      const { run, kinds } = setup({ checks: [found] });
      expect(await run.done).toEqual({ kind: 'nothing' });
      expect(kinds()).toEqual([]);
    },
  );

  it('does not ask again for a release already put off in this session (the page was reloaded)', async () => {
    const states: FirstRunState[] = [];
    const run = startFirstRun<Remote>({
      check: async () => UPDATE, stage: async () => 'staged', checkTimeoutMs: 8000, timeout: p => p,
      onChange: s => states.push(s), putOff: version => version === '1.0.2',
    });
    expect(await run.done).toEqual({ kind: 'skipped', version: '1.0.2' });
    expect(states).toEqual([]);
  });

  it('does nothing more once it is over', async () => {
    const { run, stage, check } = setup({ checks: [UPDATE] });
    await settle();
    run.skip();
    await run.done;
    run.download();
    run.retry();
    await settle();
    expect(stage).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('ignores buttons that do not belong to the state it is in', async () => {
    const { run, stage } = setup();
    run.download();
    run.skip();
    run.stop();
    run.retry();
    expect(run.state).toEqual({ kind: 'checking' });
    await settle();
    run.retry();
    run.stop();
    expect(run.state.kind).toBe('ask');
    run.download();
    run.download();
    await settle();
    expect(stage).toHaveBeenCalledTimes(1);
  });
});
