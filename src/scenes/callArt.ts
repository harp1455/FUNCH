import type * as Phaser from 'phaser';
import { battleArt, type ArtResolver } from '../ui/art';
import { bake, drawFigure } from '../ui/bake';
import { viewArea } from '../ui/layout';
import type { Theme } from '../ui/theme';

/** Match the perspective on the battlefield. Cropping from the centre keeps the rail level. */
export function backdrop(scene: Phaser.Scene, t: Theme, group: boolean): Phaser.GameObjects.Image {
  const v = viewArea(scene);
  const special = group ? 'bg_rally' : 'bg_ultimate';
  const key = scene.textures.exists(special) ? special : scene.textures.exists('bg_redevelopment') ? 'bg_redevelopment' : 'city_run';
  const img = scene.add.image(960, 540, key);
  return img.setScale(Math.max(v.w / img.width, v.h / img.height) * (group ? 1.32 : 1.08));
}

/** Anchor on the head, independent of the transparent margins of the two wide illustrations. */
export function pose(scene: Phaser.Scene, t: Theme, art: ArtResolver, char: string): Phaser.GameObjects.Image {
  const wide = art(`cutin_${char}`);
  const key = wide || battleArt(art, char) || bake(scene, `pose-${char}`, 560, 840, c => {
    drawFigure(c, t, { x: 0, y: 0, w: 560, h: 840 }, char);
  }, 1);
  const focus = char === 'taeho' ? t.shape.taehoFocus : char === 'ijun' ? t.shape.ijunFocus : 0.5;
  return scene.add.image(0, 0, key).setOrigin(wide ? focus : 0.5, 0);
}
