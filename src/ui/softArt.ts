// Soft art (통합 할 일 5): the blurred, darkened copy of a picture that a locked 결속 장면 card in
// 회상 shows as its tease (GalleryScene). The picture is shrunk to SOFT.small px across, which loses
// its detail, then drawn back up to the card's size with a canvas blur on top where the browser has
// canvas filters, covered with the night (`bg` at shape.cgSurroundDim) and a veil on the text's side
// (`bg` at shape.cgVeilAlpha, fading out to the right). Painted once per picture and size into its
// own texture and shown as a plain image: nothing is blurred per frame, no Phaser filter, no mask
// (the same way as StoryStage's soft copy round a CG). Only `import type` from Phaser: the pick
// order (lockedArtCandidates) is unit-tested in Node.
import type * as Phaser from 'phaser';
import { faceArt, type ArtPick, type ArtResolver } from './art';
import { bake, drawCover, pictureOf } from './bake';
import { rgba } from './color';
import type { Theme } from './theme';

/** What a locked card's picture area shows: the scene's thumbnail, the character's face, or neither (the hatch). */
export type LockedArtKind = 'thumb' | 'face' | 'none';

/** A picture a locked card could tease with, and what kind it is. */
export type LockedArtPick = { kind: Exclude<LockedArtKind, 'none'>; pick: ArtPick };

/**
 * The soft copy: shrunk to `small` px across, drawn back with a `blur` px canvas blur, painted at
 * `texels` texels per world px (a blurred picture needs few). `veilTo` is where the text-side veil
 * has faded out, as a share of the width from the left.
 */
const SOFT = { small: 48, blur: 6, texels: 0.5, veilTo: 0.75 } as const;

/** Where a scene thumbnail's crop sits (coverCrop focusY), as the open cards show it. */
export const THUMB_FOCUS = 0.38;

/**
 * The pictures a locked card of scene `sceneId` (character `char`, or null) could show, best first:
 * its thumbnail `thumb_<sceneId>`, then the character's face (art.ts faceArt). Whichever of them
 * can be read first is shown (softCover); with none, the card keeps its hatch.
 * @example lockedArtCandidates(textureResolver(this.textures), 'taeho_adult_2', 'taeho') // [{ kind: 'thumb', pick: { key: 'thumb_taeho_adult_2', focusY: 0.38 } }, …]
 */
export function lockedArtCandidates(resolve: ArtResolver, sceneId: string, char: string | null): LockedArtPick[] {
  const out: LockedArtPick[] = [];
  const thumb = resolve(`thumb_${sceneId}`);
  if (thumb) out.push({ kind: 'thumb', pick: { key: thumb, focusY: THUMB_FOCUS } });
  const face = char ? faceArt(resolve, char) : null;
  if (face) out.push({ kind: 'face', pick: face });
  return out;
}

/**
 * True when texture `key` has pixels a canvas can draw (bake.ts pictureOf), so softCover can paint
 * its soft copy.
 * @example const art = lockedArtCandidates(resolve, id, char).find(c => canSoften(this, c.pick.key));
 */
export function canSoften(scene: Phaser.Scene, key: string): boolean {
  const pic = pictureOf(scene, key);
  return pic !== null && pic.w > 0 && pic.h > 0;
}

/**
 * The soft, darkened copy of `pick` covering `w` x `h` world px (coverCrop by its focusY), baked once
 * per picture and size as `<key>~soft-<w>x<h>`. Returns the texture key, to show at scale
 * 1 / softTexels, or null when the picture's pixels cannot be read or painted (the caller keeps
 * its hatch).
 * @example const key = softCover(this, theme, { key: 'thumb_taeho_adult_2', focusY: 0.38 }, 408, 230);
 * if (key) card.addAt(this.add.image(0, 0, key).setOrigin(0).setScale(1 / softTexels), 0);
 */
export function softCover(scene: Phaser.Scene, theme: Theme, pick: ArtPick, w: number, h: number): string | null {
  const name = `${pick.key}~soft-${w}x${h}`;
  if (scene.textures.exists(name)) return name;
  const pic = pictureOf(scene, pick.key);
  if (pic === null || !(pic.w > 0 && pic.h > 0) || !(w > 0 && h > 0)) return null;
  const col = theme.colors, sh = theme.shape;
  try {
    // The small copy: the card's crop of the picture at SOFT.small px across.
    const small = document.createElement('canvas');
    small.width = SOFT.small;
    small.height = Math.max(1, Math.round((SOFT.small * h) / w));
    const sc = small.getContext('2d');
    if (!sc) return null;
    sc.imageSmoothingEnabled = true;
    sc.imageSmoothingQuality = 'high';
    drawCover(sc, pic, { x: 0, y: 0, w: small.width, h: small.height }, pick.focusY);
    return bake(scene, name, w, h, (c) => {
      c.fillStyle = col.panel;
      c.fillRect(0, 0, w, h);
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      // Drawn a little past the edges so the blur does not pull the panel in at the sides.
      const m = SOFT.blur * 2;
      if ('filter' in c) c.filter = `blur(${SOFT.blur}px)`;
      c.drawImage(small, -m, -m, w + 2 * m, h + 2 * m);
      if ('filter' in c) c.filter = 'none';
      c.fillStyle = rgba(col.bg, sh.cgSurroundDim);
      c.fillRect(0, 0, w, h);
      const veil = c.createLinearGradient(0, 0, w * SOFT.veilTo, 0);
      veil.addColorStop(0, rgba(col.bg, sh.cgVeilAlpha));
      veil.addColorStop(1, rgba(col.bg, 0));
      c.fillStyle = veil;
      c.fillRect(0, 0, w, h);
    }, SOFT.texels);
  } catch (e) {
    console.warn(`softArt: could not soften ${pick.key}`, e);
    return null;
  }
}

/** Texels per world px of a soft copy: show softCover's texture at scale 1 / softTexels. */
export const softTexels = SOFT.texels;
