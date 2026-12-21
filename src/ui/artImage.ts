// Draws a loaded picture into a box on a screen: scaled to cover the box and cropped to it
// (src/ui/art.ts coverCrop), so a portrait well, a chip or a party slot shows the right part of
// a bust or a standing. A crop, not a mask: masks cost a render pass each on a phone.
import type * as Phaser from 'phaser';
import { coverCrop, type ArtPick } from './art';

/**
 * Adds picture `pick.key` covering box `r` (in the coordinates of whatever it is then added to),
 * cropped to it with `pick.focusY`.
 * @example card.add(addCoverArt(scene, face, { x: 12, y: 12, w: 120, h: 120 }))
 */
export function addCoverArt(scene: Phaser.Scene, pick: ArtPick, r: { x: number; y: number; w: number; h: number }): Phaser.GameObjects.Image {
  const img = scene.add.image(0, 0, pick.key).setOrigin(0, 0);
  const c = coverCrop(img.width, img.height, r, pick.focusY);
  return img.setScale(c.scale).setCrop(c.x, c.y, c.w, c.h).setPosition(r.x - c.x * c.scale, r.y - c.y * c.scale);
}
