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

/** A whole number with thousands grouped by commas (§4.4: "12,480"); it lives in core (labels.ts) so pure rules can write amounts too. */
export { formatNumber } from '../core/labels';

/**
 * Sets a text's colour only when it differs. Phaser's `setColor` re-renders the text's canvas and
 * re-uploads its texture on every call, even with the same colour (battle feel findings P2).
 * @example setTextColor(this.hpText, fallen ? theme.colors.danger : theme.colors.text);
 */
export function setTextColor(text: Phaser.GameObjects.Text, color: string): void {
  if (text.style.color !== color) text.setColor(color);
}

/**
 * `full` broken onto two lines at the space that leaves the lines most even, or null when it has
 * no space (a name is never broken inside a word, §4.4).
 * @example splitTwoLines('폭주 러닝머신') // '폭주\n러닝머신'
 */
export function splitTwoLines(full: string): string | null {
  const chars = [...full];
  let best: number | null = null;
  chars.forEach((c, i) => {
    if (c !== ' ' || i === 0 || i === chars.length - 1) return;
    const diff = Math.abs(i - (chars.length - 1 - i));
    if (best === null || diff < Math.abs(best - (chars.length - 1 - best))) best = i;
  });
  return best === null ? null : `${chars.slice(0, best).join('')}\n${chars.slice(best + 1).join('')}`;
}

/** How fitText may fit a text beyond its defaults. */
export type FitOptions = {
  /**
   * Before cutting with "…", fill two lines, breaking at the last space that fits or, inside a word
   * too long for a line, between two characters (Korean reads fine broken anywhere). For a title
   * of a few long words, such as an event's; never for a name (§4.4).
   */
  breakWords?: boolean;
};

/**
 * `full` on two lines `w` world px wide each as `text` measures them at scale 1: broken at the last
 * space that fits when the rest then fits the second line, else the first line filled as far as
 * it goes and broken between two characters; the second line cut with "…" when it still does not
 * fit. Null when not even one character fits the first line.
 */
function wrapTwoLines(text: Phaser.GameObjects.Text, full: string, w: number): string | null {
  const fits = (line: string): boolean => text.setText(line).width <= w;
  const chars = [...full];
  const lines = (cut: number): [string, string] => [chars.slice(0, cut).join('').trimEnd(), chars.slice(cut).join('').trimStart()];
  let n = 0;
  while (n < chars.length && fits(chars.slice(0, n + 1).join(''))) n++;
  if (n === 0) return null;
  if (n === chars.length) return full;
  const space = chars.slice(0, n + 1).lastIndexOf(' ');
  if (space > 0) {
    const [first, rest] = lines(space);
    if (fits(rest)) return `${first}\n${rest}`;
  }
  const [first, rest] = lines(n);
  if (fits(rest)) return `${first}\n${rest}`;
  const tail = [...rest];
  for (let k = tail.length - 1; k >= 1; k--) {
    const line = `${tail.slice(0, k).join('').trimEnd()}…`;
    if (fits(line)) return `${first}\n${line}`;
  }
  return `${first}\n…`;
}

/**
 * Fits a one-line name into `room` (world px) by, in turn: full size; shrunk to the room, down to
 * `minScale`; two lines at a space (shrunk to fit, down to `minScale`); with `opts.breakWords`,
 * two lines filled as far as they go (wrapTwoLines), at the scale two lines fit the room's height
 * (at least `minScale`); cut with "…" at `minScale`. Starts from `full` every time, so a larger
 * room shows more of it.
 * @example fitText(chip.label, '폭주 러닝머신', { w: 88, h: 50 }) // two lines, about 0.8 scale
 * @example fitText(title, '겨울지부송년회와눈길토벌대작전', { w: 420, h: 84 }, 0.8, { breakWords: true }) // two lines, broken inside the word
 */
export function fitText(text: Phaser.GameObjects.Text, full: string, room: { w: number; h: number }, minScale = 0.75, opts: FitOptions = {}): void {
  const scaleFor = (): number => Math.min(1, room.w / text.width, room.h / text.height);
  text.setText(full);
  let s = scaleFor();
  if (s >= minScale) {
    text.setScale(s);
    return;
  }
  const two = splitTwoLines(full);
  if (two !== null) {
    text.setText(two);
    s = scaleFor();
    if (s >= minScale) {
      text.setScale(s);
      return;
    }
  }
  if (opts.breakWords) {
    const twoH = text.setText('가\n가').height;
    const at = Math.max(minScale, Math.min(1, room.h / twoH));
    const wrapped = wrapTwoLines(text, full, room.w / at);
    if (wrapped !== null) {
      text.setText(wrapped).setScale(at);
      return;
    }
  }
  const chars = [...full];
  text.setScale(minScale);
  for (let n = chars.length - 1; n >= 1; n--) {
    text.setText(`${chars.slice(0, n).join('').trimEnd()}…`);
    if (text.width * minScale <= room.w) return;
  }
}

/**
 * `full` as it fits one line `w` world px wide in style `token`: itself when it fits, else cut with
 * "…" (fitText at full size). For a label a widget draws itself, such as a Button's.
 * @example new Button(this, x, y, { label: ellipsize(this, theme, 'label', `다음 — ${title}`, 540), … })
 */
export function ellipsize(scene: Phaser.Scene, theme: Theme, token: TextStyleToken, full: string, w: number): string {
  const probe = addText(scene, theme, token, full, theme.colors.text);
  fitText(probe, full, { w, h: probe.height }, 1);
  const out = probe.text;
  probe.destroy();
  return out;
}
