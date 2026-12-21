/** Shared data types for the content pack and core rules. No Phaser imports. */

/** Six combat stats shared by characters, enemies, augments and upgrades. */
export type StatBlock = { hp: number; atk: number; def: number; spd: number; crit: number; reflect: number };

/** A gate on progression, evaluated against the player's progress. */
export type Condition =
  | { kind: 'quest'; id: string }
  | { kind: 'stat'; char: string; stat: keyof StatBlock; gte: number }
  | { kind: 'affection'; char: string; gte: number }
  | { kind: 'flag'; id: string }
  | { kind: 'sceneSeen'; id: string };

/** A playable character. */
export type CharacterDef = {
  id: string;
  name: string;
  /** Short forms the story calls this character by (e.g. 태호 for 강태호); the script parser maps them to the id. */
  aka?: string[];
  /**
   * What must hold for this character to join the roster; all of them (see joinedIds in progress.ts).
   * Absent or empty: the character is there from the first game.
   */
  joins?: Condition[];
  base: StatBlock;
  skills: string[];
  /**
   * The character's ultimate (필살기): a skill id, not one of `skills`. Used only on the ally's
   * own turn with a full gauge; its cooldown is ignored (spec 2026-12-20-battle-ultimate §1).
   * Optional: a character without one never shows the ultimate button.
   */
  ultimate?: string;
  outfits: { id: string; requires: Condition[] }[];
  portrait: string;
};

/** A battle skill used by characters and enemies. */
export type SkillDef = {
  id: string;
  name: string;
  target: 'enemy' | 'allEnemies' | 'ally' | 'self';
  power: number;
  kind: 'damage' | 'heal' | 'guard';
  cooldown: number;
};

/** An enemy; `pattern` is the list of skill ids it uses in order, repeating. */
export type EnemyDef = { id: string; name: string; base: StatBlock; pattern: string[] };

/** A between-battle augment choice. */
export type AugmentDef = {
  id: string;
  name: string;
  text: string;
  mods: Partial<StatBlock>;
  tags: string[];
  rarity: 'common' | 'rare' | 'epic';
};

/** A hunt run: a list of battles, each a group of enemy ids. */
export type RunDef = {
  id: string;
  /** What the hunt is called (e.g. 머슬팩토리); `runTitle` shows "<name> 토벌". Absent: the chapter's slot title. */
  name?: string;
  battles: string[][];
  augmentChoices: number;
  rewards: { exp: number; currency: number };
  completesQuest?: string;
  /**
   * The story scene a won run goes on to, from the result screen, while that scene is unseen (e.g.
   * the scene after beating 폭주한 무진, where he joins). Absent: the result screen goes back to the lobby.
   */
  next?: { scene: string };
};

/** A story or adult scene; `script` is a key of `ContentPack.scripts`. */
export type SceneDef = {
  id: string;
  kind: 'story' | 'adult';
  char?: string;
  stage?: number;
  requires: Condition[];
  script: string;
  /** Display title for a scene no chapter lists (e.g. the prologue). */
  title?: string;
  /** Where the first play of this scene goes on: another scene, or a run's party screen. A replay never chains. */
  next?: { scene: string } | { run: string };
  onComplete: {
    statBonus?: { char: string; mods: Partial<StatBlock> };
    setFlags?: string[];
    affection?: { char: string; delta: number };
  };
};

/** A chapter: an ordered node list, plus what unlocks the next chapter. */
export type ChapterDef = {
  id: string;
  title: string;
  nodes: { id: string; type: 'scene' | 'run' | 'minigame' | 'interact'; ref: string; requires: Condition[] }[];
  nextRequires: Condition[];
};

/** A permanent stat upgrade track bought with currency. */
export type UpgradeDef = { stat: keyof StatBlock; perLevel: number; costBase: number; costGrowth: number; maxLevel: number };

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
};

/** A complete content pack. Packs merge by id; later packs win. */
export type ContentPack = {
  id: string;
  version: string;
  characters: Record<string, CharacterDef>;
  skills: Record<string, SkillDef>;
  enemies: Record<string, EnemyDef>;
  augments: Record<string, AugmentDef>;
  runs: Record<string, RunDef>;
  scenes: Record<string, SceneDef>;
  chapters: Record<string, ChapterDef>;
  upgrades: UpgradeDef[];
  scripts: Record<string, ScriptLine[]>;
};
