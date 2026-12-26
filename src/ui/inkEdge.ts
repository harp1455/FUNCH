// Where a picture's drawing actually begins inside its frame: a painted foe has FOE_MARGIN round
// its figure and a loaded picture can have empty edges, so the frame's edge is not where its claws
// or glow end. The lobby's goal card keeps its 다음 line clear of the boss with this (LobbyScene).
import type * as Phaser from 'phaser';
import { pictureOf } from './bake';

/** The sample grid a picture is shrunk to before its pixels are read (columns, rows). */
const SAMPLE = { w: 128, h: 128 } as const;
/** An alpha (0 to 255) at or above which a sampled pixel counts as drawn. */
const SOLID = 32;

/** Results by picture source: a texture's pixels do not change once painted or loaded. */
const known = new WeakMap<object, number>();

/**
 * The share (0 to 1) of texture `key`'s width left of its first column with a drawn pixel. 0 when
 * there is no such texture, its pixels cannot be read (a picture from another origin), or it is
 * empty, so a caller that keeps clear of `frame left + share x width` is never closer than the
 * frame's own edge allows. Read once per picture, on a 128 x 128 sample.
 * @example const drawnLeft = img.x - img.displayWidth * img.originX + inkLeft(this, img.texture.key) * img.displayWidth;
 */
export function inkLeft(scene: Phaser.Scene, key: string): number {
  const pic = pictureOf(scene, key);
  if (!pic || pic.w === 0 || pic.h === 0) return 0;
  const seen = known.get(pic.src as object);
  if (seen !== undefined) return seen;
  let share = 0;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE.w;
    canvas.height = SAMPLE.h;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (c) {
      c.drawImage(pic.src, 0, 0, SAMPLE.w, SAMPLE.h);
      const px = c.getImageData(0, 0, SAMPLE.w, SAMPLE.h).data;
      let first: number = SAMPLE.w;
      for (let y = 0; y < SAMPLE.h; y++) {
        for (let x = 0; x < first; x++) if (px[(y * SAMPLE.w + x) * 4 + 3] >= SOLID) { first = x; break; }
      }
      share = first < SAMPLE.w ? first / SAMPLE.w : 0;
    }
  } catch {
    share = 0; // a tainted canvas: keep to the frame
  }
  known.set(pic.src as object, share);
  return share;
}
