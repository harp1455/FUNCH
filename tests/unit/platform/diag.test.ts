// Vitest: the device experiments the diagnostics panel keeps (MSAA, frame cap; perf review).
import { describe, expect, it } from 'vitest';
import { CAP_CHOICES, isDefaultDiag, parseDiag } from '../../../src/platform/diag';
import { settingsText } from '../../../src/platform/diagPanel';

const defaults = { msaa: true, cap: 60 };

describe('parseDiag', () => {
  it('is the defaults when nothing is kept or the text is not JSON', () => {
    expect(parseDiag(null, defaults)).toEqual(defaults);
    expect(parseDiag('{oops', defaults)).toEqual(defaults);
    expect(parseDiag('[1]', defaults)).toEqual(defaults);
  });

  it('reads a kept MSAA switch and frame cap', () => {
    expect(parseDiag('{"msaa":false,"cap":30}', defaults)).toEqual({ msaa: false, cap: 30 });
    expect(parseDiag('{"cap":0}', defaults)).toEqual({ msaa: true, cap: 0 });
  });

  it('keeps the default for a value of the wrong type or a cap the panel does not offer', () => {
    expect(parseDiag('{"msaa":"no","cap":45}', defaults)).toEqual(defaults);
    expect(parseDiag('{"cap":"30"}', defaults)).toEqual(defaults);
  });

  it('offers the shipped cap, 30 and none', () => {
    expect(CAP_CHOICES).toEqual([60, 30, 0]);
  });

  it('knows the defaults, and says the settings in one line', () => {
    expect(isDefaultDiag({ msaa: true, cap: 60 }, defaults)).toBe(true);
    expect(isDefaultDiag({ msaa: false, cap: 60 }, defaults)).toBe(false);
    expect(settingsText({ msaa: false, cap: 0 })).toBe('MSAA 끔 · 제한 없음');
    expect(settingsText({ msaa: true, cap: 60 })).toBe('MSAA 켬 · 제한 60');
  });
});
