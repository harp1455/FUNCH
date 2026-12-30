// What each screen publishes in window.game.state (the scenes' publish() in src/scenes/), as the
// Playwright specs read it: one shape per screen, shared by every spec that visits that screen.
// Only the fields the checks read are listed; a scene may publish more.
import type { BondRewardView } from '../../src/scenes/bondReward';
import type { CalmChoiceView } from '../../src/scenes/calmChoice';
import type { EventNoticeView } from '../../src/scenes/eventNoticePopup';
import type { ChapterOpenView } from '../../src/scenes/chapterOpenPopup';
import type { QuitView } from '../../src/scenes/quitPopup';
import type { SkipAskView } from '../../src/scenes/skipPopup';
import type { ResumeView } from '../../src/scenes/resumePopup';
import type { ChapterListView } from '../../src/scenes/ChapterList';
import type { TitlePickerView } from '../../src/scenes/titlePicker';
import type { ContentPopupView } from '../../src/scenes/contentPopup';
import type { RosterCardView } from '../../src/scenes/RosterPicker';
import type { UpdateView } from '../../src/scenes/updatePopup';
import type { SoundState } from '../../src/platform/sound';
import type { BaseState, Btn, Rect } from './game';

/** The title screen with the first-run name entry (Task 12). */
export type TitleView = {
  ready: boolean;
  /** The popup open over the title: the first-run name entry, the app update offer, the content popup or the quit card. */
  modal: 'name' | 'update' | 'content' | 'quit' | null;
  /** start: the prompt; version: the VER label's zone (five taps open the diagnostics panel). */
  targets: { start: Rect; version: Rect };
  /** The diagnostics panel is open over the title. */
  diag: boolean;
  /** The red line under the logo when the save could not be read, else null. */
  saveLine: string | null;
  confirm: Btn | null;
  panel: Rect | null;
  nameLength: number;
  /** The figure on the key art slab (title_key), or null for the placeholder silhouette. */
  art: string | null;
  /** The app update check: off on the web (no updater), checking, or done (offered or not). */
  updateCheck: 'off' | 'checking' | 'done';
  /** The update popup while it is open (src/scenes/updatePopup.ts UpdateView). */
  update: UpdateView | null;
  /** The content popup while it is open (src/scenes/contentPopup.ts ContentPopupView). */
  content: ContentPopupView | null;
  /** The quit card while it is open (src/scenes/quitPopup.ts QuitView): the back button where the game can quit. */
  quit: QuitView | null;
};

/**
 * The menu popup (src/scenes/GameMenu.ts view): the step buttons `<setting>-<id>` of the settings
 * rows in view (`textSpeed-`, `autoSpeed-`, `block-`, `lockedPreview-on`/`-off`, …, `sound-off`/`-low`/`-normal`), help, the screen's
 * action, close, and `helpClose` while the help popup is up (then `helpOpen` is true).
 */
export type GameMenuView = Record<string, Btn & { selected: boolean }>;
/** Whether the help popup is up over the menu. */
export const helpOpen = (m: GameMenuView): boolean => (m as unknown as { helpOpen: boolean }).helpOpen;
/** Whether the open help popup's text ends inside its box (false while it is closed). */
export const helpFits = (m: GameMenuView): boolean => (m as unknown as { helpFits: boolean }).helpFits;

/** The greeting when the game opens (spec 2026-12-21-lobby-care-overheat §1): one roster member's line. */
export type GreetView = {
  ready: boolean;
  char: string;
  speaker: string | null;
  text: string;
  complete: boolean;
  dialogue: Rect | null;
};

/** The care room (spec 2026-12-21-lobby-care-overheat §3). */
export type CareView = {
  ready: boolean;
  backdrop: BackdropView;
  selected: string;
  art: string | null;
  careLeft: number;
  /** The selected member's state word in the status panel: 안정, 달아오름 (tuning heatWarm) or 과열; '' with none selected. */
  heatState: string;
  /**
   * The theme colour of the selected member's 히트 bar and state word in the status panel: accent2
   * (안정), accent (달아오름) or danger (과열); '' with none selected. Each member card's bar takes
   * its member's (`members[].tone`).
   */
  heatTone: '' | 'accent2' | 'accent' | 'danger';
  members: { id: string; rect: Rect; fatigue: number; overheated: boolean; affection: number; tone: 'accent2' | 'accent' | 'danger' }[];
  /** care-<id> buttons by action id; `caption` is its text and gains, or the condition it waits on. */
  actions: Record<string, Btn & { visible: boolean; caption: string }>;
  calm: Btn & { visible: boolean };
  /** The 과열 진정 choice while it is open (src/scenes/calmChoice.ts CalmChoiceView: 다시 보기, 빨리 보기, 스킵하기). */
  calmChoice: CalmChoiceView | null;
  /**
   * The selected member's next 결속 장면 in the status panel (core/bond.ts nextBond), or null when none
   * is left (다음 결속 준비 중): `ratio` fills its bar, `missing` is the unmet conditions it lists (two at most).
   */
  bond: { sceneId: string; title: string; ready: boolean; met: number; total: number; ratio: number; missing: string[] } | null;
  /** 지금 보기 (bond-play): shown while his next scene is ready and he is not overheated. */
  play: Btn & { visible: boolean };
  /** The scenes the last care action opened for him, and how many times the bond block flashed. */
  opened: string[];
  flashes: number;
  /** The pop's lines as last published (새 결속 장면이 열렸어요), or null. */
  toast: string[] | null;
  note: string;
  /** The reaction window after an action, or null. */
  answer: { speaker: string | null; text: string; complete: boolean; dialogue: Rect } | null;
  back: Btn;
  menu: Btn;
  gameMenu: GameMenuView | null;
  /**
   * The care guide card while it is up (spec 2026-12-26-chapter-advance-design §5): its name, who says
   * its line (character id; null with none), the line and the rule line, where it stands, its 안내 끄기,
   * and the places it lights (the actions and 과열 진정, each grown by the card's margin).
   */
  guide: { title: string; speaker: string | null; line: string; rule: string; rect: Rect; off: Rect | null; lit: Rect[] } | null;
};

/** One chapter node as the lobby lists it, with the conditions it still waits on. */
export type NodeView = { id: string; type: string; ref: string; kind: string; title: string; state: string; missing: string[] };

/**
 * A room's backdrop (spec 2026-12-28-cg-viewing-design §4, src/scenes/stageBackdrop.ts): the texture
 * it shows, the CG when that is the album pick's copy ('stage~cg'), and the CG it should stand on now
 * (null: the room's own place, also under 공공장소 가리기).
 */
export type BackdropView = { texture: string; cg: string | null; pick: string | null };

/** The lobby (Task 12): featured character, chapter nodes, tiles, 출격 and the chapter list. */
export type LobbyView = {
  ready: boolean;
  backdrop: BackdropView;
  /**
   * `art`: the standing picture shown (null: the placeholder). `kept`: he is the 대표 동료 the
   * settings keep (Settings.lobbyRep). `bond`: his next 결속 장면 the name band's bar fills toward
   * (core/bond.ts nextBond; null: none left); `bondText` the words beside the bar ("조건 3/4",
   * "지금 볼 수 있어요", "다음 결속 준비 중"); `bondHint` the first condition still unmet (null: none shown).
   */
  featured: {
    id: string; name: string; affection: number; art: string | null; kept: boolean;
    bond: { sceneId: string; title: string; ready: boolean; met: number; total: number; ratio: number } | null;
    bondText: string; bondHint: string | null;
  };
  nodes: NodeView[];
  /**
   * `fresh` and `total` (회상 only): the scenes its caption counts as new, and all it counts.
   * `caption` (케어 and 이야기): the tile's caption ('제1장 · 4 / 7' on 이야기: the main path only).
   * `label` and `step` (sortie, the primary button, only): its label (출격 / 이야기 / 케어) and the next
   * step it follows (core/chapter.ts nextStep): the kind, what it points at (a run or scene id, the
   * companion for care, the blocked node's ref or null for wait) and whether a run is a replay;
   * `subRect` where its note is drawn (it shrinks to fit before the chevrons), `chevronsX` the world x
   * where its chevrons begin as drawn (src/ui/Button.ts PRIMARY_CHEVRONS). `dot` (케어 only): the care
   * lead's dot on the tile.
   */
  buttons: Record<'party' | 'gallery' | 'story' | 'care' | 'sortie' | 'menu', Btn & {
    isNew?: boolean; caption?: string; sub?: string; fresh?: number; total?: number;
    label?: string; step?: LobbyStep | null; subRect?: Rect | null; chevronsX?: number | null; dot?: boolean;
  }>;
  wallet: Rect;
  modal: 'chapterOpen' | 'resume' | 'quit' | 'chapter' | 'update' | 'content' | 'notice' | 'title' | 'menu' | null;
  /** The chapter-open card while it is open (src/scenes/chapterOpenPopup.ts ChapterOpenView): once after a commit moved the chapter on. */
  chapterOpen: ChapterOpenView | null;
  /** The left-run card while it is open (src/scenes/resumePopup.ts ResumeView): the save keeps a hunt left when the app closed. */
  resume: ResumeView | null;
  /** The quit card while it is open (src/scenes/quitPopup.ts QuitView): the back button where the game can quit. */
  quit: QuitView | null;
  /** The chapter the lobby shows (core chapterIdOf), and whether it has no node yet (준비 중). */
  chapter: { id: string; soon: boolean };
  /**
   * The featured member's 히트 (save field fatigue) and 과열, the care chances left, and every team
   * chip. `heatTone` and each chip's `tone` are the theme colours of their 히트 bars (core/care.ts
   * heatLevel, ui/marks.ts HEAT_TONE: accent2 안정, accent 달아오름, danger 과열), as the care room's.
   */
  fatigue: number;
  overheated: boolean;
  heatTone: 'accent2' | 'accent' | 'danger';
  careLeft: number;
  team: { id: string; rect: Rect; fatigue: number; overheated: boolean; tone: 'accent2' | 'accent' | 'danger' }[];
  /** The featured member's word while his speech bubble is up, and where a tap on him lands. */
  talk: string | null;
  /** The bubble holds the care lead's call (it stays up). */
  talkHeld: boolean;
  /** The bubble shows now: it hides while a list, card or popup is open over the lobby. */
  talkShown: boolean;
  /** The companion who calls the player to the care room (core/careLead.ts careLeadOn), or null. */
  careLead: string | null;
  talkTarget: Rect;
  /** Every zone a tap on him lands in (two around the event banner while it shows). */
  talkTargets: Rect[];
  /**
   * Season events: the 이벤트 plate (always there) with its dot, and the banner under the player
   * plate while an event is open or in its reward days (null otherwise).
   */
  events: {
    entry: Btn & { dot: boolean };
    banner: { rect: Rect; eventId: string; phase: 'open' | 'grace'; title: string; left: string; dot: boolean } | null;
  };
  /** The new-event notice while it is open. */
  notice: EventNoticeView | null;
  /**
   * The player plate: where a tap opens the title picker, the season title shown (core/titles.ts
   * shownTitle), what its chip writes and where the chip is (null: no chip).
   */
  player: { rect: Rect; title: string | null; chip: string | null; chipRect: Rect | null } | null;
  /** The title picker while it is open (src/scenes/titlePicker.ts TitlePickerView). */
  titlePicker: TitlePickerView | null;
  /** The menu popup while it is open. */
  gameMenu: GameMenuView | null;
  /** The app update popup while it is open (src/scenes/updatePopup.ts UpdateView). */
  update: UpdateView | null;
  /** The content popup while it is open (src/scenes/contentPopup.ts ContentPopupView). */
  content: ContentPopupView | null;
  /** Each node row's button in view while the chapter list is open (an empty object when it is closed), with its label; rows paged out of view have none. */
  nodeActions: Record<string, Btn & { label: string }>;
  /**
   * The chapter list while it is open (src/scenes/ChapterList.ts ChapterListView): the counts under
   * its title ('본편 3 / 7', then '결속 장면 1 / 2' when it has any; none for a chapter with no node),
   * the chapter shown, its tabs (once there are two chapters), the rows in view, the line for an
   * empty chapter, the scroll bar while the rows page, and whether the panel has come to rest
   * (settled: wait for it before reading a rect).
   */
  chapterList: ChapterListView | null;
  /** The goal card's 다음 line as shown ('다음 — <title>', or the words for a chapter whose story is done). */
  goalNext: string;
  /** Where the 다음 line is drawn (world, as scaled to fit), and where the goal card's boss drawing begins on the left (world x; null with no boss). */
  goalNextRect: Rect;
  /** The enemy id of the boss the goal card shows (the run that would go out: a rematch once its quest is done), or null with none. */
  goalBoss: string | null;
  goalBossLeft: number | null;
  /** Where the goal card's row of diamonds (one a main-path node) ends on the right (world x): before the boss, as the 다음 line. */
  goalMarksEnd: number;
};

/**
 * The lobby primary button's next step (LobbyView buttons.sortie.step); a care step also says why it
 * calls (`why`: the care lead or a fixed companion to calm), a run step names the run that goes out
 * (`runId`: the node's run, or its rematch once its quest is done, core/rematch.ts).
 */
export type LobbyStep = { kind: 'care' | 'scene' | 'run' | 'wait'; ref: string | null; replay: boolean; why?: 'lead' | 'calm'; runId?: string };

/** The recollection gallery (Task 12, R11): every scene card in one of three states. */
export type GalleryView = {
  ready: boolean;
  /** The tab shown: 'all', a character id, or 'events' (the 이벤트 tab). */
  filter: string;
  /**
   * `limited`: the card carries 기간 한정 (its season event is open or in its reward days).
   * `preview`: what a locked card's picture area softens with 잠긴 장면 예고 on (the scene's
   * thumbnail, the character's face, or neither: the hatch); 'none' for an open card or with the
   * setting off. `teaser`: the script's one-line teaser the locked card quotes, or null.
   */
  entries: {
    id: string; char: string | null; title: string; state: 'seen' | 'new' | 'locked'; limited: boolean; missing: string[];
    preview: 'thumb' | 'face' | 'none'; teaser: string | null;
  }[];
  /**
   * The 이벤트 장면 (통합 할 일 8, core/episodes.ts episodeEntries) of members who have joined and of
   * no one (`char` null: the 이벤트 tab), in the order 전체 lists them. `type`: its kind, or null.
   * `missing`: a locked one's unmet conditions, where it is met first (formatCondition).
   */
  episodes: {
    id: string; char: string | null; title: string; type: 'story' | 'place' | 'attack' | null; state: 'seen' | 'locked'; missing: string[];
  }[];
  /** The picture each open card of the tab shows, by scene id: `thumb_<id>`, his bust, or the placeholder (never a thumbnail under 공공장소 가리기). */
  faces: Record<string, string>;
  /**
   * Each card's rect on screen now (scrolled with the grid; episode cards too), and each filter tab
   * by its id ('all', a member who has joined, or 'events' for the 이벤트 tab). `eventsHead`: the
   * 이벤트 header row over the tab's episode cards on screen now, or null when the tab has none.
   */
  targets: { back: Rect; album: Btn; menu: Btn; wallet: Rect; tabs: Record<string, Rect>; cards: Record<string, Rect>; eventsHead: Rect | null };
  unlocked: number;
  total: number;
  /** How far the grid is scrolled down, and how far it can be. */
  scroll: number;
  scrollMax: number;
  /** The locked scene's condition popup or the menu, or null. */
  modal: 'conditions' | 'menu' | null;
  gameMenu: GameMenuView | null;
};

/** A standing portrait on the story stage. */
export type Portrait = { char: string; pose: string | null; pos: 'left' | 'center' | 'right'; lit: boolean };

/** The story / visual-novel screen (Task 13). */
export type StoryView = {
  ready: boolean;
  /**
   * True while the scene waits for its own pictures (StoryScene.loadPictures, spec 2026-12-26-first-run
   * §3.8): the screen is the wipe's colour and says '그림 불러오는 중' after a moment. Until the wait is
   * over only `ready` (false), `loading` and `retry` are published; the rest comes with the stage.
   */
  loading: boolean;
  /** 1 once that wait went into its second round (what failed is read once more), else 0. */
  retry: 0 | 1;
  sceneId: string;
  /** The scene's name at the top left (labels.ts sceneTitle). */
  heading: string;
  kind: 'story' | 'adult' | 'episode';
  /** Why the scene only stands in for content this boot does not have (it records nothing), or null. */
  standIn: 'missing' | 'unloaded' | null;
  /** The member the scene calms when it ends (과열 진정), or null. */
  calm: string | null;
  /** The scene opened with skip on (과열 진정's 빨리 보기). */
  fast: boolean;
  from: 'Lobby' | 'Gallery' | 'Care' | 'Event' | 'Party';
  /** The run the scene is the intro of (RunDef `intro`, from the party screen's 출격): its end starts that run. Null otherwise. */
  run: string | null;
  replay: boolean;
  line: number;
  speaker: string | null;
  title: string | null;
  text: string;
  complete: boolean;
  waitingChoice: boolean;
  nextMark: boolean;
  auto: boolean;
  skip: boolean;
  hidden: boolean;
  /** The window is down over a new CG (CG 감상, DialogueBox lower); hidden is true then too. */
  lowered: boolean;
  /** The skip question on a scene not seen yet (src/scenes/skipPopup.ts), while it is open. */
  skipAsk: SkipAskView | null;
  /** A tap on the window's 스킵 now would open the skip question (a scene not seen yet, not asked this play, not at a choice). */
  asksSkip: boolean;
  paused: boolean;
  choices: { text: string; rect: Rect }[] | null;
  choicesReady: boolean;
  backlog: { open: boolean; visible: boolean; lines: number; close: Rect };
  /** `backdrop`: the texture behind the page, null when it is dark. */
  /** `cgArea`: where the CG lies whole (world px), null while none is up. */
  stage: {
    bg: string | null; backdrop: string | null; cg: string | null; direction: string | null; portraits: Portrait[];
    layers: { bg: number; standings: number; cg: number }; cgArea: Rect | null;
  };
  /** How opaque the dialogue window's night is: theme dialogueAlpha, or cgVeilAlpha while a CG is up. */
  veil: number;
  /** How many times the script's `[화면: 흔들림]` shook and `[화면: 번쩍]` flashed the screen (통합 할 일 13). */
  effects: { shake: number; flash: number };
  /** The music the story last asked for: the script's last `[음악: …]` read ('' 끄기), else the table's `story`. */
  music: string | null;
  /** How many times the story asked for music (it asks only for another piece; none while skipping). */
  musicAsks: number;
  /** The dialogue's type (메뉴 › 설정 대사 글자 크기): large or not, its lines' size, the text block and how many lines the line on screen wraps to. */
  type: { large: boolean; fontSize: number; text: Rect; lines: number };
  targets: { dialogue: Rect; log: Rect; auto: Rect; skip: Rect; hide: Rect; menu: Btn };
  /** The menu popup while it is open (its `action` is 이야기 나가기). */
  gameMenu: GameMenuView | null;
  /** The first-view reward panel after a 결속 장면 while it shows (src/scenes/bondReward.ts BondRewardView), else null. */
  reward: BondRewardView | null;
  done: boolean;
};

/** A character stat as the party screen's detail panel shows it. */
export type Stat = 'hp' | 'atk' | 'def' | 'spd' | 'crit' | 'reflect';
/** One stat row of the detail panel: the value, its shown text and the upgrade on offer. */
export type StatView = { value: number; text: string; level: number; maxLevel: number | null; cost: number | null; gain: number | null; buy: Btn | null };

/** The party screen (Task 14a): slots, the detail panel's stats and upgrades, 편성 완료 / 출격. */
export type PartyView = {
  ready: boolean;
  mode: 'edit' | 'sortie';
  runId: string | null;
  max: number;
  /**
   * 고정 출격 (통합 할 일 8): the members who stand in the first slots and never leave (core party.ts
   * fixedMembers), and headed for a run the overheated one who must be calmed first (core care.ts
   * hotFixed), else null: the primary (먼저 진정) sends him to the care room, or, opened from the
   * event hub, stays 출격 and off.
   */
  fixed: string[];
  hotFixed: string | null;
  slots: (string | null)[];
  selected: string;
  /** The shown member's level, and the detail panel: its tab, what he learns, and what comes next by level and by 강화. */
  level: number;
  detail: { tab: string; tabs: Record<'stats' | 'learn' | 'traits', Rect>; learns: { id: string; learned: boolean }[]; list: string[]; level: string; next: string[] };
  /** The attack types the draft party covers, and (headed for a run) the enemies it will meet. */
  types: string[];
  foes: string[];
  stats: Record<Stat, StatView>;
  currency: number;
  power: number;
  count: string;
  note: string;
  cta: Btn & { label: string; sub: string };
  /** 소탕 (통합 할 일 15의 2): null when the run was never won; `open` once the record holds every medal; the open popup's overheat warning. */
  sweep: (Btn & { open: boolean; warn: string | null }) | null;
  /** The open popup: the 강화 confirm, 새 결속 장면, 소탕's confirm or its locked medal list, or the menu. */
  modal: 'upgrade' | 'bond' | 'sweep' | 'sweepLocked' | 'menu' | null;
  confirm: Btn | null;
  /**
   * The shown member's next 결속 장면 (null: none left; the panel then says 다음 결속 준비 중) and the
   * 다음 결속 row: `shown` (its title as drawn), `count` (조건 n/m, or 열림 when ready) and the stats it marks.
   */
  bond: { sceneId: string; title: string; ready: boolean; met: number; total: number; ratio: number; shown: string; count: string; asks: Stat[] } | null;
  /** While the 강화 popup is up: what it says the 강화 does for his 결속 장면 (opens one, or meets a condition), else null. */
  upgradeBond: ({ kind: 'opens'; sceneId: string; title: string; line: string } | { kind: 'meets'; sceneId: string; title: string; condition: string; line: string }) | null;
  /**
   * "새 결속 장면" after a 강화 that opened one: the scene, the 처음 볼 때 line as drawn (`text`, after
   * fitText) and where (null when a first view gives nothing), the popup's content rect (world),
   * 지금 보기 (bond-play) and 나중에 (bond-later).
   */
  bondCall: { sceneId: string; title: string; gains: { text: string; rect: Rect } | null; content: Rect; play: Btn; later: Btn } | null;
  /** `roster`: the 전체 명단 button (it opens RosterPicker). */
  targets: { back: Rect; menu: Btn; wallet: Rect; roster: Rect; slots: Rect[]; chips: Record<string, Rect> };
  /** The picture each slot and each owned chip shows (null: the placeholder). */
  art: { slots: (string | null)[]; chips: Record<string, string | null> };
  /** The dark frames after the owned chips, in order: who is still to come, and whether a season brings him (기간 한정). */
  toCome: { id: string; limited: boolean }[];
};

/**
 * 전체 명단 (RosterPicker) while it is open, null once it has closed: the cards of the page it
 * shows, with the words after each member's role (['편성 중'], ['고정'], ['고정', '과열'], ...).
 */
export type RosterView = { cards: RosterCardView[] };

/** The run hub between battles (Task 14b). */
export type RunView = {
  ready: boolean;
  runId: string;
  title: string;
  index: number;
  battles: number;
  status: 'battle' | 'pick' | 'won' | 'lost';
  augments: string[];
  /** 통합 할 일 12: whose body the augments changed (the augment row's caption names him), once the run holds one; else null. */
  body: string | null;
  party: { id: string; hp: number; max: number }[];
  /** The battle figure on each party card (null: the placeholder or no member). */
  art: (string | null)[];
  /** The body-part sets the augments make: how many of each, and how many steps are on. */
  sets: { tag: string; have: number; on: number }[];
  /** The medals as goals. */
  goals: { id: 'safe' | 'swift' | 'rally'; note: string; state: 'open' | 'met' | 'missed' }[];
  cta: Btn & { label: string };
  abandon: Btn;
  targets: { nodes: Rect[]; augments: Rect[] };
};

/** The battle screen (Task 14b). */
export type BattleView = {
  ready: boolean;
  runId: string;
  index: number;
  battles: number;
  /** The run's place (its `stage`, else the default) and the texture its backdrop shows: `bg_<place>`, a bundled picture, or `stage-<place>`, the drawing. */
  stage: { place: string; key: string };
  round: number;
  roundLimit: number;
  turn: string | null;
  awaiting: boolean;
  /** The skill the turn would use now (his basic attack until another is picked), and the unit it is aimed at. */
  armed: string | null;
  aimed: string | null;
  /** The team's 열기. */
  heat: { now: number; max: number };
  /** The 전원 협공 button, its cut-in, how many were called and how many of their cuts a tap skipped. */
  rally: { ready: boolean; played: number; skipped: number; cutin: boolean; rect: Rect };
  /** The 막기 ring closing now, and how each one so far was met. */
  block: { ring: { at: number; closes: number } | null; met: string[] };
  /** The pause plate holds the fight. */
  paused: boolean;
  /**
   * The pause panel's buttons while paused (spec 2026-12-26-battle-teaching §4): 계속, 막기 판정's
   * three (block-tap / block-easy / block-auto, the one in use selected), 전투 도움말, this run's
   * augments and 토벌 포기 (held). Null while not paused.
   */
  pausePanel: Record<'resume' | 'block-tap' | 'block-easy' | 'block-auto' | 'help' | 'augments' | 'forfeit', { rect: Rect; enabled: boolean; selected?: boolean }> | null;
  /** A popup is over the battle (the augment descriptions, 전투 도움말). */
  popup: boolean;
  /**
   * The guide card up (spec §1): its guide, its rect, its 안내 끄기 button and the places it lights
   * (the fight holds while it is up). Null when none is.
   */
  guide: { id: 'weak' | 'rally' | 'ult' | 'heat' | 'block' | 'auto'; rect: Rect; off: Rect; lit: Rect[] } | null;
  /** The 막기 ring under way when it is the first practice (spec §3): its clock's pace and the closes it has left. */
  practice: { pace: number; left: number } | null;
  /** Every unit; `ult` is an ally's ultimate gauge (0 for enemies). */
  units: { uid: string; defId: string; side: 'ally' | 'enemy'; hp: number; max: number; guard: boolean; ult: number; posture: number; postureMax: number; broken: boolean; gathered: boolean }[];
  /** The picture each unit's figure shows by uid, and the acting panel's face by character id (null: the placeholder). */
  art: { figures: Record<string, string | null>; faces: Record<string, string | null> };
  /**
   * The ultimate (spec 2026-12-20-battle-ultimate): the full gauge (`max`), the gauges the battle
   * started with by character id (`carried`), the cut-in on screen now (its phase, and whether a
   * tap skips it yet), and how many cut-ins played, were skipped and ultimate hits landed.
   */
  ultimate: {
    max: number;
    carried: Record<string, number>;
    cutin: { actor: string; skill: string; phase: 'in' | 'hold' | 'out'; skippable: boolean; art: boolean } | null;
    played: number;
    skipped: number;
    hits: number;
  };
  intents: { uid: string; kind: 'attack' | 'guard' | 'heal'; skill: string; damage: number | null; targets: string[]; badge: Rect; text: string; visible: boolean }[];
  auto: boolean;
  speed: number;
  result: 'ongoing' | 'win' | 'lose';
  next: 'Augment' | 'Run' | 'Result' | null;
  /** The turn band on screen now (§3.8 턴 전환 띠), or null. */
  band: string | null;
  /** The turn-order strip: the head chip's unit, how many times a new head came in, and how many chips show a name that does not fit. */
  order: { head: string | null; ins: number; overflow: number };
  /**
   * The enemies' targeting lines: how many times they were drawn (each time they fade in over
   * aimIn), their opacity now, and the units the armed skill's gold sights are on.
   */
  aim: { drawn: number; alpha: number; sights: string[] };
  fx: { popups: Record<'normal' | 'crit' | 'heal' | 'reflect', number>; live: number; shakes: number; bursts: number; banners: string[] };
  /** How many listeners the battle scene's frame events have (a battle that ends takes its own away). */
  frameListeners: { preupdate: number; postupdate: number };
  targets: {
    auto: Btn; slow: Btn; fast: Btn; pause: Btn;
    /**
     * The skill cells; `faceY` is how far a cell's face is off its resting place (px), `pulsing`
     * whether it breathes the "this strikes a weakness" cue.
     */
    skills: (Btn & { id: string; faceY: number; pulsing: boolean })[];
    /** The ultimate button over the skill board while the shown ally's gauge is full, else null. */
    ult: (Btn & { id: string; armed: boolean; pulsing: boolean }) | null;
    enemies: Record<string, Rect>;
    allies: Record<string, Rect>;
  };
};

/** The augment pick over the paused battle (Task 14b, §3.9). */
export type AugmentView = {
  ready: boolean;
  index: number;
  candidates: string[];
  selected: string | null;
  owned: string[];
  cards: Rect[];
  /** Each card's stat rows (§3.9), in world px. */
  statRows: Rect[];
  /** The 다시 뽑기 button and how many are left, or null when none is. */
  reroll: (Btn & { left: number }) | null;
  /** The scene drawn under the scrim (the paused battle, §3.9), or null (the pick before the first battle). */
  over: string | null;
  cta: Btn;
  /** 보유 증강 보기, and its popup when open. */
  ownedButton: Btn;
  /** The whole note under the title as drawn (통합 할 일 12: whose body, and the 히트 each augment leaves him); null before it is built. */
  note: string | null;
  modal: 'owned' | null;
  /**
   * 「누구의 몸에」 (통합 할 일 12): its companions (the party before the run's first card, the settled one
   * after it), the one the body change goes to, whether the first card fixed it, each one's button (a
   * tag that takes no taps once fixed) and the line under it ("히트 24", or "지금까지 2개"), and which are
   * drawn as the chosen one (a button's gold edge, the fixed one's gold tag); null for a run with no body companion.
   */
  body: { chars: string[]; chosen: string | null; locked: boolean; chips: Rect[]; subs: string[]; lit: boolean[] } | null;
};

/** The run's result (Task 14b). */
export type ResultView = {
  ready: boolean;
  outcome: 'won' | 'lost';
  title: string;
  /** True for a 소탕 (통합 할 일 15의 2): won without its battles. */
  sweep: boolean;
  exp: Record<string, number>;
  currency: number;
  /** Each member's level before and after, and the ids of what it taught him. */
  levels: Record<string, [number, number]>;
  learned: Record<string, string[]>;
  /** The run's medals; `fresh`: earned for the first time on its hunt (a NEW tag on its plate, 통합 할 일 15). */
  medals: { id: 'safe' | 'swift' | 'rally'; earned: boolean; fresh: boolean }[];
  /**
   * 통합 할 일 15: a won run's record on the board's head ("클리어 3회 · 최고 9라운드"; `best`, gold
   * "최고 기록 · n라운드" for a new best below an earlier one); null for a lost run.
   */
  record: { text: string; best: boolean } | null;
  /** The affection the run added to each member ("호감도 +1" in his row; 0 for a lost run or a 소탕). */
  affection: Record<string, number>;
  unlocked: string[];
  /** Each member's picture in the party art (null: the placeholder bust). */
  art: Record<string, string | null>;
  /**
   * 이야기 계속 (story), 이벤트 보기 (토벌 뒤 이벤트), 이벤트로 (a hunt started from the event hub) or
   * 로비로; `sub`, the event's title after the label when it fits the button (null otherwise).
   */
  cta: Btn & { label: string; sub?: string | null };
  /**
   * The secondary: 다시 토벌 (다시 소탕 after a 소탕 while the record still holds every medal); 케어로 on
   * an overheated 고정 출격 member (the run cannot start while he is);
   * or 편성으로 / 케어로 when nobody can go (no fixed member, the saved party all overheated). Where it
   * goes (null: off, a season hunt whose event is over), and the note at the board's foot.
   */
  retry: Btn & { label: string; to: 'Run' | 'Party' | 'Care' | null; note: string | null };
  /** A run given up before its first battle: it paid nothing. */
  forfeit: boolean;
  /**
   * 통합 할 일 12: 「이번 토벌에서 ○○가 얻은 몸」 right of the banner: the companion, the augments in the
   * order taken, the 히트 they left him (augmentHeat each, before the cap), the 히트 the run's battles
   * left him, and the plate; null with no augment or no such companion, and for a forfeit.
   */
  body: { char: string; augments: string[]; heat: number; battles: number; rect: Rect } | null;
  /** 히트 (save field fatigue) the run added per member, where it stands, whether he overheated, and his 히트 level (core/care.ts heatLevel), which colours the row. */
  fatigue: Record<string, { gain: number; now: number; hot: boolean; level: 'calm' | 'warm' | 'over' }>;
  /** The story scene the CTA plays (a won run's unseen `next`), or null: the CTA plays `episode`, else goes back to the lobby or the event hub. */
  story: string | null;
  /**
   * 토벌 뒤 이벤트 (spec 2026-12-26-hunt-episodes-fixed-sortie §4): the 이벤트 장면 the CTA plays
   * (core huntEpisode) when there is no `story`, its kind of event and its title; null when none.
   */
  episode?: { id: string; type: 'story' | 'place' | 'attack'; title: string } | null;
  /** The event's line over the button row as shown (its kind, then its title, maybe cut with "…") when the title does not fit the CTA; else null. */
  episodeNote?: string | null;
  /** The unlock card's 지금 보기 (plays the first unlocked scene), or null when there is no card, the run's story goes on (이야기 계속) or an event is offered (이벤트 보기). */
  unlockPlay: Btn | null;
  /**
   * 다음 결속 (won runs): the member the run took furthest toward his next 결속 장면, its ratio before
   * and after (0..1) and its conditions met of all; null when nobody's went forward or the board has no room.
   */
  bond: { char: string; sceneId: string; title: string; before: number; after: number; met: number; total: number } | null;
  /**
   * 진 까닭 (spec 2026-12-26-battle-teaching §5): why the battle that lost the run was lost, whether AUTO
   * was on, the tip's text (its lines joined by a space) and how many of its lines the board shows (0:
   * the head line alone, on a board too crowded for them); null for a won run and a run that lost no
   * battle (given up from the run hub).
   */
  tip?: { cause: 'big' | 'rounds' | 'worn'; auto: boolean; text: string; shown: number } | null;
  /**
   * The streak help once the hunt was lost lossHelpAt times in a row: which ('easy' / 'auto' offer that
   * 막기 판정, 'party' points to 편성·강화), the losses in a row, its two lines, whether its button was
   * pressed, and the button (null for 'party'); null when not due.
   */
  help?: { kind: 'easy' | 'auto' | 'party'; lost: number; line: string; hint: string; done: boolean; button: (Btn & { label: string }) | null } | null;
  /** 편성·강화 on a lost run that fought a battle (null otherwise, or when the secondary is 편성으로): lit when the help points to it. */
  party?: (Btn & { label: string; lit: boolean }) | null;
};

/** A row button of the event hub: what it says, whether it can be pressed, and whether it is lit (a reward to claim, a node to play next). */
export type EventRowButton = Btn & { label: string; lit: boolean };

/** The season event hub (spec 2026-12-23-season-events §2.5, D5-D7). */
export type EventView = {
  ready: boolean;
  /** The event shown, or null for the empty state. */
  eventId: string | null;
  phase: 'soon' | 'open' | 'grace' | 'closed' | null;
  title: string | null;
  period: string | null;
  /** The time left beside the phase chip ('' once the event is over). */
  left: string | null;
  empty: boolean;
  emptyText: string | null;
  /** The coming event the empty state shows on its card (title and "시작 D-n"), or null. */
  coming: { id: string; title: string; left: string } | null;
  /** The picture on the left: the event's art, a character's standing, or the drawn stand-in. */
  art: 'art' | 'char' | 'none';
  /** The character the picture shows (his standing, or his drawn stand-in; a limited one before the others the event features), or null. */
  artChar: string | null;
  tab: 'story' | 'rewards';
  tabs: Record<'story' | 'rewards', Btn & { label: string; dot: boolean }>;
  attention: { unseenOpen: number; claimable: number };
  /** Every node; `button` is null while the row is scrolled away, and for a node that cannot be started now (`playable` false: locked, or a hunt done once its event is over). */
  nodes: { id: string; type: 'scene' | 'run'; ref: string; kind: string; title: string; state: 'done' | 'open' | 'locked'; limited: boolean; playable: boolean; line: string; button: EventRowButton | null }[];
  /** Every reward; `gives` is what it adds ("+1,200 · 칭호 「…」"), `line` the condition a locked one waits on (null otherwise: the button says it). */
  rewards: { id: string; text: string; state: 'claimed' | 'ready' | 'locked' | 'expired'; currency: number | null; title: string | null; gives: string; line: string | null; button: EventRowButton | null }[];
  /** 모두 받기 while the 보상 tab is up, else null. */
  claimAll: Btn | null;
  scroll: { first: number; fit: number; total: number } | null;
  cta: (Btn & { label: string; kind: 'play' | 'rewards' | 'none' }) | null;
  /** The toast's lines while it is up, and where it stands. */
  toast: string[] | null;
  toastRect: Rect | null;
  /** The info block on the right (phase chip, time left, title, line, period), or null in the empty state. */
  info: Rect | null;
  /** The event list popup while it is open; each row's `sub` is its period and story count ("… · 이야기 1/4"). */
  list: { rows: { id: string; title: string; phase: string; sub: string; open: EventRowButton | null }[]; total: number; close: Btn | null } | null;
  targets: { back: Rect; past: Btn; menu: Btn; wallet: Rect };
  modal: 'list' | 'menu' | null;
  gameMenu: GameMenuView | null;
};

/** 기억 앨범 (src/scenes/AlbumScene.ts, spec 2026-12-28-cg-viewing-design §3). */
export type AlbumView = {
  ready: boolean;
  /** Every CG of the album, in order (core/album.ts AlbumEntry). */
  entries: { key: string; sceneId: string; title: string; nth: number; of: number }[];
  page: number;
  pages: number;
  /**
   * The page's cards by CG key: where each is, what its picture area shows (as drawn; 'covered' under
   * 공공장소 가리기), and whether it shows the "배경" mark (the rooms' backdrop) as drawn.
   */
  cards: Record<string, { rect: Rect; face: 'copy' | 'missing' | 'loading' | 'covered'; stage: boolean }>;
  /**
   * True while a whole CG is being read or a card of the page still waits for its copy; under
   * 공공장소 가리기 only while a read begun before it runs out (it reads nothing more).
   */
  painting: boolean;
  /** 공공장소 가리기 is on: every card "가려 둠", nothing read (a read under way stops), a card tap only says so. */
  covered: boolean;
  /** The backdrop pick (Settings.stageCg), or null. */
  stageCg: string | null;
  /** The toast's lines while one shows (배경으로's word, the 가리기 note), else null. */
  toast: string[] | null;
  /** The whole CG being read now (one at a time), or null. */
  reading: string | null;
  /** The album's CGs that are whole textures now (asked of the texture manager). */
  whole: string[];
  viewer: {
    at: number; key: string | null; shown: boolean; picture: Rect | null;
    /** The pictures in the viewer (one at most), and the dark under them (the whole view). */
    pictures: number;
    area: Rect;
    note: string | null; chrome: boolean;
    title: string; counter: string; close: Btn; prev: Btn; next: Btn;
    /** 배경으로, or 배경 해제 on the backdrop's CG; enabled once the CG is shown. */
    stage: Btn & { label: string };
  } | null;
  targets: { back: Rect; menu: Btn; prev: Btn | null; next: Btn | null };
  modal: 'menu' | null;
  gameMenu: GameMenuView | null;
};

/** window.game.state with every screen's summary (each present while its scene is up). */
export type Screens = BaseState & {
  title?: TitleView;
  greet?: GreetView;
  lobby?: LobbyView;
  care?: CareView;
  gallery?: GalleryView;
  album?: AlbumView;
  story?: StoryView;
  party?: PartyView;
  roster?: RosterView | null;
  run?: RunView;
  battle?: BattleView;
  augment?: AugmentView;
  result?: ResultView;
  event?: EventView;
  /** The sound player (src/platform/sound.ts SoundState), on every screen once the game has booted. */
  sound?: SoundState;
};

/** A screen's scene key. */
export type Screen = 'Title' | 'Greet' | 'Lobby' | 'Care' | 'Gallery' | 'Album' | 'Story' | 'Party' | 'Run' | 'Battle' | 'Augment' | 'Result' | 'Event';
