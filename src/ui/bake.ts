// Pictures baked into textures (battle feel findings P4: a Graphics is re-triangulated every frame,
// an image is not): a character's picture or placeholder clipped to one of the UI's cut-corner
// shapes, painted once per game and shown as a plain image. Used by the battle's ally cards, turn
// order chips, acting panel, ultimate button and 협공 cut-in, and by the party and result screens.
import type * as Phaser from 'phaser';
import { coverCrop } from './art';
import { mix, rgba } from './color';
import { fill, line, trace, vgrad, within, type Ctx } from './paint';
import { HAIRLINE, insetPolygon, type Pt } from './shapes';
import type { Theme } from './theme';

/** Baked textures are drawn at this many texels per world px, so they stay sharp on a 2400-wide screen. */
export const BAKE = 2;

/** A picture a 2D canvas can draw: its pixels and their size. */
export type Picture = { src: CanvasImageSource; w: number; h: number };

/** The pixels of loaded texture `key` (an image or a canvas), or null when there is none a canvas can draw. */
export function pictureOf(scene: Phaser.Scene, key: string | null): Picture | null {
  if (key === null || !scene.textures.exists(key)) return null;
  const src = scene.textures.get(key).getSourceImage();
  if (src instanceof HTMLImageElement) return { src, w: src.naturalWidth, h: src.naturalHeight };
  return src instanceof HTMLCanvasElement ? { src, w: src.width, h: src.height } : null;
}

/** The share of a cut-out's height that is empty over the first thing it shows (0 when it reaches the top edge). */
export function headroom(pic: Picture): number {
  const w = 64, rows = 256, canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = rows;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(pic.src, 0, 0, w, rows);
  const px = c.getImageData(0, 0, w, rows).data;
  for (let i = 0; i < w * rows; i++) if (px[i * 4 + 3] > 24) return Math.floor(i / w) / rows;
  return 0;
}

/**
 * Paints texture `key` once per game, `w` x `h` world px at `texels` each (`paint` works in world px),
 * and returns the key. Show it at scale 1 / `texels`.
 */
export function bake(scene: Phaser.Scene, key: string, w: number, h: number, paint: (c: Ctx) => void, texels = BAKE): string {
  if (scene.textures.exists(key)) return key;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * texels);
  canvas.height = Math.ceil(h * texels);
  const c = canvas.getContext('2d')!;
  c.scale(texels, texels);
  paint(c);
  scene.textures.addCanvas(key, canvas);
  return key;
}

/** Draws `pic` covering `r`, cropped by `focusY` (coverCrop). */
export function drawCover(c: Ctx, pic: Picture, r: { x: number; y: number; w: number; h: number }, focusY: number): void {
  const cr = coverCrop(pic.w, pic.h, { w: r.w, h: r.h }, focusY);
  c.drawImage(pic.src, cr.x, cr.y, cr.w, cr.h, r.x, r.y, r.w, r.h);
}

/** What fills a face that has no picture: whose it is decides the figure's cut (drawFigure). */
export type FaceOf = { char: string; pic: Picture | null; focusY: number };

/**
 * A character's picture (or the drawn stand-in) filling `r`, clipped to `shape`, over a warm backlight.
 */
export function paintFace(c: Ctx, theme: Theme, shape: readonly Pt[], r: { x: number; y: number; w: number; h: number }, who: FaceOf): void {
  const col = theme.colors;
  within(c, shape, () => {
    c.fillStyle = vgrad(c, r.y, r.y + r.h, [[0, mix(col.panel, col.panelEdge, 0.75)], [0.55, mix(col.panel, col.accent, 0.3)], [1, mix(col.bg, col.panel, 0.7)]]);
    c.fillRect(r.x, r.y, r.w, r.h);
    if (who.pic) drawCover(c, who.pic, r, who.focusY);
    else drawFigure(c, theme, r, who.char);
  });
}

/** Characters drawn with ears (the wolf) until their pictures arrive. */
export const EARED = new Set(['mujin']);

/**
 * The stand-in for a character with no picture yet: a heavy, broad-shouldered figure from the chest
 * up, lit from behind (his picture takes its place as soon as one is loaded).
 */
export function drawFigure(c: Ctx, theme: Theme, r: { x: number; y: number; w: number; h: number }, char: string): void {
  const col = theme.colors;
  // Proportions by the width, standing on the bottom edge; a tall frame shows more of the torso.
  const u = Math.min(r.w, r.h * 0.86), cx = r.x + r.w / 2, top = r.y + Math.max(u * 0.08, (r.h - u * 1.16) * 0.42);
  const P = (x: number, y: number): Pt => ({ x: cx + x * u, y: top + y * u });
  const head: Pt[] = [P(-0.12, 0.05), P(-0.06, 0), P(0.06, 0), P(0.12, 0.05), P(0.125, 0.18), P(0.1, 0.28), P(0.045, 0.335), P(-0.045, 0.335), P(-0.1, 0.28), P(-0.125, 0.18)];
  const low = (r.y + r.h - top) / u + 0.05;
  const torso: Pt[] = [
    P(-0.09, 0.27), P(-0.1, 0.36), P(-0.27, 0.43), P(-0.43, 0.5), P(-0.5, 0.64), P(-0.52, 0.86), P(-0.47, low), P(0.47, low),
    P(0.52, 0.86), P(0.5, 0.64), P(0.43, 0.5), P(0.27, 0.43), P(0.1, 0.36), P(0.09, 0.27),
  ];
  const ears: Pt[][] = EARED.has(char) ? [[P(-0.12, 0.07), P(-0.145, -0.1), P(-0.03, 0.01)], [P(0.12, 0.07), P(0.145, -0.1), P(0.03, 0.01)]] : [];
  const body = mix(col.bg, col.panelEdge, 0.36), rim = mix(col.accent, col.gold, 0.55);
  c.save();
  c.lineJoin = 'round';
  c.strokeStyle = rim;
  c.lineWidth = u * 0.022;
  c.globalAlpha = 0.85;
  for (const s of [torso, head, ...ears]) { trace(c, s); c.stroke(); }
  c.globalAlpha = 1;
  c.fillStyle = vgrad(c, top, r.y + r.h, [[0, mix(body, rim, 0.12)], [0.5, body], [1, col.bg]]);
  for (const s of [torso, ...ears, head]) { trace(c, s); c.fill(); }
  // The planes of the chest and the collar bones: a few lines, no face.
  c.strokeStyle = mix(body, rim, 0.3);
  c.lineWidth = u * 0.011;
  for (const s of [[P(-0.28, 0.47), P(-0.06, 0.5), P(0, 0.53), P(0.06, 0.5), P(0.28, 0.47)], [P(-0.35, 0.74), P(-0.2, 0.8), P(-0.02, 0.76)], [P(0.35, 0.74), P(0.2, 0.8), P(0.02, 0.76)], [P(0, 0.56), P(0, 0.92)], [P(-0.36, 0.52), P(-0.33, 0.68), P(-0.4, 0.84)], [P(0.36, 0.52), P(0.33, 0.68), P(0.4, 0.84)]]) {
    trace(c, s, false);
    c.stroke();
  }
  c.restore();
}

/** Texels per world px of the stand-in figure: a full-height standing at BAKE would cost a phone 16 MB for soft shapes. */
const FIGURE_TEXELS = 1.25;

/**
 * An image of the stand-in figure (drawFigure) for `char`, `w` x `h` world px with nothing behind it,
 * for the places a standing or a face goes: its top-left at (x, y).
 * @example container.add(addFigure(this, theme, 'mujin', -490, -1040, 980, 1040))
 */
export function addFigure(scene: Phaser.Scene, t: Theme, char: string, x: number, y: number, w: number, h: number): Phaser.GameObjects.Image {
  const key = bake(scene, `figure-${char}-${w}x${h}`, w, h, c => drawFigure(c, t, { x: 0, y: 0, w, h }, char), FIGURE_TEXELS);
  return scene.add.image(x, y, key).setOrigin(0).setScale(1 / FIGURE_TEXELS);
}

/**
 * Place `stage` (a backdrop's texture key) as the face of a card `w` x `h` world px of any cut-corner
 * shape (its edge left to the card's own frame), the night over its left side for the words. Returns the texture key: show it at scale 1 / BAKE.
 * @example this.add.image(0, 0, placeTexture(this, theme, 'lobby-goal', stageTexture(this, 'gym'), 576, 216, shape)).setOrigin(0).setScale(1 / BAKE)
 */
export function placeTexture(scene: Phaser.Scene, t: Theme, name: string, stage: string, w: number, h: number, shape: (w: number, h: number) => Pt[]): string {
  const col = t.colors;
  return bake(scene, `${name}-${stage}-${w}x${h}`, w, h, c => {
    const pic = pictureOf(scene, stage);
    within(c, insetPolygon(shape(w, h), t.shape.edge), () => {
      c.fillStyle = col.panel;
      c.fillRect(0, 0, w, h);
      if (pic) drawCover(c, pic, { x: 0, y: 0, w, h }, 0.55);
      const veil = c.createLinearGradient(0, 0, w, 0);
      for (const [at, a] of [[0, 0.94], [0.45, 0.8], [1, 0.3]] as const) veil.addColorStop(at, rgba(col.bg, a));
      c.fillStyle = veil;
      c.fillRect(0, 0, w, h);
    });
  });
}

/** How a portrait card is drawn: its outline, whose it is, and the dark band at its foot (a share of its height) for the words. */
export type PortraitOptions = { shape: (w: number, h: number) => Pt[]; char: string; art: string | null; focusY?: number; band?: number; brass?: number };

/**
 * A character's picture in a portrait card with a subtle rim, `w` x `h` world px, baked
 * once per game per `name`, picture and size.
 * Returns the texture key: show it at scale 1 / BAKE.
 * @example this.add.image(0, 0, portraitTexture(this, theme, 'party-slot', 336, 384, { shape, char, art })).setOrigin(0).setScale(1 / BAKE)
 */
export function portraitTexture(scene: Phaser.Scene, t: Theme, name: string, w: number, h: number, o: PortraitOptions): string {
  const col = t.colors, sh = t.shape, band = o.band ?? 0;
  return bake(scene, `${name}-${o.art ?? `figure-${o.char}`}-${w}x${h}`, w, h, c => {
    const outer = o.shape(w, h), face = insetPolygon(outer, sh.edge);
    fill(c, outer, rgba(col.paper, 0.39));
    paintFace(c, t, face, { x: 0, y: 0, w, h }, { char: o.char, pic: pictureOf(scene, o.art), focusY: o.focusY ?? 0 });
    if (band > 0) {
      within(c, face, () => {
        c.fillStyle = vgrad(c, h * (1 - band), h, [[0, rgba(col.bg, 0)], [0.5, rgba(col.bg, 0.72)], [1, rgba(col.bg, 0.94)]]);
        c.fillRect(0, h * (1 - band), w, h * band);
      });
    }
  });
}
