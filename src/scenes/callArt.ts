import type * as Phaser from 'phaser';
import { battleArt, type ArtResolver } from '../ui/art';
import { bake, drawFigure } from '../ui/bake';
import { viewArea } from '../ui/layout';
import { stageTexture } from '../ui/stage';
import type { Theme } from '../ui/theme';

/** A cut-in's backdrop: its own picture, else the `place` they fight in. Cropping from the centre keeps the rail level. */
export function backdrop(scene: Phaser.Scene, group: boolean, place: string): Phaser.GameObjects.Image {
  const v = viewArea(scene);
  const special = group ? 'bg_rally' : 'bg_ultimate';
  const key = scene.textures.exists(special) ? special : stageTexture(scene, place);
  const img = scene.add.image(960, 540, key);
  return img.setScale(Math.max(v.w / img.width, v.h / img.height) * (group ? 1.32 : 1.08));
}

/** Anchor on the head, independent of the transparent margins of the two wide illustrations. */
export function pose(scene: Phaser.Scene, t: Theme, art: ArtResolver, char: string): Phaser.GameObjects.Image {
  const wide = art(`cutin_${char}`);
  const key = wide || battleArt(art, char) || bake(scene, `pose-${char}`, 560, 840, c => {
    drawFigure(c, t, { x: 0, y: 0, w: 560, h: 840 }, char);
  }, 1);
  const focus = ({ taeho: t.shape.taehoFocus, ijun: t.shape.ijunFocus, mujin: t.shape.mujinFocus } as Record<string, number>)[char] ?? 0.5;
  return scene.add.image(0, 0, key).setOrigin(wide ? focus : 0.5, 0);
}
