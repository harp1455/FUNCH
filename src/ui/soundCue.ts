// The way a screen or a ui part asks for a moment's effect (통합 할 일 13 PR 3, spec rule 12): a
// game event, heard once by BootScene, which hands it to the sound player (platform/sound.ts cue:
// data/sounds.json `sfx` names the file). So src/ui never reaches the player itself
// (.claude/rules/ui-code.md: UI sounds go through the audio event system), and with no player (before
// Boot made it) nothing sounds. Only types come from Phaser, so this runs under Vitest.
import type * as Phaser from 'phaser';
import type { SfxKey } from '../core/sound';

/** The game event a cue goes out on: (key, out), where the hearer puts the started effect's handle in `out.handle`. */
export const SOUND_CUE = 'funch-sound-cue';

/** A started effect that can be cut short (platform/sound.ts SfxHandle). */
export type CueHandle = { stop: (fadeMs?: number) => void };

/** What a cue's hearer fills in. */
export type CueOut = { handle: CueHandle | null };

/**
 * Asks for moment `key`'s effect now; returns the started effect (to cut it short, a skipped
 * cut-in), or null when nothing sounded (none installed, 끄기, not decoded yet, the gap, no player).
 * The event is synchronous, so the handle is there when this returns.
 * @example soundCue(this, 'ui.tap');
 * @example this.cutSound = soundCue(this.scene, 'battle.ult'); … this.cutSound?.stop();
 */
export function soundCue(scene: Phaser.Scene, key: SfxKey): CueHandle | null {
  const out: CueOut = { handle: null };
  scene.sys.game.events.emit(SOUND_CUE, key, out);
  return out.handle;
}
