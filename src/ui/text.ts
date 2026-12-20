// Text in the theme's type scale (docs/ui/ui-direction.md §4.2-4.4). Every label, name and line of
// dialogue the UI kit draws is made here, so the type rules live in one place:
// - family, weight and size come from theme.text / theme.fonts, never a system font;
// - one line is exactly size x lineHeight tall (fixed metrics), so a layout can count lines;
// - display type from 44px is tightened 1%, number type at 26px and below is opened 4%;
// - long text wraps by word (어절), never inside a word.
// Only `import type` from Phaser: the style math is unit-tested in Node.
import type * as Phaser from 'phaser';
import type { TextStyle, TextStyleToken, Theme } from './theme';

/** §4.2: display type at or above this size is tightened by DISPLAY_TRACK of its size. */
const DISPLAY_TIGHT_FROM = 44;
const DISPLAY_TRACK = -0.01;
/** §4.2: number type at or below this size is opened by NUMBER_TRACK of its size. */
const NUMBER_OPEN_UPTO = 26;
const NUMBER_TRACK = 0.04;
/**
 * Where the baseline sits below the middle of the line box, as a fraction of the font size.
 * Hangul and lining figures in the three bundled fonts are centred about 0.36em above their
 * baseline, so this centres them in the line box like CSS half-leading does.
 */
const BASELINE_BELOW_MIDDLE = 0.36;

/** Options for a themed text. */
export type TextOptions = {
  /** Wrap at this width (world px), by word. Omit for a single line. */
  wrapWidth?: number;
  /** Alignment of wrapped lines. Korean long text stays left (§1.3). */
  align?: 'left' | 'center' | 'right';
};

/**
 * The extra space between letters (px) the type rules give a style.
 * @example letterSpacingFor(theme.text.heading) // -0.64 at 64px
 */
export function letterSpacingFor(style: TextStyle): number {
  if (style.font === 'display' && style.size >= DISPLAY_TIGHT_FROM) return DISPLAY_TRACK * style.size;
  if (style.font === 'number' && style.size <= NUMBER_OPEN_UPTO) return NUMBER_TRACK * style.size;
  return 0;
}

/**
 * Fixed text metrics: the line box is `size x lineHeight` (rounded) with the glyphs centred in it.
 * Passing these to Phaser skips its own measuring, whose Latin test string would size Korean lines.
 * @example textMetrics(theme.text.dialogue) // { fontSize: 54, ascent: 39, descent: 15 }
 */
export function textMetrics(style: TextStyle): { ascent: number; descent: number; fontSize: number } {
  const box = Math.round(style.size * style.lineHeight);
  const ascent = Math.round(box / 2 + style.size * BASELINE_BELOW_MIDDLE);
  return { ascent, descent: box - ascent, fontSize: box };
}

/**
 * The Phaser text style for a theme text token in `color` (`#RRGGBB`).
 * @example scene.add.text(0, 0, '출격', textStyle(theme, 'label', theme.colors.bg))
 */
export function textStyle(theme: Theme, token: TextStyleToken, color: string, opts: TextOptions = {}): Phaser.Types.GameObjects.Text.TextStyle {
  const s = theme.text[token];
  const style: Phaser.Types.GameObjects.Text.TextStyle = {
    fontFamily: theme.fonts[s.font],
    fontSize: `${s.size}px`,
    fontStyle: String(s.weight),
    color,
    align: opts.align ?? 'left',
    metrics: textMetrics(s),
  };
  if (opts.wrapWidth !== undefined) style.wordWrap = { width: opts.wrapWidth, useAdvancedWrap: true };
  return style;
}

/**
 * Adds a themed text to the scene (not to a container: the caller adds it where it belongs).
 * @example const name = addText(scene, theme, 'nameplate', '카이', theme.colors.text).setOrigin(0, 0.5);
 */
export function addText(
  scene: Phaser.Scene, theme: Theme, token: TextStyleToken, content: string, color: string, opts: TextOptions = {},
): Phaser.GameObjects.Text {
  const t = scene.add.text(0, 0, content, textStyle(theme, token, color, opts));
  const spacing = letterSpacingFor(theme.text[token]);
  if (spacing !== 0) t.setLetterSpacing(spacing);
  return t;
}

/**
 * A whole number with thousands grouped by commas (§4.4: "12,480"). Locale-independent.
 * @example formatNumber(12480) // '12,480'
 */
export function formatNumber(n: number): string {
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 && Math.round(n) !== 0 ? `-${s}` : s;
}

/**
 * Sets a text's colour only when it differs. Phaser's `setColor` re-renders the text's canvas and
 * re-uploads its texture on every call, even with the same colour (battle feel findings P2).
 * @example setTextColor(this.hpText, fallen ? theme.colors.danger : theme.colors.text);
 */
export function setTextColor(text: Phaser.GameObjects.Text, color: string): void {
  if (text.style.color !== color) text.setColor(color);
}
