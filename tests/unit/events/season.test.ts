// Vitest: a season pack as a season release brings it (tests/unit/fixtures/season) passes the
// pack checks every build already has, so an APK without season events still takes the pack
// (spec 2026-12-23-seasons-ranking-board §2.1): events, a limited character joined by a flag
// that an event scene sets, and event scenes and a run that no chapter lists.
import { describe, expect, it } from 'vitest';
import { packProblems } from '../../../src/core/boot';
import { validatePack } from '../../../src/core/content';
import { dropBadEvents } from '../../../src/core/events';
import { mergePacks } from '../../../src/core/packMerge';
import { completeScene, joinedIds, newProgress, withJoined } from '../../../src/core/progress';
import { defaultTuning } from '../../../src/core/tuning';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

describe('a season pack over a build\'s base pack', () => {
  it('has the shape a season release has: no chapter lists its scenes or its run', () => {
    // Arrange
    const season = loadSeasonPack();
    const merged = mergePacks([loadTestPack(), season]);

    // Act
    const chapterRefs = Object.values(merged.chapters).flatMap((c) => c.nodes.map((n) => n.ref));

    // Assert
    expect(Object.keys(season.events!)).toEqual(['winter']);
    for (const id of [...Object.keys(season.scenes), ...Object.keys(season.runs)]) expect(chapterRefs).not.toContain(id);
    expect(season.characters.minho.joins).toEqual([{ kind: 'flag', id: 'join_minho' }]);
    expect(season.scenes.winter_story_1.onComplete.setFlags).toContain('join_minho');
  });

  it('passes the pack checks without the event checks, so an older build installs it', () => {
    // Act
    const problems = packProblems(loadTestPack(), loadSeasonPack());

    // Assert
    expect(problems).toEqual([]);
    expect(validatePack(mergePacks([loadTestPack(), loadSeasonPack()]))).toEqual([]);
  });

  it('keeps its event through this build\'s event checks', () => {
    const { pack, warnings } = dropBadEvents(mergePacks([loadTestPack(), loadSeasonPack()]), defaultTuning);
    expect(warnings).toEqual([]);
    expect(Object.keys(pack.events!)).toEqual(['winter']);
  });

  it('lets the limited character join only once the event scene that sets his flag is seen', () => {
    // Arrange
    const pack = mergePacks([loadTestPack(), loadSeasonPack()]);
    const start = newProgress(pack);

    // Act
    const after = withJoined(completeScene(start, pack.scenes.winter_story_1), pack);

    // Assert
    expect(joinedIds(pack, start)).not.toContain('minho');
    expect(start.roster).not.toContain('minho');
    expect(after.roster).toContain('minho');
  });
});
