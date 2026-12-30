/** Shared data types for the content pack and core rules. No Phaser imports. */

/** Six combat stats shared by characters, enemies, augments and upgrades. */
export type StatBlock = { hp: number; atk: number; def: number; spd: number; crit: number; reflect: number };

/**
 * A gate on progression, evaluated against the player's progress. `level`, `clear` and `medal`
 * (통합 할 일 15; spec 2026-12-30-hunt-records-design §1.6) go in the APK's base data only: an older
 * build does not know them and would drop a fetched pack that uses one.
 * - `level`: the character's level from 토벌 experience (core/growth.ts levelOf) is gte or more.
 * - `clear`: run `run` was won gte times or more (progress.ts HuntRecord.clears).
 * - `medal`: gte or more of run `run`'s medals were ever earned on it (HuntRecord.medals).
 */
export type Condition =
  | { kind: 'quest'; id: string }
  | { kind: 'stat'; char: string; stat: keyof StatBlock; gte: number }
  | { kind: 'affection'; char: string; gte: number }
  | { kind: 'flag'; id: string }
  | { kind: 'sceneSeen'; id: string }
  | { kind: 'level'; char: string; gte: number }
  | { kind: 'clear'; run: string; gte: number }
  | { kind: 'medal'; run: string; gte: number };

/**
 * What a character needs to learn a skill or a trait (core/growth.ts): his level from 토벌 experience,
 * and/or how many 강화 steps he has had in all. Both given: both are needed.
 */
export type LearnAt = { level?: number; trained?: number };

/** A character's lasting trait (spec §5), e.g. a firefighter's 내화: always on once learned. */
export type TraitDef = LearnAt & {
  id: string;
  name: string;
  text: string;
  /** Rule changes, for him alone (PerkKey says which reach the team). */
  perks?: Perks;
  /** The share of an element's damage he does not take (0.6 = -60%). */
  resist?: Partial<Record<Element, number>>;
};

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
  /** Skills he learns later, in learning order (core/growth.ts); none of `skills` or `ultimate`. */
  learns?: (LearnAt & { skill: string })[];
  /** Lasting traits he learns, in learning order. */
  traits?: TraitDef[];
  outfits: { id: string; requires: Condition[] }[];
  portrait: string;
};

/** How an attack lands (spec 2026-12-22-battle-break): 강타 (a heavy blow), 연타 (fast blows), 제압 (a grapple). */
export type AttackType = 'strike' | 'rush' | 'grip';

/** What an enemy's attack is made of, for the allies' resistances (spec §5): 불, 쇳덩이, 발톱. */
export type Element = 'fire' | 'metal' | 'claw';

/**
 * A battle skill used by characters and enemies. The optional fields came with the break rules
 * (spec 2026-12-22-battle-break); a skill without them plays as it did before.
 */
export type SkillDef = {
  id: string;
  name: string;
  target: 'enemy' | 'allEnemies' | 'ally' | 'allAllies' | 'self';
  /** Damage and heal: times the actor's attack. */
  power: number;
  /** `charge` (enemies only): gathers strength this turn; the next skill of its pattern is the big one. */
  kind: 'damage' | 'heal' | 'guard' | 'charge';
  cooldown: number;
  /** One line on what it does, for the skill board. Absent: "<target> · <kind>". */
  text?: string;
  /** Damage: its attack type; a target weak to it takes more and loses 자세. Absent: never a weakness. */
  type?: AttackType;
  /** Damage: 자세 it takes from a weak target (default 1). */
  breaks?: number;
  /** Damage: takes 자세 from any target, weak or not (the ultimates). */
  pierce?: boolean;
  /** What using it does to the team's 열기: a basic attack +1, a stronger skill -1 or -2 (it needs that much). */
  heat?: number;
  /** Damage: how many blows the hit is shown as (default 1); the damage is the same. */
  hits?: number;
  /** Guard: a stance held until the actor's next turn, in which he also takes the one-target attacks aimed at his team. */
  cover?: boolean;
  /** Guard: a stance held until the actor's next turn, in which he strikes every attacker back with this much of his attack. */
  counter?: number;
  /** Damage: what the attack is made of; a target resisting it takes less. */
  element?: Element;
  /** Damage: this share of the damage dealt comes back to the actor as hp. */
  drain?: number;
};

/** An enemy; `pattern` is the list of skill ids it uses in order, repeating. */
export type EnemyDef = {
  id: string;
  name: string;
  base: StatBlock;
  pattern: string[];
  /** The attack types it is weak to. */
  weak?: AttackType[];
  /** Its 자세: how many weak points of damage it stands before it is broken. Absent or 0: it cannot be broken. */
  posture?: number;
  /** At or below this share of its hp it goes on with another pattern, its 자세 restored (once per battle). */
  rage?: { at: number; pattern: string[] };
};

/**
 * What an augment changes besides the stats. Values of the same key add up over a run's augments
 * and its set bonuses; every one is 0 without them.
 *   strikeDmg, rushDmg, gripDmg   more damage with that attack type (0.25 = +25%)
 *   breaks        more 자세 taken by every hit that takes any
 *   downDmg       more damage to a broken enemy
 *   rallyDmg      more damage in 전원 협공
 *   ultDmg        more ultimate damage
 *   ultStart      gauge every ally starts each battle with, on top of what it carries
 *   heatMax, heatStart, heatOnBreak   the team's 열기: its cap, at a battle's start, on a break
 *   openGuard     1: every ally starts each battle guarding
 *   counter       a guarding ally hit by an attack strikes back with this much of its attack
 *   leech         this share of the damage dealt to a broken enemy comes back as hp
 *   grit          more damage while the attacker is at half hp or less
 *   endure        1: once per battle an ally that would fall stays at 1 hp
 *   rest          more hp back between battles (0.15 = 15% of max hp)
 *   firstHit      the first hit an ally takes each battle does this much less (0.8 = -80%)
 *   mend          more hp from the actor's heals
 *   killHeat      열기 for bringing an enemy down
 *   coverHeal     stepping in for a teammate gives this share of max hp back
 *   aura          enemies' attacks do this much less while the ally stands
 *   ultGain       more ultimate gauge per action
 * A character's trait (TraitDef) uses the same keys for himself alone; heatMax, heatStart,
 * heatOnBreak and aura reach the whole team either way.
 */
export type PerkKey =
  | 'strikeDmg' | 'rushDmg' | 'gripDmg' | 'breaks' | 'downDmg' | 'rallyDmg' | 'ultDmg' | 'ultStart'
  | 'heatMax' | 'heatStart' | 'heatOnBreak' | 'openGuard' | 'counter' | 'leech' | 'grit' | 'endure' | 'rest'
  | 'firstHit' | 'mend' | 'killHeat' | 'coverHeal' | 'aura' | 'ultGain';
export type Perks = Partial<Record<PerkKey, number>>;

/** A between-battle augment choice. */
export type AugmentDef = {
  id: string;
  name: string;
  text: string;
  mods: Partial<StatBlock>;
  /** Rule changes besides the stats (core/perks.ts). */
  perks?: Perks;
  /** Tags count toward the set bonuses of data/synergies.json. */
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
  /** The run opens with an augment pick, before its first battle. */
  openingPick?: boolean;
  /** The battle background, by name (src/ui/stage.ts stageTexture, src/ui/stagePaint.ts stageLook); an unknown or absent name shows the street (old_ring: the gym). */
  stage?: string;
  /** Rounds, over all its battles, within which a won run earns the speed medal (core/grade.ts). */
  par?: number;
  rewards: { exp: number; currency: number };
  completesQuest?: string;
  /**
   * The story scene a won run goes on to, from the result screen, while that scene is unseen (e.g.
   * the scene after beating 폭주한 무진, where he joins). Absent: the result screen goes back to the lobby.
   */
  next?: { scene: string };
  /**
   * The story scene the party screen's 출격 plays first, before the run's opening pick, while that
   * scene is unseen and playable (story.ts runIntro; e.g. the first hunt's 「첫 출동」, which tells of
   * 증폭 and 증강). Its end goes on into the run; leaving it goes back to the party screen. It never
   * plays on 다시 토벌 from the result screen. Absent: 출격 starts the run at once.
   */
  intro?: { scene: string };
  /**
   * 고정 출격 (통합 할 일 8): the companions who always sortie on this hunt, by character id, 1 to
   * PACK_LIMITS.fixed of them; they win over the `fixed` of the chapter that lists the run (party.ts
   * fixedMembers). Optional: an old build ignores it.
   */
  fixed?: string[];
  /**
   * Once this run's quest (`completesQuest`) is done, the run of this id goes out instead from the
   * lobby side (core/rematch.ts huntRunId: the lobby's primary, the story list's 다시 토벌, the goal
   * card's boss), e.g. 재개발 구역 정리 for 재개발 구역 once 무진 has joined (spec
   * 2026-12-26-chapter-advance-design §6). The named run has no rematch, next, intro or quest of its
   * own (content.ts). Optional: an old build ignores it and sends this run out again.
   */
  rematch?: string;
  /**
   * 전담 의뢰 (통합 할 일 14): this run is the personal commission of the companion of this
   * character id, who sorties on it (he must be in `fixed`, content.ts). It is off the main path:
   * the lobby's main button, its 출격 run and replay and the 본편 count leave it out, and in the lobby
   * it is picked only from its chapter row (kind 의뢰, runTitle "<name> 의뢰", of a companion on the
   * roster); once out, the result screen's 다시 토벌 / 다시 소탕 / 편성으로 send it out again as for
   * any run (spec 2026-12-30-commissions-design).
   * Optional: an old build ignores it and counts the run as a hunt of the main path.
   */
  commission?: string;
};

/**
 * What kind of 토벌 뒤 이벤트 an episode scene is (통합 할 일 8, core/episodes.ts): `story`, a story
 * event that follows a won run of one of `runs`; `place`, an event of the place (a service scene,
 * a moment of closeness) that follows a won run at `place` or of one of `runs`; `attack`, a mutant
 * falls on a companion (an adult scene), after a won or a lost run there, once the companion's
 * first 결속 장면 has been seen. The 염 it pressed into him makes his heat worse, and the event
 * releases it (a companion or the 담당관 rescues him), so its first full view sets his 히트 to 0.
 */
export type EpisodeType = 'story' | 'place' | 'attack';

/**
 * When the result screen offers an episode scene (SceneDef kind `episode`). Not a season event
 * (EventDef, core/events.ts): an episode is a scene the hunts lead to.
 */
export type EpisodeDef = {
  type: EpisodeType;
  /** The hunts (RunDef ids) it follows. */
  runs?: string[];
  /** The place it happens in: it follows every hunt whose `stage` is this (place and attack). */
  place?: string;
  /**
   * Companions who must have gone on the hunt for it to follow, besides the scene's own `char`
   * (who always must): for an event of several companions, which names no `char`.
   */
  cast?: string[];
};

/**
 * One change to a character's 히트 (Progress.fatigue) that a scene's first full view makes
 * (SceneDef onComplete.heat): `delta` is added to `char`'s gauge, kept within 0..tuning overheatAt.
 */
export type HeatChange = { char: string; delta: number };

/**
 * A story, adult or episode scene; `script` is a key of `ContentPack.scripts`. An `episode` is an
 * 이벤트 장면 (통합 할 일 8): played after a hunt when its `episode` says so (core/episodes.ts), seen
 * again in 회상, never by 과열 진정, never a chapter node, and its first view raises no stat.
 * The first full view of an adult scene (a 결속 장면), or of an `attack` episode (the heat is
 * released inside the event), sets its `char`'s 히트 (Progress.fatigue) to 0 (story.ts finishStory,
 * releasedBy); a replay or a stand-in never does.
 */
export type SceneDef = {
  id: string;
  kind: 'story' | 'adult' | 'episode';
  char?: string;
  stage?: number;
  requires: Condition[];
  script: string;
  /** Display title for a scene no chapter lists (e.g. the prologue). */
  title?: string;
  /** Where the first play of this scene goes on: another scene, or a run's party screen. A replay never chains. */
  next?: { scene: string } | { run: string };
  /**
   * An episode's place among the hunts (kind `episode` only): which result screen offers it. An
   * episode without one is never offered after a hunt (회상 still lists it).
   */
  episode?: EpisodeDef;
  onComplete: {
    statBonus?: { char: string; mods: Partial<StatBlock> };
    setFlags?: string[];
    affection?: { char: string; delta: number };
    /**
     * Added once, on the first full view, to characters' 히트 gauges (Progress.fatigue, the 과열
     * gauge of core/care.ts; NOT the battle's team 열기, BattleState.heat): one change, or a list of
     * them applied in order (story.ts sceneHeat), after the release a 결속 장면 or an attack episode
     * gives (story.ts finishStory), each kept within 0..tuning overheatAt. Each delta is a whole
     * number; a negative one is a release by someone else (another 점화자), and one of overheatAt
     * or more brings him to 과열 (「첫 과열」: 태호 +100, 이준 −100).
     */
    heat?: HeatChange | HeatChange[];
  };
  /**
   * Set by the game at boot, never by a pack (standIn.ts markStandIns replaces any value a pack
   * gives): the scene stands in for content this boot does not have, so it is shown locked with
   * the reason, never played (not even as a replay) and never recorded.
   */
  standIn?: StandIn;
};

/**
 * Why a scene stands in for content (standIn.ts): `missing`, an adult scene whose real script the
 * installed pack does not give (the repository's is a dummy); `unloaded`, a scene whose real
 * script is in the installed pack this boot could not use, and differs from the repository's copy.
 */
export type StandIn = 'missing' | 'unloaded';

/**
 * A chapter: an ordered node list, plus what unlocks the next chapter. The lobby's chapter list
 * (scenes/ChapterList.ts) shrinks its rows to fit the screen, down to its smallest row; the rows
 * past that page by drag or wheel (ui/RowPager.ts), so a chapter may have any number of nodes.
 */
export type ChapterDef = {
  id: string;
  title: string;
  nodes: { id: string; type: 'scene' | 'run' | 'minigame' | 'interact'; ref: string; requires: Condition[] }[];
  nextRequires: Condition[];
  /**
   * 고정 출격 (통합 할 일 8): the companions of this chapter's story who always sortie on its hunts,
   * by character id, 1 to PACK_LIMITS.fixed of them (party.ts fixedMembers); a run's own `fixed`
   * wins. Optional: an old build ignores it.
   */
  fixed?: string[];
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

/**
 * One step of a season event's story (spec 2026-12-23-season-events §2.1): a scene to see or
 * a run to win, like a chapter node. A node type this build does not know is skipped (core/events.ts).
 */
export type EventNode = {
  id: string;
  type: 'scene' | 'run';
  /** The SceneDef or RunDef id. */
  ref: string;
  requires: Condition[];
  /** Display title; absent: the scene's or run's own (labels.ts sceneTitle, runTitle). */
  title?: string;
};

/**
 * A season reward the player claims once: currency and/or a title, never a flag (an old build's
 * validatePack rejects a flag that only a reward would set).
 */
export type EventReward = {
  id: string;
  /** What the reward row says, e.g. "이야기 끝까지 보기". */
  text: string;
  requires: Condition[];
  /** Currency added on claiming: a whole number, 0 or more. */
  currency?: number;
  /** A title the player gets on claiming: 1..12 characters. */
  title?: string;
};

/**
 * A season event (spec §2.1): a time window with story nodes and rewards, shipped in the content
 * pack's `events` (or a season upload file, core/uploadSeasons.ts). Times are ISO 8601 with an
 * explicit offset ("2027-01-01T05:00:00+09:00").
 */
export type EventDef = {
  id: string;
  /** e.g. "겨울 지부 송년회". */
  title: string;
  /** One line under the title on the event hub. */
  text?: string;
  opens: string;
  /** After `opens`. Rewards can still be claimed for EVENT_GRACE_DAYS after it (core/events.ts). */
  closes: string;
  /** The hub's big picture key (a picture name, distribution.ts ART_NAME). */
  art?: string;
  /**
   * The season's leading and limited characters, by id. Without `art` the event's picture is one
   * of them, the limited ones tried first (core/eventViews.ts eventFaces). One that joins only
   * through season content is limited: the lists of characters still to come tag him while an
   * event lists him and hide him after (core/eventViews.ts limitedCharacters).
   */
  chars?: string[];
  /**
   * A rerun: the original event's id, never another rerun's (eventProblems). A reward claimed in
   * the original or in any rerun of it counts as claimed in all of them (core/events.ts).
   */
  rerunOf?: string;
  nodes: EventNode[];
  rewards?: EventReward[];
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
  /**
   * The title a scene shows (labels.ts sceneTitle), by script id: the 「」 of a script md's heading
   * (scriptMd.ts ParsedScript `shown`), so a writer renames a scene in its script. Optional: a pack
   * without it names its scenes by their place alone ("제1장 1화"), and an old build ignores it.
   */
  scriptTitles?: Record<string, string>;
  /**
   * The one-line teaser 회상 shows on a locked 결속 장면, by script id: the `- 예고: …` bullet of a
   * script md's header (uploadScripts.ts teaserOf, 통합 할 일 5). Optional: a pack without it shows
   * none, and an old build ignores it.
   */
  scriptTeasers?: Record<string, string>;
  /**
   * Season events by id (spec §2.1). Optional: a pack without it has none, and an old build
   * ignores it. A bad event is dropped at boot, not the pack (core/events.ts dropBadEvents).
   */
  events?: Record<string, EventDef>;
};
