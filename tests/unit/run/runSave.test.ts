// Vitest: the hunt in progress kept in the save (통합 할 일 10, critique 12; spec
// 2026-12-28-phone-continuity-design §4): it loads back as it was, a broken or unplayable one is left
// out without making the save unreadable, settling the run takes it out in the same write, and 그만두기
// ends it lost.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { newProgress, PROGRESS_VERSION, type Progress } from '../../../src/core/progress';
import { abandonRun, finishRun, onBattleEnd, pickAugment, startRun, type RunState } from '../../../src/core/run';
import { savedRun, withRun, type SavedRun } from '../../../src/core/runSave';
import { makeRng } from '../../../src/core/rng';
import { effectiveStats } from '../../../src/core/stats';
import { loadSave, serialize, type KeyValueStore } from '../../../src/core/save';
import { defaultTuning } from '../../../src/core/tuning';
import type { ContentPack, EventDef } from '../../../src/core/types';

const pack = loadBasePack();
const RUN = 'ch1_hunt1';
const PARTY = ['taeho', 'ijun'];

/** The base pack's first hunt past its opening pick, standing at battle `index` (0-based). */
const runAt = (index: number): RunState => {
  const rs = startRun(RUN, PARTY, pack, makeRng(1), defaultTuning);
  const picked = pickAugment(rs, rs.offer[0], pack);
  return { ...picked, index, partyHp: { taeho: 120, ijun: 0 }, partyUlt: { taeho: 2 }, fought: index, fatigue: { taeho: 3 } };
};
/** A saved run of `rs` with AUTO on, some damage dealt and the hub it goes back to. */
const saved = (rs: RunState): SavedRun => ({ rs, auto: true, fast: false, dealt: { taeho: 340, ijun: 12 } });
/** A progress keeping `run` exactly as given (a broken one too). */
const keeping = (run: unknown): Progress => ({ ...newProgress(pack), run });

/** Map-backed in-memory store holding `text` as the save. */
function storeWith(text: string): KeyValueStore {
  const data = new Map([['funch.save', text]]);
  return { async get(k) { return data.get(k) ?? null; }, async set(k, v) { data.set(k, v); } };
}

describe('the hunt in progress in the save', () => {
  it('loads back as it was kept, without a save version change', async () => {
    // Arrange
    const run = saved(runAt(1));
    const p = withRun(newProgress(pack), run);

    // Act
    const { progress, recovered } = await loadSave(storeWith(serialize(p)), pack);

    // Assert
    expect(PROGRESS_VERSION).toBe(4);
    expect(recovered).toBe(false);
    expect(savedRun(progress, pack, defaultTuning)).toStrictEqual(run);
  });

  it('a new game keeps none, and withRun null takes a kept one out', () => {
    const p = withRun(newProgress(pack), saved(runAt(0)));
    expect(savedRun(newProgress(pack), pack)).toBeNull();
    expect('run' in withRun(p, null)).toBe(false);
  });

  it('a broken run is left out and the save still loads', async () => {
    // Arrange: the run field of the wrong kind, as a later build or a bad write could leave it.
    const text = serialize(keeping({ rs: 'battle 2', auto: 'yes' }));

    // Act
    const { progress, recovered } = await loadSave(storeWith(text), pack);

    // Assert
    expect(recovered).toBe(false);
    expect(progress.party.length).toBeGreaterThan(0);
    expect(savedRun(progress, pack)).toBeNull();
  });

  it('a run this pack cannot play is left out', () => {
    const rs = runAt(1);
    const cases: unknown[] = [
      { ...saved(rs), rs: { ...rs, runId: 'gone_hunt' } },
      { ...saved(rs), rs: { ...rs, party: ['taeho', 'nobody'] } },
      { ...saved(rs), rs: { ...rs, augments: ['gone_aug'] } },
      { ...saved(rs), rs: { ...rs, index: 3 } }, // ch1_hunt1 has 3 battles
      { ...saved(rs), rs: { ...rs, party: [] } },
      { ...saved(rs), rs: { ...rs, party: ['taeho', 'taeho'] } },
      { ...saved(rs), rs: { ...rs, status: 'paused' } },
      { ...saved(rs), rs: { ...rs, mods: { luck: 2 } } },
      { ...saved(rs), rs: { ...rs, partyHp: { taeho: 'full' } } },
      { ...saved(rs), rs: { ...rs, status: 'pick', offer: [] } },
    ];
    for (const run of cases) expect(savedRun(keeping(run), pack, defaultTuning)).toBeNull();
  });

  it('leaves out wrong optional fields and records of characters not in the party', () => {
    // Arrange
    const rs = runAt(1);
    const run = {
      ...saved(rs), auto: 'on', dealt: { taeho: 5, mujin: 99 },
      rs: { ...rs, fought: -1, tally: { rounds: 2 }, rerolls: 1.5, partyHp: { taeho: 50, mujin: 10 }, offer: ['chest_up'] },
    };

    // Act
    const got = savedRun(keeping(run), pack, defaultTuning)!;

    // Assert
    expect(got.auto).toBe(false);
    expect(got.dealt).toStrictEqual({ taeho: 5 });
    expect(got.rs.partyHp).toStrictEqual({ taeho: 50 });
    expect(got.rs.offer).toStrictEqual([]); // only a pick holds an offer
    expect(got.rs).not.toHaveProperty('fought');
    expect(got.rs).not.toHaveProperty('tally');
    expect(got.rs).not.toHaveProperty('rerolls');
  });

  it('brings a carried hp above the member\'s max now down to it', () => {
    // Arrange: taeho left at more hp than his max is now (a build lowered it since).
    const p = newProgress(pack);
    const rs = runAt(1);
    const max = effectiveStats('taeho', p, pack, rs.mods, defaultTuning).hp;
    const run = saved({ ...rs, partyHp: { taeho: max + 20, ijun: 0 } });

    // Act
    const got = savedRun({ ...p, run }, pack, defaultTuning)!;

    // Assert
    expect(got.rs.partyHp).toStrictEqual({ taeho: max, ijun: 0 });
  });

  it('keeps the event hub the run goes back to only when the pack has that event', () => {
    const withEvent: ContentPack = { ...pack, events: { winter: {} as EventDef } };
    const run = { ...saved(runAt(1)), back: { eventId: 'winter' } };
    expect(savedRun(keeping(run), withEvent)?.back).toStrictEqual({ eventId: 'winter' });
    expect(savedRun(keeping(run), pack)).not.toHaveProperty('back');
  });

  it('never pays a win before the last battle or with a contradictory count', () => {
    const restore = (index: number, fought: number) =>
      savedRun(keeping(saved({ ...runAt(index), fought, status: 'won' })), pack);
    expect(restore(0, 0)).toBeNull();
    expect(restore(0, 3)).toBeNull();
    expect(restore(2, 2)).toBeNull();
    expect(restore(2, 3)?.rs.status).toBe('won');
  });

  it('settling the run takes it out in the write that pays it, also when it pays nothing', () => {
    // Arrange
    const won: RunState = { ...runAt(2), status: 'won' };
    const givenUp: RunState = { ...startRun(RUN, PARTY, pack, makeRng(1), defaultTuning), status: 'lost', fought: 0 };

    // Act
    const paid = finishRun(won, withRun(newProgress(pack), saved(won)), pack, defaultTuning);
    const unpaid = finishRun(givenUp, withRun(newProgress(pack), saved(givenUp)), pack, defaultTuning);

    // Assert
    expect('run' in paid).toBe(false);
    expect(paid.currency).toBeGreaterThan(newProgress(pack).currency);
    expect('run' in unpaid).toBe(false);
  });

  it('그만두기 ends a run between battles or at its pick lost, and leaves a finished one', () => {
    const between = runAt(1);
    const atPick: RunState = { ...between, offer: ['chest_up', 'arm_up'], status: 'pick' };
    const finished = onBattleEnd(runAt(2), 'lose', {}, pack, makeRng(1));
    expect(abandonRun(between)).toMatchObject({ status: 'lost', index: 1 });
    expect(abandonRun(atPick)).toMatchObject({ status: 'lost', offer: [] });
    expect(abandonRun(finished)).toBe(finished);
  });
});
