// UI theme tokens: every colour, font, spacing, size, text style and motion timing the UI uses.
// The values live in data/theme.json so the look can be swapped in one place once the art kit
// arrives (docs/ui/ui-direction.md explains each token). This module only reads and validates.
import themeJson from '../../data/theme.json';

/** Colour token names, in the order docs/ui/ui-direction.md lists them. */
export const COLOR_TOKENS = ['bg', 'panel', 'panelEdge', 'accent', 'accent2', 'text', 'textDim', 'danger', 'gold',
  'ink', 'ice', 'paper', 'shock', 'surge', 'blue', 'flare'] as const;
/** One colour token name. */
export type ColorToken = (typeof COLOR_TOKENS)[number];

/** Font roles. Each maps to a CSS font-family list whose first family ships in assets/fonts/. */
export const FONT_ROLES = ['display', 'body', 'number'] as const;
/** One font role. */
export type FontRole = (typeof FONT_ROLES)[number];

/** Named text styles (the type scale). */
export const TEXT_STYLES = [
  'call', 'cue', 'impact', 'headline', 'solo',
  'title', 'heading', 'subheading', 'label', 'labelSmall', 'nameplate',
  'dialogue', 'dialogueLarge', 'body', 'caption',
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
  // The battle feel pass (docs/ui/ui-direction.md §3.3, §3.8).
  'chipLead', 'staggerTight', 'windUp', 'strike', 'settle', 'knockback', 'recover', 'hitFlash', 'damagePunch',
  'popupRise', 'bandIn', 'bandHold', 'ready', 'koSink', 'hpDrain', 'hpCount', 'flinch', 'boardOut', 'dim', 'turnPulse',
  'badgeIn', 'numberPunch', 'aimIn',
  // The ultimate cut-in (spec 2026-12-20-battle-ultimate §2).
  'cutin', 'breakSlam', 'wordHold', 'learnHold', 'slash',
  // The story's first-view reward panel holds this long before it goes on (통합 할 일 5).
  'bondReward',
] as const;
/** One motion token name. */
export type MotionToken = (typeof MOTION_TOKENS)[number];

/** A motion timing: duration in ms and a Phaser ease name (e.g. `Cubic.easeOut`). */
export type Motion = { ms: number; ease: string };

/**
 * Size token names: screen bands and the default size of each button variant, plate included (doc
 * §3.1-3.2); `dialogueLargeLift` is how far the dialogue window's text, name plate and frame rise in
 * the large type (메뉴 › 설정 대사 글자 크기, 통합 할 일 10), so its lines get room above the frame's bottom.
 */
export const SIZE_KEYS = [
  'hudHeight', 'dialogueHeight', 'dialogueLargeLift', 'buttonH', 'touchMin',
  'primaryW', 'secondaryW', 'secondaryH', 'ghostW', 'ghostH', 'dangerW', 'dangerH', 'plateW', 'plateH',
] as const;
/** One size token name. */
export type SizeToken = (typeof SIZE_KEYS)[number];

/**
 * Shape token names: the geometry and state looks of the placeholder frames and buttons
 * (doc §3.2, §3.11, §7). The UI art kit (Task 17) replaces the drawn shapes; until then these
 * numbers are the look. Edges, cuts and bars are world px; `slantDeg` is degrees. `standingDim`
 * (Task 13) is how far a standing who is not speaking is mixed toward the background colour.
 * While a CG is up the dialogue window is only `cgVeilAlpha` opaque (`dialogueAlpha` otherwise), and
 * the blurred copy of the CG round the whole picture is covered with `bg` at `cgSurroundDim`.
 * When a care action opens a 결속 장면, the care room's bond block flashes at `bondFlashAlpha` and its
 * title swells to `bondPulseScale` times its size and back (통합 할 일 5). A foe that stands as
 * another's picture in a boss's slot (거대 염 덩어리 as the 염 덩어리) is drawn `giantScale` times
 * bigger (통합 할 일 7).
 */
export const SHAPE_TOKENS = [
  'taehoFocus', 'ijunFocus', 'mujinFocus', 'edge', 'slantDeg', 'tagCut', 'notchCut', 'plateCut', 'dangerBand', 'frameCut', 'frameInset', 'frameLineAlpha',
  'dialogueCut', 'dialogueAlpha', 'cgVeilAlpha', 'cgSurroundDim', 'scrimAlpha', 'ghostBarW', 'ghostBarH', 'chevron', 'chevronStroke',
  'pressScale', 'pressBrighten', 'disabledAlpha', 'standingDim', 'bondFlashAlpha', 'bondPulseScale', 'giantScale',
] as const;
/** One shape token name. */
export type ShapeToken = (typeof SHAPE_TOKENS)[number];

/** Shape tokens that are alphas or scale factors, so must lie in 0..1. */
const UNIT_SHAPE_TOKENS: readonly ShapeToken[] = [
  'frameLineAlpha', 'dialogueAlpha', 'cgVeilAlpha', 'cgSurroundDim', 'scrimAlpha', 'pressScale', 'pressBrighten', 'disabledAlpha', 'standingDim', 'taehoFocus', 'ijunFocus', 'mujinFocus',
  'bondFlashAlpha',
];

/**
 * The UI theme. `colors`, `fonts`, `radius`, `space` and `sizes` are the plan's Task 10 shape;
 * `text` and `motion` extend it so font sizes and tween timings also come from data/theme.json.
 * Task 11 adds the button sizes to `sizes` and the `shape` group, so the UI kit reads every
 * size and edge from here too.
 */
export type Theme = {
  colors: Record<ColorToken, string>;
  fonts: { display: string; body: string; number: string };
  radius: number;
  space: number[];
  sizes: Record<SizeToken, number>;
  shape: Record<ShapeToken, number>;
  text: Record<TextStyleToken, TextStyle>;
  motion: Record<MotionToken, Motion>;
};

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

  const sh = obj(t.shape, 'shape');
  const shape = {} as Record<ShapeToken, number>;
  for (const k of SHAPE_TOKENS) {
    shape[k] = num(sh[k], `shape.${k}`, 0);
    if (UNIT_SHAPE_TOKENS.includes(k) && shape[k] > 1) fail(`shape.${k}`, 'must be 1 or less');
  }

  const tx = obj(t.text, 'text');
  const text = {} as Record<TextStyleToken, TextStyle>;
  for (const k of TEXT_STYLES) text[k] = parseTextStyle(tx[k], `text.${k}`);

  const m = obj(t.motion, 'motion');
  const motion = {} as Record<MotionToken, Motion>;
  for (const k of MOTION_TOKENS) motion[k] = parseMotion(m[k], `motion.${k}`);

  return { colors, fonts, radius, space, sizes, shape, text, motion };
}

/** Loads and validates data/theme.json. Throws if a key is missing or malformed. */
export function loadTheme(): Theme {
  return parseTheme(themeJson);
}
