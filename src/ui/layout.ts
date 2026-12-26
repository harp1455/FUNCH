// Screen layout. The world is 1920x1080; the rectangle SAFE is where all UI goes. On a wider
// or taller screen (Scale.EXPAND) the game grows around it and backgrounds bleed outside.
import type * as Phaser from 'phaser';
import type { Theme } from './theme';

/** The 16:9 safe area in world coordinates. Every button, label and panel stays inside it. */
export const SAFE = { x: 0, y: 0, w: 1920, h: 1080 } as const;

/** A rectangle in world coordinates. */
export interface Rect { x: number; y: number; w: number; h: number }

/**
 * The visible world rectangle when the game is `gameW` x `gameH` and SAFE is centred in it.
 * Pure, so it is unit-tested without a browser.
 */
export function computeViewArea(gameW: number, gameH: number): Rect {
  return {
    x: SAFE.x - (gameW - SAFE.w) / 2,
    y: SAFE.y - (gameH - SAFE.h) / 2,
    w: gameW,
    h: gameH,
  };
}

/** The full visible world rectangle of the scene right now, SAFE centred in it. Draw backgrounds over this. */
export function viewArea(scene: Phaser.Scene): Rect {
  return computeViewArea(scene.scale.gameSize.width, scene.scale.gameSize.height);
}

/**
 * Scrolls the scene's main camera so SAFE stays centred, now and after every resize.
 * The resize listener is removed when the scene shuts down.
 */
export function centerCamera(scene: Phaser.Scene): void {
  const apply = (): void => {
    const v = viewArea(scene);
    scene.cameras.main.setScroll(v.x, v.y);
  };
  apply();
  scene.scale.on('resize', apply);
  scene.events.once('shutdown', () => scene.scale.off('resize', apply));
}

/** A point in world coordinates. */
export interface Point { x: number; y: number }

/**
 * True when `r` lies wholly inside `outer` (the safe area by default), edges included.
 * @example isInside(button.bounds()) // every pressable thing must be (doc §6 rule 1)
 */
export function isInside(r: Rect, outer: Rect = SAFE): boolean {
  return r.x >= outer.x && r.y >= outer.y && r.x + r.w <= outer.x + outer.w && r.y + r.h <= outer.y + outer.h;
}

/**
 * The band of the view a container's children show in (a grid scrolling under drawn covers): `y` and
 * `h` bound it top and bottom; `x` and `w`, when given, left and right. Left out, nothing is cut
 * sideways, so a text running past the screen edge stays whole for the safe-area check.
 */
export type Clip = { y: number; h: number; x?: number; w?: number };

/** A clip nothing shows in: the band of a clip inside another that it does not meet. */
export const NOWHERE: Clip = { y: 0, h: 0, x: 0, w: 0 };

/**
 * The part of `r` inside `clip` (all of `r` with no clip), or null when none of it is.
 * @example clipRect({ x: 0, y: 1022, w: 300, h: 31 }, { y: 192, h: 848 }) // { x: 0, y: 1022, w: 300, h: 18 }
 */
export function clipRect(r: Rect, clip: Clip | null): Rect | null {
  if (!clip) return r;
  const y = Math.max(r.y, clip.y), h = Math.min(r.y + r.h, clip.y + clip.h) - y;
  let x = r.x, w = r.w;
  if (clip.x !== undefined && clip.w !== undefined) {
    x = Math.max(r.x, clip.x);
    w = Math.min(r.x + r.w, clip.x + clip.w) - x;
  }
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/**
 * The band two clips both let through (`outer` null: `inner` itself), or NOWHERE when they do not meet.
 * @example meetClips({ y: 200, h: 800 }, { y: 0, h: 500 }) // { y: 200, h: 300 }
 */
export function meetClips(inner: Clip, outer: Clip | null): Clip {
  if (!outer) return inner;
  const y = Math.max(inner.y, outer.y), h = Math.min(inner.y + inner.h, outer.y + outer.h) - y;
  if (h <= 0) return NOWHERE;
  const sides = [inner, outer].filter((c) => c.x !== undefined && c.w !== undefined) as Required<Clip>[];
  if (sides.length === 0) return { y, h };
  const x = Math.max(...sides.map((c) => c.x)), w = Math.min(...sides.map((c) => c.x + c.w)) - x;
  return w > 0 ? { y, h, x, w } : NOWHERE;
}

/** The centre of a rect. @example centerOf(slots(theme).cta) // { x: 1608, y: 988 } */
export function centerOf(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/**
 * Left edges of `n` items `w` wide with `gap` between them, the row centred on `center`.
 * @example rowXs(2, 480, 72, 960) // [444, 996]: two augment cards (doc §3.9)
 */
export function rowXs(n: number, w: number, gap: number, center: number): number[] {
  const x0 = center - (n * w + (n - 1) * gap) / 2;
  return Array.from({ length: n }, (_, i) => x0 + i * (w + gap));
}

/**
 * A row of `n` marks of radius `r` with `gap` between them that must fit in `room` px: as they are
 * while they fit; else the gaps close, down to half a radius, and the row fills the room; else the
 * marks shrink with their half-radius gaps until it does. Returns the radius, the distance from one
 * mark's centre to the next, and the row's width (0 for no mark). The lobby goal card's diamonds
 * stop before the boss this way however long the chapter's main path is.
 * @example pipRow(13, 179, 8, 8) // { r: 5.59…, step: 13.98…, w: 179 }: chapter 1's thirteen diamonds
 */
export function pipRow(n: number, room: number, r: number, gap: number): { r: number; step: number; w: number } {
  if (n <= 0) return { r, step: 2 * r + gap, w: 0 };
  const width = (rr: number, g: number): number => n * 2 * rr + (n - 1) * g;
  if (width(r, gap) <= room) return { r, step: 2 * r + gap, w: width(r, gap) };
  const tight = Math.min(gap, r / 2);
  if (n > 1 && width(r, tight) <= room) return { r, step: 2 * r + (room - n * 2 * r) / (n - 1), w: room };
  const s = room / width(r, tight);
  return { r: r * s, step: (2 * r + tight) * s, w: room };
}

/** §3.1 grid: 12 columns between the outer margins (`space[9]`), gutters of `space[5]`. */
const GRID_COLUMNS = 12;

/** The width of `n` grid columns, gutters between them included. @example gridSpan(theme, 4) // 576 */
export function gridSpan(theme: Theme, n: number): number {
  const margin = theme.space[9], gutter = theme.space[5];
  const col = (SAFE.w - 2 * margin - (GRID_COLUMNS - 1) * gutter) / GRID_COLUMNS;
  return n * col + (n - 1) * gutter;
}

/** The left edge of grid column `i` (0-11): 72 + 150i with the shipped theme. @example gridX(theme, 8) // 1272 */
export function gridX(theme: Theme, i: number): number {
  return SAFE.x + theme.space[9] + i * (gridSpan(theme, 1) + theme.space[5]);
}

// Fixed positions from docs/ui/ui-direction.md (world px). Sizes come from the theme where it
// has a token; these are the screen positions the doc fixes, the same on every screen.
/** §3.1: the CTA's bottom edge — the right thumb's resting line. */
const CTA_BOTTOM = 1040;
/** §3.1: the top band's resource slot 1, from the right. */
const RESOURCE_SLOT = { x: 1544, y: 20, w: 232, h: 56 } as const;
/** §3.1: the top band's menu plate, on the right margin (a 64x64 plate; its touch target grows to touchMin). */
const MENU_PLATE = { x: 1784, y: 16, w: 64, h: 64 } as const;
/** §3.11: the dialogue frame's side margin, the name plate and the text block inside it. */
const DIALOGUE_SIDE = 120;
const NAMEPLATE = { x: 160, y: 716, w: 360, h: 72 } as const;
/** §3.11: the brass rule on the frame's top edge, leading the eye from the name plate to the text. */
const DIALOGUE_RULE = { x: 120, y: 756, w: 520, h: 3 } as const;
/** §3.11: the blinking next mark. */
const NEXT_MARK = { x: 1740, y: 996, w: 28, h: 28 } as const;
const DIALOGUE_TEXT = { x: 200, y: 808, w: 1440, h: 170 } as const;
/** §3.11: the four ghost controls (log / auto / skip / hide) start here, one every 120. */
const DIALOGUE_CONTROLS = { x: 1288, y: 24, pitch: 120 } as const;
/** §3.11: the backlog panel. */
const BACKLOG = { x: 240, y: 96, w: 1440, h: 888 } as const;

/** The fixed slots every screen shares. */
export type Slots = {
  /** §3.1 CTA anchor: the screen's one primary button. */
  cta: Rect;
  /** §3.1: the secondary button left of the CTA, centred on the same line. */
  ctaSecondary: Rect;
  /** §3.1: the top band's first resource slot (ResourceBar). */
  resource: Rect;
  /** §3.1: the top band's menu plate, right of the resource slot. */
  menu: Rect;
  /** §3.11: the dialogue frame. */
  dialogue: Rect;
  /** §3.11: the name plate hanging over the dialogue frame's top-left. */
  nameplate: Rect;
  /** §3.11: the brass rule along the frame's top edge. */
  dialogueRule: Rect;
  /** §3.11: the blinking next mark, bottom-right of the frame. */
  nextMark: Rect;
  /** §3.11: the dialogue text block (3 lines of `dialogue`). */
  dialogueText: Rect;
  /** §3.11: the row of four ghost controls, top-right. */
  dialogueControls: Rect;
  /** §3.11: the backlog panel. */
  backlog: Rect;
};

/**
 * The fixed slots of doc §3.1 and §3.11 for a theme, all inside SAFE.
 * @example const { cta } = slots(theme); new Button(scene, cta.x, cta.y, { label: '출격', variant: 'primary', onTap });
 */
export function slots(theme: Theme): Slots {
  const s = theme.sizes;
  const cta = { x: SAFE.w - theme.space[9] - s.primaryW, y: CTA_BOTTOM - s.buttonH, w: s.primaryW, h: s.buttonH };
  const ctaSecondary = {
    x: cta.x - theme.space[5] - s.secondaryW, y: cta.y + (cta.h - s.secondaryH) / 2, w: s.secondaryW, h: s.secondaryH,
  };
  const dialogue = {
    x: DIALOGUE_SIDE, y: SAFE.h - theme.space[5] - s.dialogueHeight, w: SAFE.w - 2 * DIALOGUE_SIDE, h: s.dialogueHeight,
  };
  const controlsW = 3 * DIALOGUE_CONTROLS.pitch + s.ghostW;
  return {
    cta,
    ctaSecondary,
    resource: { ...RESOURCE_SLOT },
    menu: { ...MENU_PLATE },
    dialogue,
    nameplate: { ...NAMEPLATE },
    dialogueRule: { ...DIALOGUE_RULE },
    nextMark: { ...NEXT_MARK },
    dialogueText: { ...DIALOGUE_TEXT },
    dialogueControls: { x: DIALOGUE_CONTROLS.x, y: DIALOGUE_CONTROLS.y, w: controlsW, h: s.ghostH },
    backlog: { ...BACKLOG },
  };
}
