// Colour math for the drawn (placeholder) UI. Button states are made in code, not drawn twice
// (docs/ui/ui-direction.md §3.2, §7): pressed = brightness +12%, disabled = saturation 0. Doing
// it on the colours keeps it working on both renderers (WebGL filters do not exist on Canvas).
// Pure: no Phaser, so it is unit-tested in Node.

function channels(hex: string): [number, number, number] {
  const n = hexToInt(hex);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
  return `#${c(r)}${c(g)}${c(b)}`;
}

/**
 * `#RRGGBB` as the number Phaser's Graphics draws with.
 * @example g.fillStyle(hexToInt(theme.colors.accent));
 */
export function hexToInt(hex: string): number {
  return parseInt(hex.slice(1), 16);
}

/**
 * The colour with every channel multiplied by `1 + amount`, like CSS `brightness()`, clamped at 255.
 * @example brighten(theme.colors.accent, theme.shape.pressBrighten) // the pressed face
 */
export function brighten(hex: string, amount: number): string {
  const [r, g, b] = channels(hex);
  const k = 1 + amount;
  return toHex(r * k, g * k, b * k);
}

/**
 * The grey of the same luminance, like CSS `saturate(0)` (Rec. 709 weights).
 * @example desaturate(theme.colors.accent) // the disabled blade face
 */
export function desaturate(hex: string): string {
  const [r, g, b] = channels(hex);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return toHex(y, y, y);
}

/**
 * `a` blended toward `b` by `t` (0 = a, 1 = b).
 * @example mix(theme.colors.bg, theme.colors.danger, 0.3) // a dark wine
 */
export function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  return toHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

/**
 * `hex` with alpha `a` as a CSS colour, for drawing on a 2D canvas.
 * @example ctx.fillStyle = rgba(theme.colors.bg, theme.shape.scrimAlpha);
 */
export function rgba(hex: string, a: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r},${g},${b},${a})`;
}
