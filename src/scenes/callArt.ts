import type * as Phaser from 'phaser';
import { battleArt, type ArtResolver } from '../ui/art';
import { bake, drawFigure } from '../ui/bake';
import { rgba } from '../ui/color';
import { viewArea } from '../ui/layout';
import { fill, light, noise, vgrad } from '../ui/paint';
import type { Theme } from '../ui/theme';

/** A single screen print behind the entire cast. The solo spotlight faces the copy. */
export function backdrop(scene: Phaser.Scene, t: Theme, group: boolean): Phaser.GameObjects.Image {
  const v = viewArea(scene), col = t.colors;
  const key = bake(scene, group ? 'call-team' : 'call-solo', 1920, 960, c => {
    const x = group ? 960 : 1300, y = 395, hue = group ? col.blue : col.shock, rand = noise(42);
    c.fillStyle = vgrad(c, 0, 960, [[0, col.ink], [0.42, hue], [1, col.ink]]);
    c.fillRect(0, 0, 1920, 960);
    light(c, x, y, 830, [[0, group ? col.ice : col.flare], [1, rgba(hue, 0)]]);
    c.save();
    c.translate(x, y);
    if (group) {
      for (let i = 0; i < 160; i++) {
        c.rotate(Math.PI / 80);
        const r = 160 + rand() * 700;
        fill(c, [{x: r, y: 0}, {x: 1400, y: -10}, {x: 1400, y: 24 * rand()}], rgba(i % 3 ? col.ink : col.ice, 0.1 + rand() * 0.42));
      }
    } else {
      c.beginPath();
      c.arc(0, 0, 360, 0, Math.PI * 2);
      c.fillStyle = col.flare;
      c.fill();
      c.rotate(-0.13);
      for (let i = 0; i < 100; i++) {
        const h = rand() * 1200 - 600;
        fill(c, [{x: -1800, y: h}, {x: rand() * 1600 - 600, y: h}, {x: -1800, y: h + rand() * 42}], rgba(col.ink, rand() * 0.7));
      }
    }
    c.restore();
    c.fillStyle = rgba(col.ink, 0.4);
    for (let j = 0; j < 960; j += 12) for (let i = 0; i < 1920; i += 12) {
      const r = (Math.abs(i - x) / 1200 + Math.abs(j - y) / 650 - 0.65) * 5;
      if (r <= 0) continue;
      c.beginPath();
      c.arc(i + j % 24 / 2, j, Math.min(5, r), 0, 2 * Math.PI);
      c.fill();
    }
  }, 1);
  return scene.add.image(960, 540, key).setDisplaySize(v.w, v.h);
}

/** Anchor on the head, independent of the transparent margins of the two wide illustrations. */
export function pose(scene: Phaser.Scene, t: Theme, art: ArtResolver, char: string, tall = false): Phaser.GameObjects.Image {
  const wide = !tall && art(`cutin_${char}`);
  const key = wide || battleArt(art, char) || bake(scene, `pose-${char}`, 560, 840, c => {
    drawFigure(c, t, { x: 0, y: 0, w: 560, h: 840 }, char);
  }, 1);
  const focus = char === 'taeho' ? t.shape.taehoFocus : char === 'ijun' ? t.shape.ijunFocus : 0.5;
  return scene.add.image(0, 0, key).setOrigin(wide ? focus : 0.5, 0);
}
