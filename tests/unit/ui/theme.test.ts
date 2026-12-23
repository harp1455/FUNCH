// Vitest: data/theme.json is validated on load; a broken theme fails loudly instead of drawing wrong.
import { describe, expect, it } from 'vitest';
import { COLOR_TOKENS, MOTION_TOKENS, SHAPE_TOKENS, TEXT_STYLES, loadTheme, parseTheme } from '../../../src/ui/theme';

/** A raw theme object: a deep copy of the shipped theme with `edit` applied. */
function rawWith(edit: (t: Record<string, any>) => void): unknown {
  const t = structuredClone(loadTheme()) as unknown as Record<string, any>;
  edit(t);
  return t;
}

describe('loadTheme', () => {
  it('accepts the shipped theme', () => {
    const t = loadTheme();
    for (const k of COLOR_TOKENS) expect(t.colors[k]).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(t.fonts.display.length).toBeGreaterThan(0);
    expect(t.fonts.body.length).toBeGreaterThan(0);
    expect(t.fonts.number.length).toBeGreaterThan(0);
    expect(t.sizes.buttonH).toBeGreaterThan(0);
    for (const k of TEXT_STYLES) expect(t.text[k].size).toBeGreaterThan(0);
    for (const k of MOTION_TOKENS) expect(t.motion[k].ms).toBeGreaterThan(0);
    for (const k of SHAPE_TOKENS) expect(t.shape[k]).toBeGreaterThanOrEqual(0);
  });

  it('keeps the doc §3.2 button sizes: blade 480x104, tag 280x88, notch 248x64, touch 88', () => {
    const { sizes } = loadTheme();
    expect([sizes.primaryW, sizes.buttonH]).toEqual([480, 104]);
    expect([sizes.secondaryW, sizes.secondaryH]).toEqual([280, 88]);
    expect([sizes.dangerW, sizes.dangerH]).toEqual([248, 64]);
    expect(sizes.touchMin).toBe(88);
    expect([sizes.plateW, sizes.plateH]).toEqual([88, 64]);
  });

  it('makes the dialogue window lighter while a CG is up, so the picture shows through (ui-direction §3.11)', () => {
    const { shape } = loadTheme();
    expect(shape.cgVeilAlpha).toBeLessThan(shape.dialogueAlpha);
    expect(shape.cgVeilAlpha).toBeGreaterThan(0);
    expect(shape.cgSurroundDim).toBeLessThanOrEqual(1);
  });

  it('gives a fresh object each call, so a caller cannot change the shared theme', () => {
    const a = loadTheme();
    a.colors.accent = '#000000';
    expect(loadTheme().colors.accent).not.toBe('#000000');
  });
});

describe('parseTheme', () => {
  it('throws naming a missing colour token', () => {
    expect(() => parseTheme(rawWith((t) => { delete t.colors.accent2; }))).toThrow('colors.accent2');
  });

  it('throws naming a missing top-level group', () => {
    expect(() => parseTheme(rawWith((t) => { delete t.sizes; }))).toThrow('sizes');
  });

  it('throws naming a missing size', () => {
    expect(() => parseTheme(rawWith((t) => { delete t.sizes.dialogueHeight; }))).toThrow('sizes.dialogueHeight');
  });

  it('throws naming a missing font role', () => {
    expect(() => parseTheme(rawWith((t) => { delete t.fonts.number; }))).toThrow('fonts.number');
  });

  it('throws when a CG alpha is past 1', () => {
    expect(() => parseTheme(rawWith((t) => { t.shape.cgVeilAlpha = 1.2; }))).toThrow('shape.cgVeilAlpha');
    expect(() => parseTheme(rawWith((t) => { delete t.shape.cgSurroundDim; }))).toThrow('shape.cgSurroundDim');
  });

  it('throws on a malformed colour', () => {
    expect(() => parseTheme(rawWith((t) => { t.colors.gold = 'gold'; }))).toThrow('colors.gold');
    expect(() => parseTheme(rawWith((t) => { t.colors.bg = '#12345'; }))).toThrow('colors.bg');
    expect(() => parseTheme(rawWith((t) => { t.colors.bg = '#12345G'; }))).toThrow('colors.bg');
  });

  it('throws on an empty font family', () => {
    expect(() => parseTheme(rawWith((t) => { t.fonts.body = ' '; }))).toThrow('fonts.body');
  });

  it('throws on a negative or non-numeric size', () => {
    expect(() => parseTheme(rawWith((t) => { t.sizes.buttonH = -1; }))).toThrow('sizes.buttonH');
    expect(() => parseTheme(rawWith((t) => { t.radius = '4'; }))).toThrow('radius');
  });

  it('throws on a spacing scale that is empty or out of order', () => {
    expect(() => parseTheme(rawWith((t) => { t.space = []; }))).toThrow('space');
    expect(() => parseTheme(rawWith((t) => { t.space = [0, 8, 4]; }))).toThrow('space');
  });

  it('throws on a text style with an unknown font role', () => {
    expect(() => parseTheme(rawWith((t) => { t.text.dialogue.font = 'comic'; }))).toThrow('text.dialogue.font');
  });

  it('throws on a missing text style', () => {
    expect(() => parseTheme(rawWith((t) => { delete t.text.caption; }))).toThrow('text.caption');
  });

  it('throws on a motion token with an ease Phaser does not know', () => {
    expect(() => parseTheme(rawWith((t) => { t.motion.panelIn.ease = 'Cubic.out'; }))).toThrow('motion.panelIn.ease');
  });

  it('throws naming a missing component size', () => {
    expect(() => parseTheme(rawWith((t) => { delete t.sizes.primaryW; }))).toThrow('sizes.primaryW');
    expect(() => parseTheme(rawWith((t) => { delete t.sizes.touchMin; }))).toThrow('sizes.touchMin');
  });

  it('throws naming a missing or negative shape value', () => {
    expect(() => parseTheme(rawWith((t) => { delete t.shape; }))).toThrow('shape');
    expect(() => parseTheme(rawWith((t) => { delete t.shape.tagCut; }))).toThrow('shape.tagCut');
    expect(() => parseTheme(rawWith((t) => { t.shape.edge = -2; }))).toThrow('shape.edge');
  });

  it('throws on a shape alpha or scale outside 0..1', () => {
    expect(() => parseTheme(rawWith((t) => { t.shape.disabledAlpha = 1.4; }))).toThrow('shape.disabledAlpha');
    expect(() => parseTheme(rawWith((t) => { t.shape.pressScale = 2; }))).toThrow('shape.pressScale');
  });

  it('throws when the theme is not an object', () => {
    expect(() => parseTheme(null)).toThrow('theme');
    expect(() => parseTheme([])).toThrow('theme');
  });
});
