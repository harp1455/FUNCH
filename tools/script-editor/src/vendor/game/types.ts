// Copied from the game: src/core/types.ts (ScriptLine only). See README.md in this folder.

/** One line of a scene script (dialogue, background, portraits, choices). */
export type ScriptLine = {
  speaker?: string;
  text: string;
  bg?: string;
  cg?: string;
  /**
   * Characters who are on stage at this line (the speaker, or `[등장: …]` in an md). They stay on
   * stage from line to line until a change of place (`bg`), an `exit`, or a fourth character
   * pushes out the one who spoke longest ago; stageAt() lays them out by entry order (one in the
   * centre, two left and right, three left / centre / right), so `pos` is a hint it does not need.
   */
  portrait?: { char: string; pose?: string; pos: 'left' | 'center' | 'right' }[];
  /** Characters who leave the stage before this line (md `[퇴장: …]`); `*` clears the stage. */
  exit?: string[];
  choice?: { text: string; goto: number; set?: string[]; affection?: { char: string; delta: number } }[];
  end?: boolean;
  /** Index of the line that follows this one instead of the next in order (a branch rejoining). */
  goto?: number;
  /** A stage direction shown as a caption on the story screen. */
  direction?: string;
  /**
   * md `[음악: 이름]`: the music from this line on (story.ts musicAt, the last along the lines
   * read); '' is `[음악: 끄기]`, no music. A sound name (scriptMd.ts SOUND_NAME); the story plays
   * nothing new for any other value. Optional: an old build ignores it (spec 2026-12-30-sound-design).
   */
  music?: string;
  /** md `[효과음: 이름]`: sound effects, by name, played once as this line shows (not while skipping). */
  sfx?: string[];
  /** md `[화면: 흔들림]` / `[화면: 번쩍]`: the screen shakes, or flashes white, as this line shows (not while skipping). */
  screen?: ('shake' | 'flash')[];
};
