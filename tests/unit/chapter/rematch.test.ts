// Vitest: a run fought again once its quest is done goes out as its rematch (src/core/rematch.ts,
// spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md §6, critique 30): huntRunId and
// the pack check validatePack runs (rematchProblems).
import { describe, expect, it } from 'vitest';
import { loadBasePack, validatePack } from '../../../src/core/content';
import { huntRunId, rematchProblems } from '../../../src/core/rematch';
import type { ContentPack, RunDef } from '../../../src/core/types';

/** 재개발 구역 (무진's hunt), its quest and its rematch, as data/base has them. */
const FIRST = 'ch1_mujin';
const AGAIN = 'ch1_mujin_rematch';

describe('huntRunId', () => {
  it('sends the run itself out when it has no rematch, even with its quest done', () => {
    // Arrange
    const pack = loadBasePack();
    const quest = pack.runs.ch1_hunt1.completesQuest!;

    // Act / Assert
    expect(pack.runs.ch1_hunt1.rematch).toBeUndefined();
    expect(huntRunId(pack, { questsDone: [quest] }, 'ch1_hunt1')).toBe('ch1_hunt1');
  });

  it('sends the first fight out while its quest is not done', () => {
    // Arrange
    const pack = loadBasePack();

    // Act / Assert: 폭주한 무진 is still the boss the first time.
    expect(pack.runs[FIRST].rematch).toBe(AGAIN);
    expect(huntRunId(pack, { questsDone: [] }, FIRST)).toBe(FIRST);
    expect(huntRunId(pack, { questsDone: ['q_ch1_hunt1'] }, FIRST)).toBe(FIRST);
  });

  it('sends the rematch out once the quest is done', () => {
    // Arrange
    const pack = loadBasePack();
    const quest = pack.runs[FIRST].completesQuest!;

    // Act / Assert
    expect(huntRunId(pack, { questsDone: [quest] }, FIRST)).toBe(AGAIN);
    // The rematch has none of its own: asked for it, it is itself.
    expect(huntRunId(pack, { questsDone: [quest] }, AGAIN)).toBe(AGAIN);
  });

  it('falls back to the run itself when the pack lacks the rematch, and keeps an unknown run id', () => {
    // Arrange: a pack whose rematch is gone (an R2 pack that dropped it), and a run the pack does not have.
    const pack = loadBasePack();
    const quest = pack.runs[FIRST].completesQuest!;
    delete (pack.runs as Record<string, RunDef>)[AGAIN];

    // Act / Assert
    expect(huntRunId(pack, { questsDone: [quest] }, FIRST)).toBe(FIRST);
    expect(huntRunId(pack, { questsDone: [quest] }, 'no_such_run')).toBe('no_such_run');
  });

  it('never swaps a run that completes no quest, whatever is done', () => {
    // Arrange
    const pack = loadBasePack();
    pack.runs.ch1_sauna = { ...pack.runs.ch1_sauna, completesQuest: undefined, rematch: AGAIN };

    // Act / Assert
    expect(huntRunId(pack, { questsDone: ['q_ch1_sauna', 'q_ch1_mujin'] }, 'ch1_sauna')).toBe('ch1_sauna');
  });
});

describe('rematchProblems', () => {
  /** The base pack with run `id` changed by `over`. */
  const withRun = (id: string, over: Partial<RunDef> & Record<string, unknown>): ContentPack => {
    const pack = loadBasePack();
    pack.runs[id] = { ...pack.runs[id], ...over } as RunDef;
    return pack;
  };

  it('finds nothing wrong in the base pack, whose 재개발 구역 names 재개발 구역 정리', () => {
    // Arrange
    const pack = loadBasePack();

    // Act / Assert
    expect(rematchProblems(pack)).toEqual([]);
    expect(validatePack(pack)).toEqual([]);
  });

  it('names a rematch the pack has no run for, and one that is not text', () => {
    // Act
    const unknown = rematchProblems(withRun(FIRST, { rematch: 'no_such_run' }));
    const number = rematchProblems(withRun(FIRST, { rematch: 3 as unknown as string }));

    // Assert
    expect(unknown).toEqual([`runs.${FIRST}.rematch: unknown run 'no_such_run'`]);
    expect(number).toEqual([`runs.${FIRST}.rematch: not text`]);
  });

  it('names a rematch run that has its own rematch (a chain, or the run itself)', () => {
    // Act
    const chain = rematchProblems(withRun(AGAIN, { rematch: FIRST }));
    const self = rematchProblems(withRun('ch1_hunt1', { rematch: 'ch1_hunt1' }));

    // Assert: 재개발 구역 정리 now has one, so 재개발 구역's rematch is wrong; its own names a run with next and a quest.
    expect(chain).toEqual([
      `runs.${FIRST}.rematch: run '${AGAIN}' has its own rematch`,
      `runs.${AGAIN}.rematch: the run completes no quest, so '${FIRST}' never goes out`,
      `runs.${AGAIN}.rematch: run '${FIRST}' has its own rematch`,
      `runs.${AGAIN}.rematch: run '${FIRST}' has its own next`,
      `runs.${AGAIN}.rematch: run '${FIRST}' has its own completesQuest`,
    ]);
    expect(self).toContain(`runs.ch1_hunt1.rematch: run 'ch1_hunt1' has its own rematch`);
  });

  it('names a rematch run with a next, an intro or a quest', () => {
    // Act
    const next = rematchProblems(withRun(AGAIN, { next: { scene: 'ch1_mujin_join' } }));
    const intro = rematchProblems(withRun(AGAIN, { intro: { scene: 'ch1_amp' } }));
    const quest = rematchProblems(withRun(AGAIN, { completesQuest: 'q_again' }));

    // Assert
    expect(next).toEqual([`runs.${FIRST}.rematch: run '${AGAIN}' has its own next`]);
    expect(intro).toEqual([`runs.${FIRST}.rematch: run '${AGAIN}' has its own intro`]);
    expect(quest).toEqual([`runs.${FIRST}.rematch: run '${AGAIN}' has its own completesQuest`]);
  });

  it('names a rematch on a run that completes no quest (huntRunId would never swap it)', () => {
    // Act
    const errs = rematchProblems(withRun('ch1_sauna', { completesQuest: undefined, rematch: AGAIN }));

    // Assert
    expect(errs).toEqual([`runs.ch1_sauna.rematch: the run completes no quest, so '${AGAIN}' never goes out`]);
  });

  it('is part of validatePack', () => {
    // Act
    const errs = validatePack(withRun(FIRST, { rematch: 'no_such_run' }));

    // Assert
    expect(errs).toEqual([`runs.${FIRST}.rematch: unknown run 'no_such_run'`]);
  });
});
