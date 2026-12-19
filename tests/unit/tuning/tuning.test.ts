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
