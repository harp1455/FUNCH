// Title: a temporary screen, an empty background and the game's name. Real UI arrives with the theme.
import * as Phaser from 'phaser';
import config from '../../data/config.json';
import { SAFE, centerCamera, viewArea } from '../ui/layout';

// Temporary: fonts are chosen in Task 10 (data/theme.json). Until then, a serif stack rather than bare sans-serif.
const TEMP_FONT = "'Noto Serif CJK KR', 'Noto Serif KR', 'Hiragino Mincho ProN', Georgia, serif";

/** The title screen. */
export class TitleScene extends Phaser.Scene {
  constructor() { super('Title'); }

  create(): void {
    centerCamera(this);
    const v = viewArea(this);
    this.add.rectangle(v.x, v.y, v.w, v.h, 0x14171f).setOrigin(0);
    this.add.text(SAFE.w / 2, SAFE.h / 2 - 40, 'FUNCH', {
      fontFamily: TEMP_FONT, fontSize: '160px', color: '#e8e2d0',
    }).setOrigin(0.5);
    this.add.text(SAFE.w / 2, SAFE.h - 60, `v${config.meta.appVersion}`, {
      fontFamily: TEMP_FONT, fontSize: '28px', color: '#7d8190',
    }).setOrigin(0.5);
  }
}
