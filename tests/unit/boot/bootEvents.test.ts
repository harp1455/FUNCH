// Vitest: booting with a season pack (spec 2026-12-23-seasons-ranking-board §2.1). A season event
// that fails its checks is left out with a warning and the rest of the installed pack is used;
// packProblems keeps judging only what it judged before, so a bad event never blocks a download.
import { describe, expect, it } from 'vitest';
import { loadContent, packProblems } from '../../../src/core/boot';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';
import type { ContentPack } from '../../../src/core/types';

function collect(): { warn: (...args: unknown[]) => void; calls: unknown[][] } {
  const calls: unknown[][] = [];
  return { calls, warn: (...args) => calls.push(args) };
}

/** The season pack with a second event whose close comes before its open. */
function withBrokenEvent(): ContentPack {
  const season = loadSeasonPack();
  season.events!.broken = { ...structuredClone(season.events!.winter), id: 'broken', closes: '2026-01-01T05:00:00+09:00' };
  return season;
}

describe('loadContent with season events', () => {
  it('boots with every good event of the installed pack, and says nothing', async () => {
    // Arrange
    const log = collect();

    // Act
    const pack = await loadContent({ base: loadTestPack(), loadInstalled: async () => loadSeasonPack(), timeoutMs: 1000, warn: log.warn });

    // Assert
    expect(Object.keys(pack.events!)).toEqual(['winter']);
    expect(pack.characters.minho).toBeDefined();
    expect(log.calls).toEqual([]);
  });

  it('leaves out only a bad event, with one warning naming it, and keeps the rest of the pack', async () => {
    // Arrange
    const log = collect();

    // Act
    const pack = await loadContent({ base: loadTestPack(), loadInstalled: async () => withBrokenEvent(), timeoutMs: 1000, warn: log.warn });

    // Assert
    expect(Object.keys(pack.events!)).toEqual(['winter']);
    expect(pack.id).toBe('adult');
    expect(pack.scenes.winter_story_1).toBeDefined();
    expect(log.calls).toHaveLength(1);
    expect(JSON.stringify(log.calls[0])).toContain('events.broken.closes: not after opens');
  });

  it('checks the ranking level against the tuning it is given', async () => {
    const log = collect();
    const pack = await loadContent({ base: loadTestPack(), loadInstalled: async () => loadSeasonPack(), timeoutMs: 1000, warn: log.warn, tuning: { levelMax: 5 } });
    expect(pack.events).toEqual({});
    expect(JSON.stringify(log.calls[0])).toContain('events.winter.ranking.level: not a whole number 1 to 5');
  });

  it('merges a pack without events as before: no events key and no warning', async () => {
    const log = collect();
    const installed = loadSeasonPack();
    delete installed.events;
    const pack = await loadContent({ base: loadTestPack(), loadInstalled: async () => installed, timeoutMs: 1000, warn: log.warn });
    expect('events' in pack).toBe(false);
    expect(log.calls).toEqual([]);
  });
});

describe('packProblems with season events', () => {
  it('does not count a bad event, so the download is still installed', () => {
    expect(packProblems(loadTestPack(), withBrokenEvent())).toEqual([]);
  });

  it('still counts a problem outside the events', () => {
    const season = withBrokenEvent();
    season.scenes.winter_story_1.script = 'absent';
    expect(packProblems(loadTestPack(), season)).toEqual(["scenes.winter_story_1.script: unknown script 'absent'"]);
  });
});
