import type * as Phaser from 'phaser';
import { bake, pictureOf } from './bake';

/** The skills' sheet, four a character: the order of the cells. */
const SKILLS = [
  ['taeho_strike', 'taeho_hold', 'taeho_wall', 'taeho_backdraft'],
  ['ijun_strike', 'ijun_rush', 'ijun_hook', 'ijun_duck'],
  ['doyun_strike', 'doyun_tune', 'doyun_needle', 'doyun_all'],
  ['mujin_strike', 'mujin_beast', 'mujin_rend', 'mujin_howl'],
  ['giseok_strike', 'giseok_press', 'giseok_slam', 'giseok_anchor'],
];

/**
 * The traits' sheet (guide 08): a character's first three traits, then his ultimate. The traits after
 * level 6 (통합 할 일 15의 3) are not on it: the board shows them with the trait mark until a sheet does.
 */
const TRAITS = [
  ['taeho_fireproof', 'taeho_rescue', 'taeho_last', 'taeho_ult'],
  ['ijun_weave', 'ijun_finish', 'ijun_streak', 'ijun_ult'],
  ['doyun_scan', 'doyun_mend', 'doyun_rounds', 'doyun_ult'],
  ['mujin_nose', 'mujin_scar', 'mujin_hide', 'mujin_ult'],
  ['giseok_mass', 'giseok_aura', 'giseok_veteran', 'giseok_ult'],
];

/** The picture sheets by texture key: white ink on black, 4 columns by 5 rows. */
export const ICON_SHEETS: Readonly<Record<string, readonly (readonly string[])[]>> = { skill_ink: SKILLS, trait_ink: TRAITS };

/**
 * The illustrated mark of a skill or a trait, or null while it has none: its own picture
 * `skill_<id>`, else its cell of a loaded sheet, cut out once.
 * @example const key = skillIcon(this, 'taeho_wall');
 */
export function skillIcon(scene: Phaser.Scene, id: string): string | null {
  if (scene.textures.exists('skill_' + id)) return 'skill_' + id;
  for (const [sheet, rows] of Object.entries(ICON_SHEETS)) {
    const j = rows.findIndex(row => row.includes(id));
    if (j < 0) continue;
    const atlas = pictureOf(scene, sheet);
    return atlas && bake(scene, 'skill-' + id, 192, 192, c => {
      const w = atlas.w / rows[j].length, h = atlas.h / rows.length;
      c.drawImage(atlas.src, rows[j].indexOf(id) * w + 2, j * h + 2, w - 4, h - 4, 0, 0, 192, 192);
      const data = c.getImageData(0, 0, 192, 192), d = data.data;
      for (let p = 0; p < d.length; p += 4) d[p + 3] = Math.min(255, Math.max(0, Math.max(d[p], d[p + 1], d[p + 2]) - 35) * 2);
      c.putImageData(data, 0, 0);
    }, 1);
  }
  return null;
}

/** Cuts out every skill's mark ahead of a battle, so no turn waits for one. */
export function readySkillIcons(scene: Phaser.Scene): void {
  SKILLS.flat().forEach(id => skillIcon(scene, id));
}
