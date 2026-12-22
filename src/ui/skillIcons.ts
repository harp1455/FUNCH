import type * as Phaser from 'phaser';
import { bake, pictureOf } from './bake';

/** The same illustrated marks appear in training and on the battlefield. */
export function skillIcons(scene: Phaser.Scene): Map<string, string> {
  const symbols = new Map<string, string>();
  const atlas = pictureOf(scene, 'skill_ink');
  const rows = [
    ['taeho_strike', 'taeho_hold', 'taeho_wall', 'taeho_backdraft'],
    ['ijun_strike', 'ijun_rush', 'ijun_hook', 'ijun_duck'],
    ['doyun_strike', 'doyun_tune', 'doyun_needle', 'doyun_all'],
    ['mujin_strike', 'mujin_beast', 'mujin_rend', 'mujin_howl'],
    ['giseok_strike', 'giseok_press', 'giseok_slam', 'giseok_anchor'],
  ];
  if (atlas) rows.forEach((row, j) => row.forEach((id, i) => {
    const tex = bake(scene, 'skill-' + id, 192, 192, c => {
      const w = atlas.w / 4, h = atlas.h / 5;
      c.drawImage(atlas.src, i * w + 2, j * h + 2, w - 4, h - 4, 0, 0, 192, 192);
      const data = c.getImageData(0, 0, 192, 192), d = data.data;
      for (let p = 0; p < d.length; p += 4) d[p + 3] = Math.min(255, Math.max(0, Math.max(d[p], d[p + 1], d[p + 2]) - 35) * 2);
      c.putImageData(data, 0, 0);
    }, 1);
    symbols.set(id, tex);
  }));
  return symbols;
}
