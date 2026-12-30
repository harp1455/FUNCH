// Vitest: the UI's behaviour knobs (text speed, auto wait, skip pace, danger hold, font wait) come from data/config.json.
import { describe, expect, it } from 'vitest';
import config from '../../../data/config.json';
import { defaultTuning, tuningFrom } from '../../../src/core/tuning';

describe('tuning: UI knobs', () => {
  it('reads each knob from the shipped config', () => {
    expect(defaultTuning.textSpeed).toBe(config.textSpeed.value);
    expect(defaultTuning.autoWaitBaseMs).toBe(config.autoWaitBaseMs.value);
    expect(defaultTuning.autoWaitPerCharMs).toBe(config.autoWaitPerCharMs.value);
    expect(defaultTuning.skipIntervalMs).toBe(config.skipIntervalMs.value);
    expect(defaultTuning.cgViewMs).toBe(config.cgViewMs.value);
    expect(defaultTuning.dangerHoldMs).toBe(config.dangerHoldMs.value);
    expect(defaultTuning.fontLoadTimeoutMs).toBe(config.fontLoadTimeoutMs.value);
    expect(defaultTuning.artLoadTimeoutMs).toBe(config.artLoadTimeoutMs.value);
  });

  it('keeps the approved 600 ms danger hold (docs/ui/ui-direction.md §3.2)', () => {
    expect(defaultTuning.dangerHoldMs).toBe(600);
  });

  it('takes a knob from a given config and falls back to the shipped value when it is missing', () => {
    const t = tuningFrom({ meta: { startChapter: 'ch1' }, textSpeed: { value: 12 } });
    expect(t.textSpeed).toBe(12);
    expect(t.dangerHoldMs).toBe(config.dangerHoldMs.value);
  });

  it('keeps every value inside its own min and max', () => {
    for (const k of ['textSpeed', 'autoWaitBaseMs', 'autoWaitPerCharMs', 'skipIntervalMs', 'dangerHoldMs', 'fontLoadTimeoutMs', 'artLoadTimeoutMs'] as const) {
      const e = config[k];
      expect(e.value, k).toBeGreaterThanOrEqual(e.min);
      expect(e.value, k).toBeLessThanOrEqual(e.max);
    }
  });
});

describe('tuning: season events and their clock', () => {
  it('reads the hub refresh, the claim toast and the clock store limits from the shipped config, within their ranges', () => {
    // Act
    const t = defaultTuning;

    // Assert
    expect(t.eventRefreshMs).toBe(config.eventRefreshMs.value);
    expect(t.eventToastMs).toBe(config.eventToastMs.value);
    expect(t.clockSaveDriftMs).toBe(config.clockSaveDriftMs.value);
    expect(t.clockSaveFloorMs).toBe(config.clockSaveFloorMs.value);
    for (const k of ['eventRefreshMs', 'eventToastMs', 'clockSaveDriftMs', 'clockSaveFloorMs'] as const) {
      expect(config[k].value, k).toBeGreaterThanOrEqual(config[k].min);
      expect(config[k].value, k).toBeLessThanOrEqual(config[k].max);
    }
  });

  it('refreshes the event hub once a minute as shipped (spec D5)', () => {
    expect(defaultTuning.eventRefreshMs).toBe(60_000);
  });
});

describe('tuning: the battle guides (spec 2026-12-26-battle-teaching §1, §3)', () => {
  it('reads the 막기 practice and the AUTO note from the shipped config, within their ranges', () => {
    // Act
    const t = defaultTuning;

    // Assert
    expect([t.blockPracticeSlow, t.blockPracticeRetries, t.guideToastMs]).toEqual([config.blockPracticeSlow.value, config.blockPracticeRetries.value, config.guideToastMs.value]);
    for (const k of ['blockPracticeSlow', 'blockPracticeRetries', 'guideToastMs'] as const) {
      expect(config[k].value, k).toBeGreaterThanOrEqual(config[k].min);
      expect(config[k].value, k).toBeLessThanOrEqual(config[k].max);
    }
  });

  it('slows the practice ring to half and lets it close once more as shipped', () => {
    expect([defaultTuning.blockPracticeSlow, defaultTuning.blockPracticeRetries]).toEqual([0.5, 1]);
  });
});

describe('tuning: the lost result\'s streak help (spec 2026-12-26-battle-teaching §5)', () => {
  it('reads lossHelpAt from the shipped config, a whole number within its range', () => {
    // Act
    const t = defaultTuning;

    // Assert
    expect(t.lossHelpAt).toBe(config.lossHelpAt.value);
    expect(Number.isInteger(t.lossHelpAt)).toBe(true);
    expect(config.lossHelpAt.value).toBeGreaterThanOrEqual(config.lossHelpAt.min);
    expect(config.lossHelpAt.value).toBeLessThanOrEqual(config.lossHelpAt.max);
    expect([config.lossHelpAt.min, config.lossHelpAt.max, config.lossHelpAt.step]).toEqual([1, 10, 1]);
  });

  it('helps after the same hunt was lost twice in a row as shipped', () => {
    expect(defaultTuning.lossHelpAt).toBe(2);
  });

  it('takes lossHelpAt from a given config and falls back to the shipped value', () => {
    // Act
    const given = tuningFrom({ meta: { startChapter: 'ch1' }, lossHelpAt: { value: 4 } });
    const missing = tuningFrom({ meta: { startChapter: 'ch1' } });

    // Assert
    expect([given.lossHelpAt, missing.lossHelpAt]).toEqual([4, config.lossHelpAt.value]);
  });
});

describe('tuning: battle pacing and hit effects', () => {
  it('reads the battle knobs from the shipped config', () => {
    expect(defaultTuning.battle).toEqual({
      fastScale: config.battleFastScale.value,
      turnGapMs: config.battleTurnGapMs.value,
      lowHpRatio: config.battleLowHpRatio.value,
      shakeMs: config.fxShakeMs.value,
      shakeCritMs: config.fxShakeCritMs.value,
      shakePx: config.fxShakePx.value,
      shakeCritPx: config.fxShakeCritPx.value,
      shakeSwings: config.fxShakeSwings.value,
      popupRise: config.fxPopupRise.value,
      popupTiltDeg: config.fxPopupTiltDeg.value,
      particleCount: config.fxParticleCount.value,
      particleLifeMs: config.fxParticleLifeMs.value,
      particleSpeed: config.fxParticleSpeed.value,
      lungePx: config.fxLungePx.value,
      chipLeadScale: config.fxChipLeadScale.value,
      windUpPx: config.fxWindUpPx.value,
      knockbackPx: config.fxKnockbackPx.value,
      koSinkPx: config.fxKoSinkPx.value,
      readyScale: config.fxReadyScale.value,
      punchScale: config.fxPunchScale.value,
      punchCritScale: config.fxPunchCritScale.value,
      tweenMaxLagMs: config.fxTweenMaxLagMs.value,
      tweenLagSkipMs: config.fxTweenLagSkipMs.value,
      hpGhostHoldMs: config.fxHpGhostHoldMs.value,
      hpCountSteps: config.fxHpCountSteps.value,
      flinchPx: config.fxFlinchPx.value,
      flinchSwings: config.fxFlinchSwings.value,
      boardOutPx: config.fxBoardOutPx.value,
      boardInPx: config.fxBoardInPx.value,
      turnPulseScale: config.fxTurnPulseScale.value,
      badgeInScale: config.fxBadgeInScale.value,
      numberPunchScale: config.fxNumberPunchScale.value,
      buildBudgetMs: config.fxBuildBudgetMs.value,
      cutinShakeMs: config.fxCutinShakeMs.value,
      cutinShakePx: config.fxCutinShakePx.value,
      cutinPunchScale: config.fxCutinPunchScale.value,
      cutinDim: config.fxCutinDim.value,
      splitMs: config.fxHitSplitMs.value,
      breakHoldMs: config.fxBreakHoldMs.value,
      rallyCutMs: config.fxRallyCutMs.value,
      rallyStepMs: config.fxRallyStepMs.value,
      wordRise: config.fxWordRise.value,
      wordPunch: config.fxWordPunch.value,
      embers: config.fxEmbers.value,
      breathScale: config.fxBreathScale.value,
      gatherScale: config.fxGatherScale.value,
      ringScale: config.fxRingScale.value,
    });
  });

  it('keeps the 2x speed at 2 (docs/ui/ui-direction.md §3.8: every battle effect at half time)', () => {
    expect(defaultTuning.battle.fastScale).toBe(2);
  });

  it('keeps every battle knob inside its own min and max', () => {
    for (const k of ['battleFastScale', 'battleTurnGapMs', 'battleLowHpRatio', 'fxShakeMs', 'fxShakeCritMs', 'fxShakePx', 'fxShakeCritPx',
      'fxShakeSwings', 'fxPopupRise', 'fxPopupTiltDeg', 'fxParticleCount', 'fxParticleLifeMs', 'fxParticleSpeed', 'fxLungePx',
      'fxChipLeadScale', 'fxWindUpPx', 'fxKnockbackPx', 'fxKoSinkPx', 'fxReadyScale', 'fxPunchScale', 'fxPunchCritScale',
      'fxTweenMaxLagMs', 'fxTweenLagSkipMs', 'fxHpGhostHoldMs', 'fxHpCountSteps', 'fxFlinchPx', 'fxFlinchSwings', 'fxBoardOutPx',
      'fxBoardInPx', 'fxTurnPulseScale', 'fxBadgeInScale', 'fxNumberPunchScale', 'fxBuildBudgetMs',
      'fxCutinShakeMs', 'fxCutinShakePx', 'fxCutinPunchScale', 'fxCutinDim', 'fxHitSplitMs', 'fxBreakHoldMs', 'fxRallyCutMs', 'fxRallyStepMs',
      'fxWordRise', 'fxWordPunch', 'fxEmbers', 'fxBreathScale', 'fxGatherScale', 'fxRingScale'] as const) {
      const e = config[k];
      expect(e.value, k).toBeGreaterThanOrEqual(e.min);
      expect(e.value, k).toBeLessThanOrEqual(e.max);
    }
  });

  it('falls back to the shipped battle knobs when a config omits them', () => {
    const t = tuningFrom({ meta: { startChapter: 'ch1' }, fxShakeMs: { value: 1 } });
    expect(t.battle.shakeMs).toBe(1);
    expect(t.battle.popupRise).toBe(config.fxPopupRise.value);
  });
});

describe('tuning: the ultimate gauge (spec battle-ultimate §1)', () => {
  it('reads the gauge knobs from the shipped config: 100 to fill, 12 an action, 38 a hit taken, AUTO uses it (retuned with tools/balance: spec 2026-12-26-battle-teaching §6)', () => {
    expect(defaultTuning.ultMax).toBe(config.ultMax.value);
    expect(defaultTuning.ultGainAct).toBe(config.ultGainAct.value);
    expect(defaultTuning.ultGainHit).toBe(config.ultGainHit.value);
    expect(defaultTuning.ultAuto).toBe(config.ultAuto.value === 1);
    expect([config.ultMax.value, config.ultGainAct.value, config.ultGainHit.value, config.ultAuto.value]).toEqual([100, 12, 38, 1]);
  });

  it('keeps every gauge knob inside its own min and max', () => {
    for (const k of ['ultMax', 'ultGainAct', 'ultGainHit', 'ultAuto'] as const) {
      const e = config[k];
      expect(e.value, k).toBeGreaterThanOrEqual(e.min);
      expect(e.value, k).toBeLessThanOrEqual(e.max);
    }
  });

  it('turns ultAuto off at 0 and falls back to the shipped knobs when a config omits them', () => {
    const t = tuningFrom({ meta: { startChapter: 'ch1' }, ultAuto: { value: 0 } });
    expect(t.ultAuto).toBe(false);
    expect(t.ultMax).toBe(config.ultMax.value);
  });
});

describe('tuning: sound (통합 할 일 13)', () => {
  it('reads the volumes, the fades, the keeping limits and the effect limits from the shipped config, within their ranges', () => {
    // Act
    const t = defaultTuning;

    // Assert
    expect(t.sound).toEqual({
      volume: config.volume.value, volumeLow: config.volumeLow.value, musicVolume: config.musicVolume.value, sfxVolume: config.sfxVolume.value,
      musicFadeMs: config.musicFadeMs.value, musicCacheMb: config.musicCacheMb.value, sfxCacheMb: config.sfxCacheMb.value,
      sfxMaxKb: config.sfxMaxKb.value, sfxGapMs: config.sfxGapMs.value, sfxVoices: config.sfxVoices.value, sfxCutMs: config.sfxCutMs.value,
    });
    expect(t.bigFileBytes).toBe(config.bigFileKb.value * 1024);
    for (const k of ['volume', 'volumeLow', 'musicVolume', 'sfxVolume', 'musicFadeMs', 'musicCacheMb', 'sfxCacheMb', 'sfxMaxKb', 'sfxGapMs', 'sfxVoices', 'sfxCutMs', 'bigFileKb'] as const) {
      expect(config[k].value, k).toBeGreaterThanOrEqual(config[k].min);
      expect(config[k].value, k).toBeLessThanOrEqual(config[k].max);
    }
  });

  it('plays 작게 quieter than 보통', () => {
    expect(defaultTuning.sound.volumeLow).toBeLessThan(defaultTuning.sound.volume);
  });
});
