// Vitest: the blank, player-named protagonist (R24) and the lobby's care action.
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { loadTestPack } from '../fixtures/pack';
import { addAffection, newProgress, normalizePlayerName } from '../../../src/core/progress';
import { defaultTuning } from '../../../src/core/tuning';

const pack = loadTestPack();

describe('newProgress: player name', () => {
  it('starts with no name, so the title asks for one', () => {
    expect(newProgress(pack).playerName).toBe('');
  });
});

describe('normalizePlayerName', () => {
  it('trims and accepts a name up to the limit (UTF-16 length)', () => {
    expect(normalizePlayerName('  한결 ', 8)).toBe('한결');
    expect(normalizePlayerName('가나다라마바사아', 8)).toBe('가나다라마바사아');
  });

  it('rejects an empty or blank name', () => {
    expect(normalizePlayerName('', 8)).toBeNull();
    expect(normalizePlayerName('   ', 8)).toBeNull();
  });

  it('rejects a name longer than the limit after trimming', () => {
    expect(normalizePlayerName('가나다라마바사아자', 8)).toBeNull();
    expect(normalizePlayerName(' 가나다라마바사아 ', 8)).toBe('가나다라마바사아');
  });

  it('counts UTF-16 code units: a surrogate pair is 2', () => {
    expect(normalizePlayerName('\u{1F600}가', 2)).toBeNull();
    expect(normalizePlayerName('\u{1F600}가', 3)).toBe('\u{1F600}가');
  });
});

describe('addAffection', () => {
  it('adds the delta to one character without mutating the input', () => {
    const p = newProgress(pack);
    const next = addAffection(p, 'kai', 5);
    expect(next.affection.kai).toBe(5);
    expect(p.affection.kai).toBe(0);
    expect(next.affection.ren).toBe(p.affection.ren);
  });

  it('starts a missing entry from 0', () => {
    const p = { ...newProgress(pack), affection: {} };
    expect(addAffection(p, 'kai', 3).affection.kai).toBe(3);
  });
});

describe('tuning: lobby and name knobs', () => {
  it('reads the care, fatigue, playerNameMax and packLoadTimeoutMs knobs from the shipped config', () => {
    expect(defaultTuning.playerNameMax).toBe(config.playerNameMax.value);
    expect(defaultTuning.packLoadTimeoutMs).toBe(config.packLoadTimeoutMs.value);
    expect(defaultTuning.overheatAt).toBe(config.overheatAt.value);
    expect(defaultTuning.careMax).toBe(config.careMax.value);
    expect(defaultTuning.overheatAffection).toBe(config.overheatAffection.value);
    expect([defaultTuning.fatigueBattle, defaultTuning.fatigueUlt, defaultTuning.fatigueKo])
      .toEqual([config.fatigueBattle.value, config.fatigueUlt.value, config.fatigueKo.value]);
    expect(defaultTuning.heatWarm).toBe(config.heatWarm.value);
    for (const k of ['playerNameMax', 'packLoadTimeoutMs', 'overheatAt', 'fatigueBattle', 'fatigueUlt', 'fatigueKo', 'heatWarm', 'careMax', 'overheatAffection'] as const) {
      expect(config[k].value, k).toBeGreaterThanOrEqual(config[k].min);
      expect(config[k].value, k).toBeLessThanOrEqual(config[k].max);
    }
  });

  it('reads the update check intervals from the shipped config, within their ranges', () => {
    expect(defaultTuning.contentCheckMs).toBe(config.contentCheckMs.value);
    expect(defaultTuning.appCheckMs).toBe(config.appCheckMs.value);
    expect(defaultTuning.resumeCheckGapMs).toBe(config.resumeCheckGapMs.value);
    for (const k of ['contentCheckMs', 'appCheckMs', 'resumeCheckGapMs'] as const) {
      expect(config[k].value, k).toBeGreaterThanOrEqual(config[k].min);
      expect(config[k].value, k).toBeLessThanOrEqual(config[k].max);
    }
  });

  it('reads the story picture waits and the content download knobs from the shipped config, within their ranges', () => {
    for (const k of ['storyArtTimeoutMs', 'storyArtRetryMs', 'storyArtMarkMs', 'contentAskBytes', 'contentFirstCheckMs', 'contentParallel'] as const) {
      expect(defaultTuning[k], k).toBe(config[k].value);
      expect(config[k].value, k).toBeGreaterThanOrEqual(config[k].min);
      expect(config[k].value, k).toBeLessThanOrEqual(config[k].max);
    }
  });

  it('keeps the honorific and the installed pack id as config meta text', () => {
    expect(config.meta.playerTitle).toBe('담당관');
    expect(config.meta.contentPackId).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});
