// Each screen's music (통합 할 일 13, spec 2026-12-30-sound-design rule 7): a screen asks for the
// piece data/sounds.json gives it as it opens, so what plays never depends on the way there. The
// same piece as the last screen's keeps playing; one that is not installed stops the music. The
// story asks for its own (StoryScene syncMusic: the script's `[음악: …]`, else the table's `story`).
import type * as Phaser from 'phaser';
import { SOUND_TABLE, type MusicScreen } from '../core/sound';
import { getCtx } from './ctx';

/**
 * Asks the sound player for `screen`'s music.
 * @example screenMusic(this, 'lobby'); // in LobbyScene.create
 */
export function screenMusic(scene: Phaser.Scene, screen: MusicScreen): void {
  getCtx(scene).sound.music(SOUND_TABLE.music[screen]);
}
