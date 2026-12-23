// Vitest: the release's rules.json for the ranking server (src/core/distribution.ts releaseRules,
// spec 2026-12-23-seasons-ranking-board §5.2) and the empty pack's events.
import { describe, expect, it } from 'vitest';
import { packProblems } from '../../../src/core/boot';
import { RULES_FILE, buildRelease, emptyPack, releaseRules } from '../../../src/core/distribution';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

const RELEASE = { packId: 'adult', version: '1.0.42' };

describe('emptyPack', () => {
  it('has no events, and the game boots with it', () => {
    const pack = emptyPack('adult', '1.0.4');
    expect(pack.events).toEqual({});
    expect(packProblems(loadTestPack(), pack)).toEqual([]);
  });
});

describe('releaseRules', () => {
  it('keeps the battle data and the events under the release\'s id and version, and no story', () => {
    // Arrange
    const season = loadSeasonPack();

    // Act
    const rules = releaseRules(season, RELEASE);

    // Assert
    expect(Object.keys(rules)).toEqual(['id', 'version', 'characters', 'skills', 'enemies', 'augments', 'runs', 'upgrades', 'events']);
    expect(rules).toMatchObject({ id: 'adult', version: '1.0.42' });
    expect(rules.characters).toEqual(season.characters);
    expect(rules.runs).toEqual(season.runs);
    expect(rules.events).toEqual(season.events);
    expect(JSON.stringify(rules)).not.toContain('송년회 준비, 같이 할래?');
  });

  it('gives empty collections and no events for a pack that lacks them', () => {
    const rules = releaseRules({ id: 'x', version: '0' } as never, RELEASE);
    expect(rules).toEqual({ id: 'adult', version: '1.0.42', characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, upgrades: [], events: {} });
  });

  it('is a copy: changing it leaves the pack as it was', () => {
    const season = loadSeasonPack();
    const rules = releaseRules(season, RELEASE);
    rules.events.winter.title = '바뀜';
    rules.characters.minho.base.hp = 1;
    expect(season.events!.winter.title).toBe('겨울 지부 송년회');
    expect(season.characters.minho.base.hp).toBe(95);
  });

  it('is never in a release\'s manifest, so the game never downloads it', async () => {
    const pack = new TextEncoder().encode(JSON.stringify(loadSeasonPack()));
    const r = await buildRelease({ packId: 'adult', version: '1.0.42', minAppVersion: '0.1.0', upload: [{ name: 'pack.json', data: pack }] });
    expect(r.manifest.files.map((f) => f.path)).not.toContain(RULES_FILE);
  });
});
