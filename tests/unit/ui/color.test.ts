// Vitest: colour math for the pressed (+12% brightness) and disabled (saturation 0) button states, doc §3.2.
import { describe, expect, it } from 'vitest';
import { brighten, desaturate, hexToInt, mix, rgba } from '../../../src/ui/color';

describe('hexToInt', () => {
  it('turns #RRGGBB into the number Phaser draws with', () => {
    expect(hexToInt('#E2552B')).toBe(0xe2552b);
    expect(hexToInt('#000000')).toBe(0);
  });
});

describe('brighten', () => {
  it('multiplies each channel like CSS brightness(), clamped at 255', () => {
    expect(brighten('#646464', 0.12)).toBe('#707070'); // 100 * 1.12 = 112
    expect(brighten('#F0F0F0', 0.12)).toBe('#FFFFFF');
    expect(brighten('#123456', 0)).toBe('#123456');
  });
});

describe('desaturate', () => {
  it('gives a grey of the same luminance (CSS saturate(0) weights)', () => {
    const g = desaturate('#E2552B');
    expect(g.slice(1, 3)).toBe(g.slice(3, 5));
    expect(g.slice(3, 5)).toBe(g.slice(5, 7));
    // 0.2126*226 + 0.7152*85 + 0.0722*43 = 111.9
    expect(parseInt(g.slice(1, 3), 16)).toBe(112);
  });

  it('leaves a grey unchanged', () => {
    expect(desaturate('#808080')).toBe('#808080');
  });
});

describe('mix', () => {
  it('blends two colours by t', () => {
    expect(mix('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(mix('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(mix('#000000', '#C8C8C8', 0.5)).toBe('#646464');
  });
});

describe('rgba', () => {
  it('writes #RRGGBB with an alpha as a CSS colour for a 2D canvas', () => {
    expect(rgba('#0F0D0B', 0.82)).toBe('rgba(15,13,11,0.82)');
    expect(rgba('#FFFFFF', 0)).toBe('rgba(255,255,255,0)');
  });
});
