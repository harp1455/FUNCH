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
    expect(defaultTuning.dangerHoldMs).toBe(config.dangerHoldMs.value);
    expect(defaultTuning.fontLoadTimeoutMs).toBe(config.fontLoadTimeoutMs.value);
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
    for (const k of ['textSpeed', 'autoWaitBaseMs', 'autoWaitPerCharMs', 'skipIntervalMs', 'dangerHoldMs', 'fontLoadTimeoutMs'] as const) {
      const e = config[k];
      expect(e.value, k).toBeGreaterThanOrEqual(e.min);
      expect(e.value, k).toBeLessThanOrEqual(e.max);
    }
  });
});

describe('tuning: battle pacing and hit effects', () => {
  it('reads the battle knobs from the shipped config', () => {
    expect(defaultTuning.battle).toEqual({
      fastScale: config.battleFastScale.value,
      turnGapMs: config.battleTurnGapMs.value,
      lowHpRatio: config.battleLowHpRatio.value,
      shakeMs: config.fxShakeMs.value,
      shakeIntensity: config.fxShakeIntensity.value,
      popupRise: config.fxPopupRise.value,
      popupTiltDeg: config.fxPopupTiltDeg.value,
      particleCount: config.fxParticleCount.value,
      particleLifeMs: config.fxParticleLifeMs.value,
      particleSpeed: config.fxParticleSpeed.value,
      lungePx: config.fxLungePx.value,
      chipLeadScale: config.fxChipLeadScale.value,
    });
  });

  it('keeps the 2x speed at 2 (docs/ui/ui-direction.md §3.8: every battle effect at half time)', () => {
    expect(defaultTuning.battle.fastScale).toBe(2);
  });

  it('keeps every battle knob inside its own min and max', () => {
    for (const k of ['battleFastScale', 'battleTurnGapMs', 'battleLowHpRatio', 'fxShakeMs', 'fxShakeIntensity', 'fxPopupRise',
      'fxPopupTiltDeg', 'fxParticleCount', 'fxParticleLifeMs', 'fxParticleSpeed', 'fxLungePx', 'fxChipLeadScale'] as const) {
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
