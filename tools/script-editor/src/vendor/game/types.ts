// Copied from the game: src/core/types.ts (ScriptLine only). See README.md in this folder.
/** One line of a scene script (dialogue, background, portraits, choices). */
export type ScriptLine = {
  speaker?: string;
  text: string;
  bg?: string;
  cg?: string;
  portrait?: { char: string; pose?: string; pos: 'left' | 'center' | 'right' }[];
  choice?: { text: string; goto: number; set?: string[]; affection?: { char: string; delta: number } }[];
  end?: boolean;
  /** Index of the line that follows this one instead of the next in order (a branch rejoining). */
  goto?: number;
  /** A stage direction shown as a caption on the story screen. */
  direction?: string;
};
