// UI theme tokens: every colour, font, spacing, size, text style and motion timing the UI uses.
// The values live in data/theme.json so the look can be swapped in one place once the art kit
// arrives (docs/ui/ui-direction.md explains each token). This module only reads and validates.
import themeJson from '../../data/theme.json';

/** Colour token names, in the order docs/ui/ui-direction.md lists them. */
export const COLOR_TOKENS = ['bg', 'panel', 'panelEdge', 'accent', 'accent2', 'text', 'textDim', 'danger', 'gold'] as const;
/** One colour token name. */
export type ColorToken = (typeof COLOR_TOKENS)[number];

/** Font roles. Each maps to a CSS font-family list whose first family ships in assets/fonts/. */
export const FONT_ROLES = ['display', 'body', 'number'] as const;
/** One font role. */
export type FontRole = (typeof FONT_ROLES)[number];

/** Named text styles (the type scale). */
export const TEXT_STYLES = [
  'title', 'heading', 'subheading', 'label', 'labelSmall', 'nameplate',
  'dialogue', 'body', 'caption',
  'numberHero', 'numberLarge', 'numberStat', 'numberSmall',
] as const;
/** One text style name. */
export type TextStyleToken = (typeof TEXT_STYLES)[number];

/** A text style: which font role, its weight (100-900), size in world px and line-height multiplier. */
export type TextStyle = { font: FontRole; weight: number; size: number; lineHeight: number };

/** Named motion timings (presentation rhythm). */
export const MOTION_TOKENS = [
  'tapDown', 'tapUp', 'panelIn', 'panelOut', 'sceneWipe', 'bannerSlash', 'cardDeal', 'stagger',
  'skipGuard', 'hitStop', 'damagePop', 'countUp', 'rewardReveal', 'blink', 'idleBreath',
] as const;
/** One motion token name. */
export type MotionToken = (typeof MOTION_TOKENS)[number];

/** A motion timing: duration in ms and a Phaser ease name (e.g. `Cubic.easeOut`). */
export type Motion = { ms: number; ease: string };

/**
 * The UI theme. `colors`, `fonts`, `radius`, `space` and `sizes` are the plan's Task 10 shape;
 * `text` and `motion` extend it so font sizes and tween timings also come from data/theme.json.
 */
export type Theme = {
  colors: Record<ColorToken, string>;
  fonts: { display: string; body: string; number: string };
  radius: number;
  space: number[];
  sizes: { hudHeight: number; dialogueHeight: number; buttonH: number };
  text: Record<TextStyleToken, TextStyle>;
  motion: Record<MotionToken, Motion>;
};

const SIZE_KEYS = ['hudHeight', 'dialogueHeight', 'buttonH'] as const;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
// Every ease name Phaser 4's EaseMap accepts (node_modules/phaser/src/math/easing/EaseMap.js).
const PHASER_EASE = /^(Linear|Stepped|(Quad|Cubic|Quart|Quint|Sine|Expo|Circ|Elastic|Back|Bounce)(\.ease(In|Out|InOut))?)$/;

type Obj = Record<string, unknown>;

function fail(path: string, why: string): never {
  throw new Error(`theme: ${path} ${why}`);
}

function obj(v: unknown, path: string): Obj {
  if (v === undefined) fail(path, 'is missing');
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'must be an object');
  return v as Obj;
}

function num(v: unknown, path: string, min: number): number {
  if (v === undefined) fail(path, 'is missing');
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) fail(path, `must be a number >= ${min}`);
  return v;
}

function str(v: unknown, path: string): string {
  if (v === undefined) fail(path, 'is missing');
  if (typeof v !== 'string' || v.trim() === '') fail(path, 'must be a non-empty string');
  return v;
}

function parseTextStyle(v: unknown, path: string): TextStyle {
  const o = obj(v, path);
  const font = str(o.font, `${path}.font`);
  if (!(FONT_ROLES as readonly string[]).includes(font)) fail(`${path}.font`, `must be one of ${FONT_ROLES.join(', ')}`);
  const weight = num(o.weight, `${path}.weight`, 100);
  if (weight > 900) fail(`${path}.weight`, 'must be 900 or less');
  return { font: font as FontRole, weight, size: num(o.size, `${path}.size`, 1), lineHeight: num(o.lineHeight, `${path}.lineHeight`, 0.5) };
}

function parseMotion(v: unknown, path: string): Motion {
  const o = obj(v, path);
  const ease = str(o.ease, `${path}.ease`);
  if (!PHASER_EASE.test(ease)) fail(`${path}.ease`, `'${ease}' is not a Phaser ease name`);
  return { ms: num(o.ms, `${path}.ms`, 1), ease };
}

/**
 * Validates a raw theme object and returns a fresh, fully typed copy.
 * Throws an Error naming the first missing or malformed key (e.g. `theme: colors.accent2 is missing`).
 */
export function parseTheme(raw: unknown): Theme {
  const t = obj(raw, 'theme');

  const c = obj(t.colors, 'colors');
  const colors = {} as Record<ColorToken, string>;
  for (const k of COLOR_TOKENS) {
    const v = str(c[k], `colors.${k}`);
    if (!HEX_COLOR.test(v)) fail(`colors.${k}`, `'${v}' must be #RRGGBB`);
    colors[k] = v;
  }

  const f = obj(t.fonts, 'fonts');
  const fonts = { display: str(f.display, 'fonts.display'), body: str(f.body, 'fonts.body'), number: str(f.number, 'fonts.number') };

  const radius = num(t.radius, 'radius', 0);

  if (t.space === undefined) fail('space', 'is missing');
  if (!Array.isArray(t.space) || t.space.length === 0) fail('space', 'must be a non-empty array');
  const space = t.space.map((v, i) => num(v, `space[${i}]`, 0));
  for (let i = 1; i < space.length; i++) if (space[i] < space[i - 1]) fail(`space[${i}]`, 'must not be smaller than the step before it');

  const s = obj(t.sizes, 'sizes');
  const sizes = {} as Theme['sizes'];
  for (const k of SIZE_KEYS) sizes[k] = num(s[k], `sizes.${k}`, 1);

  const tx = obj(t.text, 'text');
  const text = {} as Record<TextStyleToken, TextStyle>;
  for (const k of TEXT_STYLES) text[k] = parseTextStyle(tx[k], `text.${k}`);

  const m = obj(t.motion, 'motion');
  const motion = {} as Record<MotionToken, Motion>;
  for (const k of MOTION_TOKENS) motion[k] = parseMotion(m[k], `motion.${k}`);

  return { colors, fonts, radius, space, sizes, text, motion };
}

/** Loads and validates data/theme.json. Throws if a key is missing or malformed. */
export function loadTheme(): Theme {
  return parseTheme(themeJson);
}
