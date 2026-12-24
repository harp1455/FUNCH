// The pieces the season-event screens share (the lobby's banner and notice, the event hub): the
// rounded pill a phase, a time or "기간 한정" sits in, and an event's picture baked into a rounded
// card (its art, else a character's standing, else the place drawn under a soft light), so every
// screen shows a season the same way.
import type * as Phaser from 'phaser';
import type { EventPhase } from '../core/events';
import { eventFaces } from '../core/eventViews';
import type { ContentPack, EventDef } from '../core/types';
import { textureResolver } from '../ui/art';
import { BAKE, bake, drawCover, drawFigure, pictureOf } from '../ui/bake';
import { hexToInt, mix, rgba } from '../ui/color';
import { eventArt, type EventArtPick } from '../ui/eventArt';
import { stageTexture } from '../ui/stage';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The place an event without a picture is drawn in (the branch's lounge). */
export const EVENT_PLACE = 'dorm';

/** How a pill is drawn: filled (`solid`, the text in `bg`) or outlined in its colour. */
export type PillStyle = 'solid' | 'line';

/** A pill's height for its text style: caption pills are small tags, labelSmall ones chips. */
const PILL_H = { caption: 30, labelSmall: 40 } as const;

/**
 * A rounded pill with `text` at (x, y), its top-left: filled in `color` with the text in `bg`, or
 * outlined in `color` with the text in it. Returns the container; its width is `pillWidth`.
 * @example const chip = addPill(this, theme, 1168, 128, '진행 중', theme.colors.accent, 'solid', 'labelSmall');
 */
export function addPill(
  scene: Phaser.Scene, t: Theme, x: number, y: number, text: string, color: string, style: PillStyle, token: 'caption' | 'labelSmall' = 'caption',
): Phaser.GameObjects.Container {
  const h = PILL_H[token], pad = token === 'caption' ? t.space[3] : t.space[4];
  const label = addText(scene, t, token, text, style === 'solid' ? t.colors.bg : color).setOrigin(0, 0.5).setPosition(pad, h / 2);
  const w = Math.ceil(label.width) + 2 * pad;
  const g = scene.add.graphics();
  if (style === 'solid') g.fillStyle(hexToInt(color)).fillRoundedRect(0, 0, w, h, h / 2);
  else g.fillStyle(hexToInt(t.colors.bg), 0.55).fillRoundedRect(0, 0, w, h, h / 2).lineStyle(t.shape.edge, hexToInt(color)).strokeRoundedRect(0, 0, w, h, h / 2);
  const c = scene.add.container(x, y, [g, label]);
  c.setData('pillW', w).setData('pillH', h);
  return c;
}

/** A pill's width (addPill). */
export function pillWidth(pill: Phaser.GameObjects.Container): number {
  return pill.getData('pillW') as number;
}

/**
 * The colour a phase is shown in: open in ember, the reward days in gold, coming in verdigris, over
 * in the dim text grey (textDim: a solid pill's `bg` text on it, and an outlined pill's text on a
 * panel, both read well above 3:1, where the edge grey did not).
 */
export function phaseColor(t: Theme, phase: EventPhase): string {
  switch (phase) {
    case 'open': return t.colors.accent;
    case 'grace': return t.colors.gold;
    case 'soon': return t.colors.accent2;
    case 'closed': return t.colors.textDim;
  }
}

/** Where a picture's crop sits (coverCrop focusY): key art from its upper middle, a standing from its head. */
const FOCUS = { art: 0.35, char: 0.08 } as const;

/**
 * The picture event `ev` of `pack` shows (ui/eventArt.ts), with the textures the scene has.
 * @example const pick = eventPick(this, ctx.pack, ev);
 */
export function eventPick(scene: Phaser.Scene, pack: ContentPack, ev: Pick<EventDef, 'art' | 'chars'>): EventArtPick {
  return eventArt(ev, pack, textureResolver(scene.textures));
}

/**
 * Event `ev`'s picture baked into a `w` x `h` card with rounded corners (theme radius): its art or
 * a character's standing covering it (eventPick), else the place under a warm light with its first
 * face (core/eventViews.ts eventFaces: a limited character before the others) drawn as the
 * stand-in figure; a night veil rises from the foot (for the words over it) and from the left.
 * Baked once per game per picture and size. Returns the texture key: show it at scale 1 / BAKE.
 * @example this.add.image(72, 100, eventCardTexture(this, theme, pack, ev, 400, 176)).setOrigin(0).setScale(1 / BAKE)
 */
export function eventCardTexture(scene: Phaser.Scene, t: Theme, pack: ContentPack, ev: Pick<EventDef, 'art' | 'chars'>, w: number, h: number): string {
  const pick = eventPick(scene, pack, ev), col = t.colors;
  const char = eventFaces(ev, pack)[0] ?? null;
  const what = pick.kind === 'none' ? `none-${char ?? ''}` : pick.key;
  return bake(scene, `event-card-${what}-${w}x${h}`, w, h, c => {
    c.save();
    c.beginPath();
    c.roundRect(0, 0, w, h, t.radius);
    c.clip();
    c.fillStyle = col.panel;
    c.fillRect(0, 0, w, h);
    if (pick.kind === 'none') {
      const place = pictureOf(scene, stageTexture(scene, EVENT_PLACE));
      if (place) drawCover(c, place, { x: 0, y: 0, w, h }, 0.5);
      const light = c.createRadialGradient(w * 0.62, h * 0.3, 0, w * 0.62, h * 0.3, Math.max(w, h) * 0.8);
      light.addColorStop(0, rgba(mix(col.accent, col.gold, 0.4), 0.38));
      light.addColorStop(1, rgba(col.bg, 0.4));
      c.fillStyle = light;
      c.fillRect(0, 0, w, h);
      if (char) drawFigure(c, t, { x: w * 0.42, y: h * 0.06, w: w * 0.5, h: h * 0.94 }, char);
    } else {
      const pic = pictureOf(scene, pick.key);
      if (pic) drawCover(c, pic, { x: 0, y: 0, w, h }, FOCUS[pick.kind]);
    }
    const foot = c.createLinearGradient(0, h * 0.35, 0, h);
    foot.addColorStop(0, rgba(col.bg, 0));
    foot.addColorStop(1, rgba(col.bg, 0.92));
    c.fillStyle = foot;
    c.fillRect(0, 0, w, h);
    const side = c.createLinearGradient(0, 0, w * 0.7, 0);
    side.addColorStop(0, rgba(col.bg, 0.55));
    side.addColorStop(1, rgba(col.bg, 0));
    c.fillStyle = side;
    c.fillRect(0, 0, w, h);
    c.restore();
  });
}

/**
 * Event `ev`'s card picture as an image with its top-left at (x, y) (eventCardTexture), plus its
 * rounded frame; returned together in a container.
 * @example card.add(addEventCard(this, theme, pack, ev, 0, 0, 400, 176))
 */
export function addEventCard(scene: Phaser.Scene, t: Theme, pack: ContentPack, ev: Pick<EventDef, 'art' | 'chars'>, x: number, y: number, w: number, h: number): Phaser.GameObjects.Container {
  const img = scene.add.image(0, 0, eventCardTexture(scene, t, pack, ev, w, h)).setOrigin(0).setScale(1 / BAKE);
  const frame = scene.add.graphics().lineStyle(t.shape.edge, hexToInt(t.colors.paper), 0.24).strokeRoundedRect(0, 0, w, h, t.radius);
  return scene.add.container(x, y, [img, frame]);
}
