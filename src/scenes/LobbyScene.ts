// Lobby (docs/ui/ui-direction.md §3.5; spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md
// §3-§4) — the association dormitory, 협회 숙소 (or the seen CG the album's 배경으로 picked behind it,
// while 공공장소 가리기 is off: scenes/stageBackdrop.ts). The featured character (this launch's greeter or
// the member picked in the team row, scenes/lobbyChar.ts) stands large on the left (his reference
// standing when it is loaded, cut by the screen's bottom edge; else the drawn stand-in, labelled); a tap
// on him brings a line of his (greet_<char>, heat_<char> while overheated) in a speech panel. Under
// him the name band: name, level and a blood 과열 tag when he is overheated; 결속 with the bar to his
// next 결속 장면 over all its conditions (core/bond.ts nextBond: 조건 met/total, 지금 볼 수 있어요, or
// 다음 결속 준비 중) and the first condition it still waits on; then 호감도 and 히트 with its bar (in
// his level's colour as in the care room: core/care.ts heatLevel, ui/marks.ts HEAT_TONE).
// The right column holds the chapter goal card, four menu tiles (편성 / 회상 / 이야기 / 케어), the
// team row (each member's face, 히트 and 과열; a tap features him and keeps him as the 대표 동료,
// Settings.lobbyRep, who then stands here and greets on the next launches too, critique 66; his
// chip wears a 대표 tag) and the primary button, which follows the next step (core/chapter.ts
// nextStep, spec 2026-12-26-chapter-advance-design §1): 출격 to the next hunt or a replay of the
// last one won (off when every member is overheated; the party screen opens with the saved party and
// any member new since, core/sortie.ts), 이야기 to the next story, 케어 when a companion calls, off
// with the condition it waits on when nothing can be played; the top band
// holds the player plate, the wallet and the menu plate (GameMenu, with 타이틀로). 케어 opens the
// care room (CareScene) on the featured member; its caption counts the care chances, or the
// overheated. 이야기 (and the goal card) opens the chapter's node list (a tab for each chapter up to
// this one once a second has opened); its caption, the goal card's diamonds and its 다음 line count
// and name the main path only (stories and hunts, not 결속 장면). A chapter with no node yet (준비 중,
// spec 2026-12-26-chapter-advance-design §4) says so on the goal card and the 이야기 caption, and the
// primary replays the last hunt won of the nearest earlier chapter. When a commit has just moved the
// player on to the next chapter (ctx.ts CHAPTER_OPENED_KEY), the lobby opens on a chapter-open card,
// once, before anything else may open (chapterOpenPopup.ts). When the save keeps a hunt that was left
// when the app closed (runSession.ts leftRun, 통합 할 일 10), the lobby opens on the left-run card
// (resumePopup.ts) after it: 이어 하기 restores the run and goes to the run hub, which sends it on to
// where it stands; 그만두기 ends it lost and goes to the result.
// The care lead (spec 2026-12-26-chapter-advance-design §5, core/careLead.ts): while config
// careLead's companion and condition hold (태호, after 「첫 과열」), this device has not seen the care
// guide and guides are on (seenGuides.ts), he stands here as the 대표 for now (the kept 대표 동료
// setting is not changed), his speech panel holds a line of guide_lobby_care, the primary calls to
// the care room (nextStep lead) and the 케어 tile wears a dot (it, like the primary, opens the care
// room on him). The call hides while a list, card or popup is open over the lobby, and a tap on him
// says another of its lines. Once the care room's guide card has been closed, the lobby is as before.
// Eye path (Z): face → name and readouts → goal card → the primary button.
// Season events (spec 2026-12-23-season-events §2.5, D4 and D10): an 이벤트 plate left of
// the wallet always opens the event hub (EventScene), with a dot while an open event has something
// to play or a reward waits; while an event is open or in its reward days its banner stands under
// the player plate (its picture, phase, time left, title and a dot), and a tap on the character
// keeps clear of it. Both are worked out again every config eventRefreshMs and when the app comes
// back to the front. An event that opened is announced once per device (eventNoticePopup.ts).
// The player plate shows the season title the player chose beside his name (namePlate.ts); a tap
// on it opens the title picker (titlePicker.ts), which saves the choice.
// Like the title, the lobby applies a content release and offers a newer APK build the moment one
// comes in while nothing is open (src/scenes/contentWatch.ts); the event notice comes after both.
import * as Phaser from 'phaser';
import type { UpdateOffer } from '../core/appUpdate';
import { CARE_GUIDE_POOL, careLeadOn } from '../core/careLead';
import { chapterCounts, chapterIdOf, chapterNodes, chapterNumber, chapterTabs, earlierRuns, nextNode, nextStep, sortieRun, type NextStep, type NodeView } from '../core/chapter';
import { BulletinPanel } from '../platform/bulletinPanel';
import type { Post } from '../core/bulletins';
import { PHASE_NAMES } from '../core/eventHub';
import { bannerEvent, eventPhase, timeLeftText } from '../core/events';
import { eventAttention, eventsWaiting, galleryVisible } from '../core/eventViews';
import { playable } from '../core/standIn';
import type { EventDef, ScriptLine } from '../core/types';
import { galleryEntries, galleryHasNew, onRoster } from '../core/gallery';
import { nextBond, statsFor, type BondGoal } from '../core/bond';
import { fatigueOf, heatLevel, hotFixed, isOverheated, overheatedIds } from '../core/care';
import { levelOf } from '../core/growth';
import { abandonRun } from '../core/run';
import { commissionAfter } from '../core/story';
import { SCENE_KIND_NAMES, characterName, formatCondition, inChapter, runRowText } from '../core/labels';
import { linePool, wordOf } from '../core/lines';
import { fixedMembers, runFoes } from '../core/party';
import { huntRunId } from '../core/rematch';
import { medalIds } from '../core/grade';
import { huntRecord, recordText } from '../core/records';
import { sortieDraft } from '../core/sortie';
import { canUpgrade } from '../core/stats';
import { breakAfterLastSentence, personalizeLine, withSubject } from '../core/text';
import { shownTitle } from '../core/titles';
import { isImplemented } from '../startup';
import { faceArt, portraitKey, textureResolver } from '../ui/art';
import { addCoverArt } from '../ui/artImage';
import { BAKE, addFigure, placeTexture } from '../ui/bake';
import { Button, type ButtonOptions } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, pipRow, slots, viewArea, type Rect } from '../ui/layout';
import { HEAT_TONE, addNewTag, addStateTag, drawBar, drawDiamond, drawDot, type LineIcon } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { ResourceBar } from '../ui/ResourceBar';
import { chevronPoints, framePoints, slantOffset } from '../ui/shapes';
import { soundCue } from '../ui/soundCue';
import { inkLeft } from '../ui/inkEdge';
import { addVeiledStage, foeLook, stageTexture } from '../ui/stage';
import { dressStage, stageView } from './stageBackdrop';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { CHAPTER_SOON, ChapterList, type NodeAction, type NodeRecord } from './ChapterList';
import { ChapterOpenPopup } from './chapterOpenPopup';
import { QuitPopup } from './quitPopup';
import { ResumePopup } from './resumePopup';
import { leftRun, restoreRun, type RunSession } from './runSession';
import type { BackHandler } from './backRoute';
import { canExit, exitApp } from '../platform/backButton';
import { ContentPopup } from './contentPopup';
import { announceEventWhenSafe, offerAppUpdateWhenSafe, watchContentWhenSafe } from './contentWatch';
import { CHAPTER_OPENED_KEY, commitSettings, getCtx, statsOf, type ChapterOpened, type GameCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { addEventCard, addPill, phaseColor, pillWidth } from './eventLook';
import { EventNoticePopup } from './eventNoticePopup';
import { GameMenu } from './GameMenu';
import { LOBBY_CHAR_KEY, lobbyChar } from './lobbyChar';
import { NAME_PLATE, addNamePlate, type NamePlate } from './namePlate';
import { publishState } from './hookState';
import { guidesOn, seenGuides, seenGuidesNow } from './seenGuides';
import { TitlePicker } from './titlePicker';
import { uiBounds } from './uiBounds';
import { UpdatePopup } from './updatePopup';

// §3.5 layout (world px).
const STANDING = { x: 120, y: 40, w: 980, h: 1040 } as const;
/** The standing picture's width on the lobby (world px): its head near the top of the slot, cut at the hips by the screen. */
const STANDING_ART_W = 1150;
const PLAYER_PLATE = { x: 72, y: 16, ...NAME_PLATE } as const;
const NAME_BAND = { y: 792, right: 780, h: 248 } as const;
const EMBER_BAR = { x: 72, y: 792, w: 120, h: 6 } as const;
const NAMEPLATE = { x: 72, y: 816 } as const;
/** The 결속 bar's width; the 히트 bar ends under its right end. */
const BOND_BAR_W = 380;
/** The 대표 tag on the kept member's face, at its top-left corner (a short tag takes the caption size). */
const REP_TAG = { w: 60, h: 26 } as const;
/** The 과열 tag beside the name. */
const HEAT_TAG = { w: 96, h: 38 } as const;
const GOAL_CARD = { x: 1256, y: 674, w: 592, h: 206 } as const;
/**
 * Where the next hunt's boss stands on the goal card: his feet on the card's bottom edge, inside its
 * frame line (GOAL_CARD.h less the theme's edge); what is drawn under his feet is cut there (paintGoal).
 */
const GOAL_BOSS = { x: 372, y: 14, w: 190, h: 190 } as const;
/** The branch's dormitory behind the lobby, and how dark the night lies over it. */
const PLACE = { name: 'garage', veil: 0.12 } as const;
const TILE = { w: 174, h: 174, xs: [1116, 1302, 1488, 1674], ys: [170] } as const;
const NEW_TAG = { w: 88, h: 34, inset: 12 } as const;
/** The team row: a panel under the tiles, one chip a member. */
const TEAM = { x: 1256, y: 382, w: 592, h: 222, chipW: 100, chipGap: 12, face: 84 } as const;
/** The speech panel a tap on the featured character brings up, and how long it stays (ms). */
const TALK = { x: 640, y: 120, w: 600, holdMs: 4200 } as const;
/**
 * The care lead's call stays up, so its panel is narrower and ends `gap` left of the first tile
 * (the tap's panel, gone in a few seconds, may lie over the 편성 tile's corner); a call that wraps
 * breaks after its last sentence (core/text.ts breakAfterLastSentence), not before its last word.
 */
const TALK_HELD = { w: 480, gap: 24 } as const;
/** Draw order: the speech panel over the standing. */
const DEPTH = { talk: 20 } as const;
/** Where a tap on the featured character lands: inside his slot, between the top band (the player plate's touch area ends at 92) and the name band. */
const TAP_TOP = 96;
const TAP = { x: STANDING.x + 120, y: TAP_TOP, w: STANDING.w - 240, h: NAME_BAND.y - TAP_TOP } as const;
/** The season banner under the player plate, its inner margin, and the room a tap on the character keeps from it. */
const BANNER = { x: PLAYER_PLATE.x, y: 96, w: PLAYER_PLATE.w, h: 168, pad: 16, gap: 24, titleScale: 0.8 } as const;
/** The 이벤트 plate (a calendar icon and the label), left of the wallet. */
const EVENT_ENTRY = { w: 176, gap: 16 } as const;
/** The dot on the 이벤트 plate and the banner: its radius and its inset from their top-right corner. */
const EVENT_DOT = { r: 9, inset: 6 } as const;
/** A Phaser rectangle (getBounds) as a published Rect. */
const rectOf = (r: Phaser.Geom.Rectangle): Rect => ({ x: r.x, y: r.y, w: r.width, h: r.height });
/** Draws for the lobby's lines: not a game rule, so Math.random is fine here. */
const talkRng = (): number => Math.random();

/** The words beside the 결속 bar: how many conditions are met, that it can be seen now, or that none is left. */
const bondWords = (goal: BondGoal | null): string =>
  goal === null ? '다음 결속 준비 중' : goal.ready ? '지금 볼 수 있어요' : `조건 ${goal.met}/${goal.total}`;

type TileKey = 'party' | 'gallery' | 'story' | 'care';

/**
 * What the primary button shows for the next step and where a tap on it goes (LobbyScene.mainAction);
 * `go` returns false when it did nothing (the lobby is leaving already).
 */
type MainAction = { step: NextStep; label: string; sub: string; enabled: boolean; go: (() => boolean) | null };

/** The lobby. */
export class LobbyScene extends Phaser.Scene implements BackHandler {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private featured = '';
  /** The standing picture shown, or null for the placeholder. */
  private featuredArt: string | null = null;
  private wallet!: ResourceBar;
  private tiles!: Record<TileKey, Button>;
  private sortie!: Button;
  /** The primary button's step as last painted (published for the checks). */
  private primary: MainAction | null = null;
  private menu!: Button;
  /** The 케어 tile's caption as last set (published for the checks). */
  private careCaption = '';
  /** The 이야기 tile's caption as last set: the chapter and its main path done of all (published for the checks). */
  private storyCaption = '';
  /** The 회상 tile's counts as last set: scenes unlocked and not seen, and all it counts (published for the checks). */
  private galleryCount = { fresh: 0, total: 0 };
  private newTag!: Phaser.GameObjects.Container;
  private affection!: { value: Phaser.GameObjects.Text };
  /**
   * The 결속 row: its bar (from x, centred on y), the words beside it, and the line under it that
   * names the first condition still unmet (fitted into hintRoom).
   */
  private bond!: { bar: Phaser.GameObjects.Graphics; x: number; y: number; words: Phaser.GameObjects.Text; hint: Phaser.GameObjects.Text; hintRoom: { w: number; h: number } };
  /** The featured member's next 결속 장면 as last painted (null: none left), for the checks. */
  private bondGoal: BondGoal | null = null;
  private fatigue!: { value: Phaser.GameObjects.Text; bar: Phaser.GameObjects.Graphics; barX: number; barW: number; tag: Phaser.GameObjects.Container };
  /**
   * Writes the featured member's name and level and moves the 과열 tag to their end. A field, not a scene event:
   * the scene keeps its emitter from visit to visit, so an earlier visit's listener would write to
   * its destroyed Text and throw.
   */
  private setName!: (id: string) => void;
  /** The team row's chips by member id (published for the checks). */
  private teamChips = new Map<string, { rect: Rect; content: Phaser.GameObjects.Container }>();
  private teamTitle!: Phaser.GameObjects.Text;
  private standing!: Phaser.GameObjects.Container;
  /** The room's backdrop and its place: a seen CG's copy stands in it when the album picked one (stageBackdrop.ts). */
  private backdrop!: Phaser.GameObjects.Image;
  private backdropPlace: string = PLACE.name;
  /** The speech panel and its text, and what it says now ('' when hidden). */
  private talk!: { panel: Panel; text: Phaser.GameObjects.Text };
  private talkText = '';
  private talkTimer: Phaser.Time.TimerEvent | null = null;
  /** The speech panel holds the care lead's call: it stays up, with no timer to hide it. */
  private talkHeld = false;
  /** The care lead's call line last shown (a tap on him says another). */
  private leadSaid: ScriptLine | null = null;
  /**
   * The companion who calls the player to the care room (core/careLead.ts careLeadOn), or null:
   * worked out at create, and again once this launch's seen guides are read (seenGuides.ts).
   */
  private lead: string | null = null;
  /** The dot on the 케어 tile while the care lead is on. */
  private careDot!: Phaser.GameObjects.Graphics;
  /** Counts the visits (create calls), so a seen-guides read that comes after the lobby was left or built again does nothing. */
  private visit = 0;
  /** The menu popup, while it is open. */
  private gameMenu: GameMenu | null = null;
  private goal!: {
    next: Phaser.GameObjects.Text; nextH: number; marks: Phaser.GameObjects.Graphics; marksAt: { x: number; y: number }; panel: Panel; picture: Phaser.GameObjects.Container;
    /** Where the boss's drawing begins on the left, in card x (paintGoal), or null with no boss. */
    bossLeft: number | null;
    /** Where the row of diamonds ends on the right, in card x (refresh). */
    marksEnd: number;
    /** The enemy id of the boss the card shows, or null with none (published for the checks). */
    boss: string | null;
  };
  private list: ChapterList | null = null;
  /** The chapter-open card (a commit moved the player on to the next chapter), while it is open. */
  private opened: ChapterOpenPopup | null = null;
  /** The left-run card, while it is open. */
  private resume: ResumePopup | null = null;
  /** The quit card (the back button with nothing open), while it is open. */
  private quit: QuitPopup | null = null;
  /** The app update popup, while it is open. */
  private updatePopup: UpdatePopup | null = null;
  /** The content popup, while it is open. */
  private contentPopup: ContentPopup | null = null;
  /** The new-event notice, while it is open. */
  private notice: EventNoticePopup | null = null;
  private boardPanel: BulletinPanel | null = null;
  private boardEntry!: Button;
  private boardDot!: Phaser.GameObjects.Graphics;
  private boardOffered = false;
  private boardOfferTimer?: Phaser.Time.TimerEvent;
  /** The 이벤트 plate and its dot. */
  private eventEntry!: Button;
  private eventDot!: Phaser.GameObjects.Graphics;
  /** The season banner (null while no event is open or in its reward days), what it shows, and its dot and time. */
  private banner: { box: Phaser.GameObjects.Container; ev: EventDef; dot: Phaser.GameObjects.Graphics; left: Phaser.GameObjects.Text; title: string } | null = null;
  /** What the banner was built for (its event and that event's phase, '' for none; null before the first time): a change builds it again. */
  private bannerSig: string | null = null;
  /** The zones a tap on the character lands in (one, or two around the banner). */
  private tapZones: Phaser.GameObjects.Zone[] = [];
  /** The player plate as drawn now (it is drawn again when the shown title changes), in a box that presses from its middle, and its tap zone. */
  private plate: { box: Phaser.GameObjects.Container; parts: NamePlate; hit: Phaser.GameObjects.Zone } | null = null;
  /** The title picker, while it is open. */
  private picker: TitlePicker | null = null;

  constructor() { super('Lobby'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    screenMusic(this, 'lobby');
    this.ready = false;
    this.leaving = false;
    this.list = null;
    this.opened = null;
    this.resume = null;
    this.quit = null;
    this.updatePopup = null;
    this.contentPopup = null;
    this.notice = null;
    this.banner = null;
    this.bannerSig = null;
    this.tapZones = [];
    this.plate = null;
    this.picker = null;
    this.gameMenu = null;
    this.teamChips = new Map();
    this.talkText = '';
    this.talkTimer = null;
    this.talkHeld = false;
    this.leadSaid = null;
    this.bondGoal = null;
    this.primary = null;
    this.input.enabled = true;
    const visit = ++this.visit;
    // The care lead stands here as the 대표 for now; the seen guides may still be on their way.
    this.lead = this.leadNow(ctx);
    this.featured = this.lead ?? lobbyChar(this.registry, ctx.progress, ctx.pack, ctx.settings.lobbyRep);
    if (guidesOn() && !seenGuidesNow(this)) void seenGuides(this).then(() => { if (this.visit === visit && !this.leaving) this.applyLead(); });
    centerCamera(this);
    // A content release found meanwhile is fetched or asked about here once nothing is open
    // (ctx.content), a newer APK build is offered (ctx.appUpdate), then an event that opened is announced.
    const free = (): boolean => this.ready && !this.busy();
    watchContentWhenSafe(this, free, () => this.openContent());
    offerAppUpdateWhenSafe(this, free, (offer, up) => this.openUpdate(offer, up));
    announceEventWhenSafe(this, free, ev => this.openNotice(ev));
    // The room (협회 숙소), full bleed.
    // (or the seen CG the album's 배경으로 picked, once its copy is ready: stageBackdrop.ts)
    this.backdropPlace = this.textures.exists('bg_lobby') ? 'lobby' : PLACE.name;
    this.backdrop = addVeiledStage(this, t, this.backdropPlace, PLACE.veil);
    dressStage(this, this.backdrop, this.backdropPlace, () => this.publish());
    const night = hexToInt(col.bg);
    this.add.graphics().fillGradientStyle(night, night, night, night, 0, 0.88, 0, 0.92).fillRect(740, 0, 1550, 1080).setDepth(-1);

    // The featured character's standing art slot, breathing from its bottom centre; a tap talks.
    const standing = this.standing = this.add.container(STANDING.x + STANDING.w / 2, STANDING.y + STANDING.h);
    this.dressStanding();
    this.makeTalk();

    this.drawNameBand(ctx);
    this.drawTopBand(ctx);
    this.drawEventEntry();
    this.drawBoardEntry();
    this.paintEvents();
    this.watchEvents();

    // Right column: goal card, four tiles (NEW tag on 회상), then the CTA.
    const column: Phaser.GameObjects.Container[] = [];
    const wrap = (...items: Phaser.GameObjects.GameObject[]): void => { column.push(this.add.container(0, 0, items)); };
    wrap(this.makeGoalCard(ctx));
    // `onTap` as Button's: false (go or openChapter did nothing: the lobby is leaving, the list is
    // open or still closing) sounds no tap.
    const tile = (key: TileKey, i: number, label: string, mark: LineIcon, onTap: ButtonOptions['onTap']): Button =>
      new Button(this, TILE.xs[i], TILE.ys[0], {
        label, variant: 'secondary', width: TILE.w, height: TILE.h, caption: ' ', mark, theme: t, onTap,
      }).setName(key);
    this.tiles = {
      party: tile('party', 0, '편성', 'squad', () => this.go('Party')),
      gallery: tile('gallery', 1, '회상', 'film', () => this.go('Gallery')),
      // As the goal card: the tap sounds only when the list opens.
      story: tile('story', 2, '이야기', 'book', () => this.openChapter()),
      // While the care lead is on, on him (whoever stands here: a team chip may have brought in another).
      care: tile('care', 3, '케어', 'care', () => this.go('Care', { char: this.lead ?? this.featured })),
    };
    this.newTag = addNewTag(this, t, {
      x: TILE.xs[1] + TILE.w - NEW_TAG.inset - NEW_TAG.w, y: TILE.ys[0] - NEW_TAG.inset, w: NEW_TAG.w, h: NEW_TAG.h,
    });
    wrap(this.tiles.party);
    wrap(this.tiles.gallery, this.newTag);
    wrap(this.tiles.story);
    // The care lead's dot at the 케어 tile's corner, as on the 이벤트 plate (refresh shows it).
    this.careDot = this.add.graphics();
    drawDot(this.careDot, t, TILE.xs[3] + TILE.w - EVENT_DOT.inset, TILE.ys[0] + EVENT_DOT.inset, EVENT_DOT.r);
    wrap(this.tiles.care, this.careDot);
    wrap(this.makeTeam(ctx));
    // The primary: made with a note (a Button only has one when it is made with one); refresh()
    // writes the step's label and note, and a tap works the step out again (goNext: false, no tap
    // sound, when that step takes none or the lobby is leaving).
    const cta = { x: GOAL_CARD.x, y: 905 };
    this.sortie = new Button(this, cta.x, cta.y, {
      label: '출격', variant: 'primary', theme: t, width: GOAL_CARD.w, height: 134, sub: ' ', onTap: () => this.goNext(),
    }).setName('sortie');
    wrap(this.sortie);
    this.refresh();

    // Rhythm (§3.5): the character slides in from the left, the column follows top to bottom,
    // 출격 last; the character then breathes (idleBreath).
    const m = t.motion;
    standing.setAlpha(0).setX(standing.x - sp[5]);
    this.tweens.add({
      targets: standing, alpha: 1, x: standing.x + sp[5], duration: m.panelIn.ms, ease: m.panelIn.ease,
      onComplete: () => this.tweens.add({ targets: standing, scale: 1.008, duration: m.idleBreath.ms / 2, ease: m.idleBreath.ease, yoyo: true, repeat: -1 }),
    });
    column.forEach((c, i) => {
      c.setAlpha(0).setY(sp[5]);
      this.tweens.add({
        targets: c, alpha: 1, y: 0, duration: m.panelIn.ms, ease: m.panelIn.ease, delay: (i + 1) * m.stagger.ms,
        onComplete: i === column.length - 1 ? () => { this.ready = true; this.openChapterCard(); this.openResume(); this.sayLead(); this.publish(); } : undefined,
      });
    });
    wipeIn(this, t);
    this.publish();
  }

  // --- drawing -------------------------------------------------------------------------------

  /**
   * The name band (bleeds to the view's left edge), the ember bar, the name and level, and three
   * rows under them: 결속 (the bar to his next 결속 장면 and its words), the condition it still
   * waits on, then 호감도 and 히트 side by side. Bars and values share one column right of the
   * widest label; the 히트 bar ends under the 결속 bar's end.
   */
  private drawNameBand(ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space;
    const band = this.add.graphics();
    const paint = (): void => {
      const v = viewArea(this), ink = hexToInt(col.bg);
      band.clear().fillGradientStyle(ink, ink, ink, ink, 0, 0, 0.96, 0.77).fillRect(v.x, 630, v.w, 450);

    };
    paint();
    this.scale.on('resize', paint);
    this.events.once('shutdown', () => this.scale.off('resize', paint));
    const lean = slantOffset(EMBER_BAR.h, t.shape.slantDeg);
    this.add.graphics().fillStyle(hexToInt(col.accent)).fillPoints(vecs([
      { x: EMBER_BAR.x + lean, y: EMBER_BAR.y }, { x: EMBER_BAR.x + EMBER_BAR.w, y: EMBER_BAR.y },
      { x: EMBER_BAR.x + EMBER_BAR.w - lean, y: EMBER_BAR.y + EMBER_BAR.h }, { x: EMBER_BAR.x, y: EMBER_BAR.y + EMBER_BAR.h },
    ]), true);
    const name = addText(this, t, 'heading', characterName(ctx.pack, this.featured), col.text).setPosition(NAMEPLATE.x, NAMEPLATE.y);
    const level = addText(this, t, 'numberStat', '', col.gold).setOrigin(0, 1).setPosition(0, name.y + name.height - sp[2]);
    const half = t.text.numberStat.size / 2;
    const label = (text: string, color: string): Phaser.GameObjects.Text => addText(this, t, 'caption', text, color).setOrigin(0, 0.5);
    // 결속: the label, the bar (refresh) and its words.
    const bondY = name.y + name.height + sp[4] + half;
    const bondLabel = label('결속', col.gold).setPosition(NAMEPLATE.x, bondY);
    const affLabel = label('호감도', col.gold), fatLabel = label('히트', col.textDim);
    const colX = NAMEPLATE.x + Math.max(bondLabel.width, affLabel.width) + sp[4];
    const words = addText(this, t, 'caption', '', col.text).setOrigin(0, 0.5).setPosition(colX + BOND_BAR_W + sp[4], bondY);
    // The condition it waits on, one line under the bar.
    const hint = addText(this, t, 'caption', '가', col.textDim).setPosition(colX, bondY + half + sp[1]);
    const hintRoom = { w: NAME_BAND.right - colX, h: hint.height };
    hint.setText('');
    this.bond = { bar: this.add.graphics(), x: colX, y: bondY, words, hint, hintRoom };
    // 호감도 and 히트 on one row; each value keeps room for three digits.
    const statY = hint.y + hintRoom.h + sp[3] + half;
    affLabel.setPosition(NAMEPLATE.x, statY);
    const value = addText(this, t, 'numberStat', '100', col.text).setOrigin(0, 0.5).setPosition(colX, statY);
    const digits = value.width;
    value.setText('0');
    this.affection = { value };
    fatLabel.setPosition(colX + digits + sp[6], statY);
    const fvalue = addText(this, t, 'numberStat', '0', col.text).setOrigin(0, 0.5).setPosition(fatLabel.x + fatLabel.width + sp[4], statY);
    const fbarX = fvalue.x + digits + sp[4];
    const tag = addStateTag(this, t, { x: 0, y: name.y + (name.height - HEAT_TAG.h) / 2, w: HEAT_TAG.w, h: HEAT_TAG.h }, '과열', col.danger);
    this.fatigue = { value: fvalue, bar: this.add.graphics(), barX: fbarX, barW: colX + BOND_BAR_W - fbarX, tag };
    // the name, the level and the tag change with the featured member (feature())
    this.setName = (id) => {
      const { pack, progress, tuning } = getCtx(this);
      name.setText(characterName(pack, id));
      level.setText(`LV ${levelOf(progress, id, tuning)}`).setX(name.x + name.width + sp[4]);
      tag.setX(level.x + level.width + sp[4]);
    };
    this.setName(this.featured);
  }

  /** The player plate, the wallet and the menu plate. */
  private drawTopBand(ctx: GameCtx): void {
    const t = this.theme;
    this.paintPlate();
    this.wallet = new ResourceBar(this, { currency: ctx.progress.currency, theme: t });
    const m = slots(t).menu;
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, theme: t, onTap: () => this.openMenu(),
    }).setName('menu');
  }

  /**
   * The player plate (namePlate.ts: name, honorific and the season title he shows), drawn again
   * from progress; a tap on it (the plate and the title chip, at least touchMin tall) opens the
   * title picker and sounds the button tap. It presses from its middle like the banner.
   */
  private paintPlate(): void {
    const ctx = getCtx(this), t = this.theme, r = PLAYER_PLATE;
    this.plate?.box.destroy();
    const parts = addNamePlate(this, t, 0, 0, { name: ctx.progress.playerName, honor: ctx.playerTitle, title: shownTitle(ctx.progress) });
    const { w, h } = parts.size, touchH = Math.max(h, t.sizes.touchMin);
    parts.box.setPosition(-w / 2, -h / 2);
    const box = this.add.container(r.x + w / 2, r.y + h / 2, [parts.box]);
    const hit = this.add.zone(-w / 2, -touchH / 2, w, touchH).setOrigin(0).setInteractive({ useHandCursor: true }).setName('player-plate');
    const press = (on: boolean): void => { box.setScale(on ? t.shape.pressScale + (1 - t.shape.pressScale) / 2 : 1); };
    hit.on('pointerdown', () => press(true));
    hit.on('pointerout', () => press(false));
    hit.on('pointerup', () => {
      press(false);
      if (this.openTitles()) soundCue(this, 'ui.tap');
    });
    box.add(hit);
    this.plate = { box, parts, hit };
  }

  /** Opens the title picker (a tap on the player plate) when nothing else is open; false (nothing happens) otherwise. */
  private openTitles(): boolean {
    if (!this.ready || this.busy()) return false;
    const picker = this.picker = new TitlePicker(this, this.theme, () => { this.paintPlate(); this.publish(); }, () => this.publish(), () => {
      if (this.picker === picker) this.picker = null;
      this.publish();
    });
    this.time.delayedCall(this.theme.motion.panelIn.ms, () => this.publish());
    this.publish();
    return true;
  }

  /** A notice never starts a season or changes progress. At most one popup per visit. */
  private drawBoardEntry(): void {
    const m = slots(this.theme).menu;
    const x = this.eventEntry.x - EVENT_ENTRY.gap - EVENT_ENTRY.w;
    this.boardOffered = false;
    this.boardEntry = new Button(this, x, m.y, {
      label: '공지', variant: 'plate', mark: 'book', width: EVENT_ENTRY.w, height: m.h, theme: this.theme,
      onTap: () => this.openBoard(),
    }).setName('bulletins');
    this.boardDot = this.add.graphics().setVisible(false);
    drawDot(this.boardDot, this.theme, x + EVENT_ENTRY.w - EVENT_DOT.inset, m.y + EVENT_DOT.inset, EVENT_DOT.r);
    this.events.once('shutdown', () => {
      this.boardPanel?.destroy();
      this.boardPanel = null;
      this.boardOfferTimer = undefined;
      this.visit++;
    });
    void this.refreshBoard();
  }

  private syncBoard(): void {
    const feed = getCtx(this).board;
    this.boardDot.setVisible(feed.visible().some(p => feed.unread(p)));
  }

  private async refreshBoard(): Promise<void> {
    const visit = this.visit;
    const feed = getCtx(this).board;
    await feed.refresh();
    if (visit !== this.visit || this.leaving) return;
    this.syncBoard();
    this.boardPanel?.render();
    this.publish();
    this.boardOfferTimer?.remove();
    const offer = (): void => {
      if (this.boardOffered || this.leaving || this.visit !== visit || feed.status !== 'ready' || document.hidden) return;
      const next = feed.visible().find(p => p.popup && feed.unread(p));
      if (!next) return;
      if (!this.ready || this.busy() || this.input.activePointer.isDown) {
        this.boardOfferTimer = this.time.delayedCall(this.theme.motion.panelIn.ms, offer);
        return;
      }
      this.openBoard(next);
    };
    this.boardOfferTimer = this.time.delayedCall(this.theme.motion.panelIn.ms, offer);
  }

  private openBoard(post?: Post): boolean {
    if (!this.ready || this.busy()) return false;
    this.boardOffered = true;
    this.input.enabled = false;
    this.boardPanel = new BulletinPanel(getCtx(this).board, this.theme, () => {
      this.boardPanel?.destroy();
      this.boardPanel = null;
      this.input.enabled = true;
      this.publish();
    }, () => { this.syncBoard(); if (this.boardPanel) this.publish(); }, () => this.refreshBoard(), post);
    this.publish();
    if (!post) void this.refreshBoard();
    return true;
  }

  /** The 이벤트 plate left of the wallet (always there: the hub shows past events and an empty state) and its dot. */
  private drawEventEntry(): void {
    const t = this.theme, m = slots(t).menu, res = slots(t).resource;
    this.eventEntry = new Button(this, res.x - EVENT_ENTRY.gap - EVENT_ENTRY.w, m.y, {
      label: '이벤트', variant: 'plate', mark: 'calendar', width: EVENT_ENTRY.w, height: m.h, theme: t, disabled: !isImplemented('Event'), onTap: () => this.go('Event'),
    }).setName('events');
    this.eventDot = this.add.graphics();
    drawDot(this.eventDot, t, this.eventEntry.x + EVENT_ENTRY.w - EVENT_DOT.inset, m.y + EVENT_DOT.inset, EVENT_DOT.r);
  }

  /**
   * Works out the events again at ctx.clock.now(): the banner is built again when the event it
   * shows or its phase changed, else its time left is written again; both dots follow progress.
   */
  private paintEvents(): void {
    const ctx = getCtx(this), now = ctx.clock.now();
    const ev = bannerEvent(ctx.pack, now);
    // Only the banner's own event counts here; the hub's hubSignature also follows the others' phases.
    const sig = ev ? `${ev.id}:${eventPhase(ev, now)}` : '';
    if (sig !== this.bannerSig) {
      this.bannerSig = sig;
      this.banner?.box.destroy();
      this.banner = ev && isImplemented('Event') ? this.makeBanner(ctx, ev, now) : null;
      this.layoutTap();
    }
    this.eventDot.setVisible(eventsWaiting(ctx.pack, ctx.progress, now, statsOf(ctx)));
    if (this.banner) {
      const a = eventAttention(this.banner.ev, ctx.pack, ctx.progress, now, statsOf(ctx));
      this.banner.dot.setVisible(a.unseenOpen + a.claimable > 0);
      this.banner.left.setText(timeLeftText(this.banner.ev, now));
    }
  }

  /**
   * The banner for `ev`: its picture on a rounded card, the phase and the time left on top, the
   * title (two lines at most, else cut) over its foot with a chevron, a dot at the corner. A tap
   * opens the event hub for it.
   */
  private makeBanner(ctx: GameCtx, ev: EventDef, now: number): NonNullable<LobbyScene['banner']> {
    const t = this.theme, col = t.colors, sp = t.space, r = BANNER, phase = eventPhase(ev, now), tone = phaseColor(t, phase);
    // Centred on the banner, so a press shrinks it about its middle.
    const box = this.add.container(r.x + r.w / 2, r.y + r.h / 2);
    const face = this.add.container(-r.w / 2, -r.h / 2);
    box.add(face);
    face.add(addEventCard(this, t, ctx.pack, ev, 0, 0, r.w, r.h));
    const pill = addPill(this, t, r.pad, r.pad, PHASE_NAMES[phase], tone, 'solid');
    const pillH = pill.getData('pillH') as number;
    const left = addText(this, t, 'labelSmall', timeLeftText(ev, now), tone).setOrigin(0, 0.5)
      .setPosition(r.pad + pillWidth(pill) + sp[3], r.pad + pillH / 2).setShadow(1, 2, col.ink, 4);
    const arrow = t.shape.chevron;
    const titleRoom = { w: r.w - 2 * r.pad - arrow - sp[4], h: 2 * Math.round(t.text.label.size * t.text.label.lineHeight) };
    const title = addText(this, t, 'label', '', col.text).setShadow(1, 2, col.ink, 6);
    fitText(title, ev.title, titleRoom, BANNER.titleScale, { breakWords: true });
    title.setOrigin(0, 1).setPosition(r.pad, r.h - r.pad);
    const g = this.add.graphics().lineStyle(t.shape.chevronStroke, hexToInt(col.paper), 0.9)
      .strokePoints(vecs(chevronPoints(r.w - r.pad, r.h - r.pad - title.displayHeight / 2, arrow, 'right')), false);
    face.add([pill, left, title, g]);
    const dot = this.add.graphics();
    drawDot(dot, t, r.w / 2 - EVENT_DOT.inset, -r.h / 2 + EVENT_DOT.inset, EVENT_DOT.r);
    box.add(dot);
    const hit = this.add.zone(-r.w / 2, -r.h / 2, r.w, r.h).setOrigin(0).setInteractive({ useHandCursor: true }).setName('event-banner');
    const press = (on: boolean): void => { box.setScale(on ? t.shape.pressScale + (1 - t.shape.pressScale) / 2 : 1); };
    hit.on('pointerdown', () => press(true));
    hit.on('pointerout', () => press(false));
    // A tap the lobby takes opens the event's hub and sounds the button tap.
    hit.on('pointerup', () => {
      press(false);
      if (this.ready && !this.busy() && this.go('Event', { eventId: ev.id })) soundCue(this, 'ui.tap');
    });
    box.add(hit);
    // Fades in: with the column as the lobby comes in, or by itself when an event opens meanwhile.
    box.setAlpha(0);
    this.tweens.add({ targets: box, alpha: 1, duration: t.motion.panelIn.ms, ease: t.motion.panelIn.ease, delay: this.ready ? 0 : t.motion.stagger.ms });
    return { box, ev, dot, left, title: title.text };
  }

  /**
   * The zones a tap on the character lands in: his slot above the name band, or, while the banner
   * stands in its top-left corner, that slot right of the banner and the strip under it.
   */
  private layoutTap(): void {
    for (const z of this.tapZones) z.destroy();
    const rects: Rect[] = [];
    if (this.banner) {
      const right = BANNER.x + BANNER.w + BANNER.gap, below = BANNER.y + BANNER.h + BANNER.gap;
      rects.push({ x: right, y: TAP.y, w: TAP.x + TAP.w - right, h: TAP.h });
      rects.push({ x: TAP.x, y: below, w: right - TAP.x, h: TAP.y + TAP.h - below });
    } else rects.push({ ...TAP });
    this.tapZones = rects.map((r) => {
      const z = this.add.zone(r.x, r.y, r.w, r.h).setOrigin(0).setInteractive({ useHandCursor: true });
      z.on('pointerup', () => { if (this.say()) soundCue(this, 'ui.tap'); });
      return z;
    });
  }

  /** The events worked out again every config eventRefreshMs, and at once when the app comes back to the front. */
  private watchEvents(): void {
    const ctx = getCtx(this);
    const timer = this.time.addEvent({ delay: ctx.tuning.eventRefreshMs, loop: true, callback: () => { if (!this.leaving) { this.paintEvents(); this.publish(); if (!document.hidden) void this.refreshBoard(); } } });
    const back = (): void => { if (document.visibilityState !== 'hidden' && !this.leaving) { this.paintEvents(); this.publish(); void this.refreshBoard(); } };
    document.addEventListener('visibilitychange', back);
    document.addEventListener('resume', back);
    this.events.once('shutdown', () => {
      timer.remove();
      document.removeEventListener('visibilitychange', back);
      document.removeEventListener('resume', back);
    });
  }

  /**
   * The goal card: chapter number with a diamond per main-path node, title and the next node, over the
   * place of the next hunt and its boss (refresh()). Tapping it opens the list.
   */
  private makeGoalCard(ctx: GameCtx): Panel {
    const t = this.theme, col = t.colors, sp = t.space, r = GOAL_CARD;
    const chapterId = chapterIdOf(ctx.pack, ctx.progress), chapter = ctx.pack.chapters[chapterId];
    const panel = new Panel(this, r.x, r.y, r.w, r.h, { variant: 'default', theme: t });
    const c = panel.content();
    const no = addText(this, t, 'numberSmall', `CHAPTER ${String(chapterNumber(ctx.pack, chapterId)).padStart(2, '0')}`, col.gold).setPosition(c.x, c.y);
    const title = addText(this, t, 'subheading', chapter?.title ?? chapterId, col.text).setPosition(c.x, no.y + no.height + sp[3]);
    const next = addText(this, t, 'body', '가', col.textDim).setPosition(c.x, title.y + title.height + sp[2]);
    const nextH = next.height; // one line: the next line never wraps (refresh fits it)
    next.setText('');
    const marks = this.add.graphics(), picture = this.add.container(0, 0);
    panel.add([picture, no, title, next, marks]);
    const hit = this.add.zone(0, 0, r.w, r.h).setOrigin(0).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => panel.setSelected(true));
    hit.on('pointerout', () => panel.setSelected(false));
    // A tap opens the chapter's list (as the 이야기 tile does) and sounds the button tap.
    hit.on('pointerup', () => {
      panel.setSelected(false);
      if (this.openChapter()) soundCue(this, 'ui.tap');
    });
    panel.add(hit);
    this.goal = { next, nextH, marks, marksAt: { x: no.x + no.width + sp[4], y: no.y + no.height / 2 }, panel, picture, bossLeft: null, marksEnd: no.x + no.width + sp[4], boss: null };
    return panel;
  }

  // --- state ---------------------------------------------------------------------------------

  private nodes(ctx: GameCtx = getCtx(this)): NodeView[] {
    return chapterNodes(ctx.pack, ctx.progress, statsOf(ctx));
  }

  /**
   * The primary button for the next step (core nextStep, spec 2026-12-26-chapter-advance-design §1
   * table): its label and note, whether it takes a tap, and where the tap goes.
   * - care: 케어, "<이름>가 부르고 있어요", to the care room on him (why 'lead'); or 먼저 진정,
   *   "<이름>가 과열이에요", when the run the button would start (the node's run, or its rematch:
   *   core/rematch.ts huntRunId) has a fixed companion (고정 출격, core party.ts fixedMembers)
   *   overheated (why 'calm', 통합 8): to the care room on him, where
   *   과열 진정 waits; the party screen would refuse the hunt anyway (core care.ts hotFixed).
   * - scene: 이야기, the scene's title, to the story screen.
   * - run: 출격, "<토벌 이름> 토벌" or, a replay, "<이름> 다시 토벌" (a run with no name: its node
   *   title, "<제목> 다시"); to the party screen for it, its draft the saved party with any member
   *   new since (departFor). Off with 전원 과열 while every member is overheated (reached only on a
   *   run that fixes no one on the roster: one it fixes is overheated then, so the step is 먼저 진정).
   * - wait: 출격, off, with the first condition the blocked node waits on (or no note).
   * A screen this build does not have keeps the button off with 준비 중. The care lead (this.lead,
   * core/careLead.ts) is the care step with why 'lead', before any other. The earlier
   * chapters' runs are offered for a replay when this chapter has none won (core earlierRuns), as a
   * chapter that is 준비 중 has none.
   */
  private mainAction(ctx: GameCtx = getCtx(this), nodes: readonly NodeView[] = this.nodes(ctx)): MainAction {
    const earlier = earlierRuns(ctx.pack, ctx.progress, statsOf(ctx), chapterIdOf(ctx.pack, ctx.progress));
    // The run that would go out decides who is fixed: the node's run, or its rematch once its quest is done.
    const calm = (runId: string): string | null =>
      hotFixed(ctx.progress, fixedMembers(ctx.pack, ctx.progress, huntRunId(ctx.pack, ctx.progress, runId), ctx.tuning.partyMax), ctx.tuning)[0] ?? null;
    const step = nextStep(nodes, { lead: this.lead, earlier, calm });
    const soon = (key: 'Care' | 'Story' | 'Party'): boolean => !isImplemented(key);
    switch (step.kind) {
      case 'care': {
        const calm = step.why === 'calm', label = calm ? '먼저 진정' : '케어', who = withSubject(characterName(ctx.pack, step.char));
        return soon('Care') ? { step, label, sub: '준비 중', enabled: false, go: null } : {
          step, label, sub: calm ? `${who} 과열이에요` : `${who} 부르고 있어요`, enabled: true,
          go: () => this.go('Care', { char: step.char }),
        };
      }
      case 'scene':
        return soon('Story') ? { step, label: '이야기', sub: '준비 중', enabled: false, go: null } : {
          step, label: '이야기', sub: step.node.title, enabled: true, go: () => this.go('Story', { sceneId: step.node.ref }),
        };
      case 'run': {
        if (soon('Party')) return { step, label: '출격', sub: '준비 중', enabled: false, go: null };
        // A replay names the run that goes out (its rematch once its quest is done, core/rematch.ts).
        const name = ctx.pack.runs[huntRunId(ctx.pack, ctx.progress, step.node.ref)]?.name, able = this.ableCount(ctx) > 0;
        const sub = !able ? '전원 과열' : !step.replay ? step.node.title : name ? `${name} 다시 토벌` : `${step.node.title} 다시`;
        return { step, label: '출격', sub, enabled: able, go: () => this.departFor(step.node.ref) };
      }
      case 'wait': {
        const waits = step.node?.conditions.find(c => !c.met);
        return { step, label: '출격', sub: waits ? formatCondition(waits) : '', enabled: false, go: null };
      }
    }
  }

  /**
   * A tap on the primary button: the next step as it is at this moment (care in the lobby can change
   * it). False (nothing happens, no tap sounds) when that step takes no tap or the lobby is leaving.
   */
  private goNext(): boolean {
    const a = this.mainAction();
    return a.enabled && a.go !== null && a.go();
  }

  /**
   * To the party screen for a sortie on run `runId`, its draft the saved party plus any member new
   * since (core sortieDraft): only the party screen saves the party, so one who joined since would
   * otherwise wait outside it. The run that goes out is `runId`'s rematch once its quest is done
   * (core/rematch.ts huntRunId, critique 30: 무진, joined, is not fought as 폭주한 무진 again); the
   * party screen holds that id, so the result screen's 다시 토벌 keeps it. False (as go) when the
   * lobby is leaving already.
   */
  private departFor(runId: string): boolean {
    const ctx = getCtx(this);
    return this.go('Party', { runId: huntRunId(ctx.pack, ctx.progress, runId), draft: sortieDraft(ctx.progress, ctx.pack, ctx.tuning) });
  }

  /**
   * The primary button's step as the checks read it: its kind, what it points at, and whether it is
   * a replay; a care step also says why it calls (`why`: the lead or a fixed companion to calm), a
   * run step names the run that goes out (`runId`: the node's run, or its rematch).
   */
  private stepView(): { kind: NextStep['kind']; ref: string | null; replay: boolean; why?: 'lead' | 'calm'; runId?: string } | null {
    const s = this.primary?.step;
    if (!s) return null;
    switch (s.kind) {
      case 'care': return { kind: s.kind, ref: s.char, replay: false, why: s.why };
      case 'scene': return { kind: s.kind, ref: s.node.ref, replay: false };
      case 'run': {
        const ctx = getCtx(this);
        return { kind: s.kind, ref: s.node.ref, replay: s.replay, runId: huntRunId(ctx.pack, ctx.progress, s.node.ref) };
      }
      case 'wait': return { kind: s.kind, ref: s.node?.ref ?? null, replay: false };
    }
  }

  /** Re-reads progress into every readout: 결속, affection, 히트, goal card, tile captions, NEW tag, team row, wallet. */
  private refresh(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, p = ctx.progress;
    // 결속 (critique 9, 새4): the bar to his next 결속 장면 over every condition it asks (not affection
    // alone), how many are met or 지금 볼 수 있어요, and the first one still unmet; an empty bar and
    // 다음 결속 준비 중 when he has none left.
    const goal = this.bondGoal = nextBond(ctx.pack, p, statsFor(ctx.pack, p), this.featured, ctx.clock.now());
    const b = this.bond, barH = sp[2];
    b.bar.clear();
    drawBar(b.bar, t, { x: b.x, y: b.y - barH / 2, w: BOND_BAR_W, h: barH }, goal?.ratio ?? 0, col.gold);
    b.words.setText(bondWords(goal)).setColor(goal === null ? col.textDim : goal.ready ? col.gold : col.text);
    const waits = goal && !goal.ready ? goal.conditions.find(c => !c.met) : undefined;
    if (waits) fitText(b.hint, formatCondition(waits), b.hintRoom, 0.8);
    else b.hint.setText('').setScale(1);
    // 호감도: the value.
    this.affection.value.setText(String(p.affection[this.featured] ?? 0));
    // 히트 (Progress.fatigue): the value and its bar toward overheatAt, the bar in his level's colour
    // as in the care room (core heatLevel, ui HEAT_TONE); blood and the 과열 tag when overheated.
    const f = this.fatigue, fat = fatigueOf(p, this.featured), max = ctx.tuning.overheatAt, level = heatLevel(p, this.featured, ctx.tuning), hot = level === 'over';
    f.value.setText(String(fat)).setColor(hot ? col.danger : col.text);
    f.bar.clear();
    drawBar(f.bar, t, { x: f.barX, y: f.value.y - barH / 2, w: f.barW, h: barH }, fat / max, col[HEAT_TONE[level]]);
    f.tag.setVisible(hot);

    // Goal card: what comes next, and one diamond per main-path node (done filled, next outlined in gold).
    const nodes = this.nodes(ctx), next = nextNode(nodes), main = nodes.filter(n => n.main), counts = chapterCounts(nodes);
    const chapterId = chapterIdOf(ctx.pack, p), chapter = ctx.pack.chapters[chapterId];
    // A chapter with no node yet (준비 중): its story is still to come.
    const soon = chapter !== undefined && nodes.length === 0;
    const action = this.primary = this.mainAction(ctx, nodes);
    const bossLeft = this.paintGoal(ctx, nodes, action.step);
    // Up to the boss as drawn (his claws can reach left of his slot), a space[4] gap before him: a
    // longer scene title (its 「」, critique 47) shrinks, then is cut. The card's title names the
    // chapter, so a scene's title goes without it ("7화 「김 서린 휴게실」", core inChapter).
    const nextText = soon ? CHAPTER_SOON : next ? `다음 — ${inChapter(next.title, chapter?.title)}` : '이 장의 이야기를 모두 마쳤습니다';
    const nextEnd = Math.min(GOAL_BOSS.x, bossLeft === null ? GOAL_BOSS.x : bossLeft - sp[4]);
    fitText(this.goal.next, nextText, { w: nextEnd - this.goal.next.x, h: this.goal.nextH }, 0.8);
    // The diamonds stop where the 다음 line does: a long main path closes their gaps, then shrinks them (pipRow).
    const g = this.goal.marks.clear(), at = this.goal.marksAt, row = pipRow(main.length, nextEnd - at.x, sp[2], sp[2]);
    main.forEach((n, i) => {
      const done = n.state === 'done', isNext = n === next;
      drawDiamond(g, t, at.x + row.r + i * row.step, at.y, row.r, done || isNext ? col.gold : col.panelEdge, done);
    });
    this.goal.marksEnd = at.x + row.w;

    // Tiles.
    // As the gallery lists them: a member still to join has no cards yet (gallery.ts onRoster).
    const entries = onRoster(galleryVisible(galleryEntries(ctx.pack, p, statsOf(ctx)), ctx.pack, p, ctx.clock.now()), p);
    const fresh = entries.filter(e => e.state === 'new').length, unlocked = entries.filter(e => e.state !== 'locked').length;
    const partyReady = isImplemented('Party');
    this.tiles.party.setCaption(!partyReady ? '준비 중' : this.canGrow(ctx) ? '강화 가능' : `${p.party.length} / ${ctx.tuning.partyMax} 편성`).setDisabled(!partyReady);
    this.tiles.gallery.setCaption(fresh > 0 ? `새 장면 ${fresh}` : `해금 ${unlocked} / ${entries.length}`);
    this.galleryCount = { fresh, total: entries.length };
    this.newTag.setVisible(galleryHasNew(entries));
    this.storyCaption = soon ? `${chapter.title} 준비 중` : `${chapter?.title ?? chapterId} · ${counts.main.done} / ${counts.main.total}`;
    this.tiles.story.setCaption(this.storyCaption);
    // 케어: the care room; the caption counts the overheated, else the care chances left.
    const hotCount = overheatedIds(p, ctx.pack, ctx.tuning).length;
    this.careCaption = hotCount > 0 ? `과열 ${hotCount}명 · 진정 필요` : `케어 기회 ${p.careLeft} / ${ctx.tuning.careMax}`;
    this.tiles.care.setCaption(this.careCaption).setDisabled(this.featured === '');
    this.careDot.setVisible(this.lead !== null);
    this.paintTeam(ctx);
    // The primary: the next step (mainAction); a scene title too long for it shrinks, then is cut.
    this.sortie.setLabel(action.label).setDisabled(!action.enabled).fitSub(action.sub);
    this.wallet.setCurrency(p.currency);
    this.list?.refresh();
  }

  /**
   * The goal card's picture: the place of the hunt and its boss (a shadow while it is locked). The
   * hunt is the step's when the step is a run of this chapter, else the chapter's next one (core
   * sortieRun: the first not won, else the last); a chapter with no hunt shows the dormitory, and so
   * does one with no node yet (준비 중), although its primary replays an earlier chapter's hunt: the
   * card speaks of this chapter. Returns where the boss's drawing begins on the left (card x, inside
   * his frame's empty edge: ui/inkEdge.ts), or null with no boss.
   */
  private paintGoal(ctx: GameCtx, nodes: readonly NodeView[], step: NextStep): number | null {
    const node = step.kind === 'run' && nodes.includes(step.node) ? step.node : sortieRun(nodes)?.node;
    // The run that would go out: its rematch once its quest is done (core/rematch.ts), so the card
    // shows 거대 염 덩어리, not 폭주한 무진, for 재개발 구역 played again.
    const t = this.theme, r = GOAL_CARD, box = this.goal.picture.removeAll(true), run = node ? huntRunId(ctx.pack, ctx.progress, node.ref) : undefined;
    const def = run ? ctx.pack.runs[run] : undefined;
    const key = placeTexture(this, t, 'lobby-goal', stageTexture(this, def?.stage ?? PLACE.name), r.w, r.h, (w, h) => framePoints(w, h, t.shape.frameCut));
    box.add(this.add.image(0, 0, key).setOrigin(0).setScale(1 / BAKE));
    const boss = run ? runFoes(ctx.pack, run).filter(f => f.last).at(-1) : undefined;
    this.goal.bossLeft = null;
    this.goal.boss = boss?.id ?? null;
    if (!boss) return null;
    const look = foeLook(this, boss.id, GOAL_BOSS);
    const img = this.add.image(GOAL_BOSS.x + GOAL_BOSS.w / 2, GOAL_BOSS.y + GOAL_BOSS.h, look.key).setOrigin(look.originX, look.originY).setScale(look.scale);
    // A hunt still locked keeps its boss a shadow: the story has not shown him yet.
    if (node?.state === 'locked') img.setTint(hexToInt(mix(t.colors.bg, t.colors.accent, 0.12)));
    // Nothing of him past the card's frame line (his foot or shadow under the feet, a cell's lower edge).
    const top = img.y - img.displayHeight * img.originY, floor = r.h - t.shape.edge;
    if (top + img.displayHeight > floor) img.setCrop(0, 0, img.frame.width, Math.max(0, (floor - top) / img.scaleY));
    box.add(img);
    const left = img.x - img.displayWidth * img.originX;
    return this.goal.bossLeft = left + inkLeft(this, look.key) * img.displayWidth;
  }

  // --- actions -------------------------------------------------------------------------------

  /** Whether the wallet buys any member of the roster an upgrade. */
  private canGrow(ctx: GameCtx): boolean {
    return ctx.progress.roster.some(id => id in ctx.pack.characters && canUpgrade(ctx.progress, id, ctx.pack));
  }

  /** Roster members who are not overheated (who could sortie). */
  private ableCount(ctx: GameCtx = getCtx(this)): number {
    return ctx.progress.roster.filter(id => id in ctx.pack.characters && !isOverheated(ctx.progress, id, ctx.tuning)).length;
  }

  /** The standing slot for the featured member: his reference standing, else the labelled placeholder. */
  private dressStanding(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    this.standing.removeAll(true);
    this.featuredArt = this.featured ? textureResolver(this.textures)('lobby_' + this.featured) ?? textureResolver(this.textures)(portraitKey(this.featured)) : null;
    if (this.featuredArt) {
      const img = this.add.image(0, -STANDING.h, this.featuredArt).setOrigin(0.5, 0);
      if (img.width > img.height) {
        img.setPosition(960 - STANDING.x - STANDING.w / 2, -1080).setScale(Math.max(2400 / img.width, 1080 / img.height));
      } else img.setScale(STANDING_ART_W / img.width);
      this.standing.add(img);
    } else {
      const art = addFigure(this, t, this.featured, -STANDING.w / 2, -STANDING.h, STANDING.w, STANDING.h);
      this.standing.add(art);
    }
  }

  /** The speech panel (hidden until a tap on the standing). */
  private makeTalk(): void {
    const t = this.theme, sp = t.space;
    const panel = new Panel(this, TALK.x, TALK.y, TALK.w, 120, { variant: 'default', theme: t });
    const text = addText(this, t, 'body', '', t.colors.text, { wrapWidth: TALK.w - 2 * sp[6] }).setPosition(sp[6], sp[5]);
    panel.add(text);
    panel.setDepth(DEPTH.talk).setVisible(false);
    this.talk = { panel, text };
  }

  /**
   * A tap on the featured member: one of his lines in the speech panel, for a few seconds; while he
   * is the care lead, another line of his call (guide_lobby_care), which stays up. True when a line
   * shows (his zone then sounds the tap); false when the lobby refuses the tap (coming in, leaving,
   * a list, card, popup or menu up or still closing) or he has no line.
   */
  private say(): boolean {
    if (!this.ready || this.busy()) return false;
    const ctx = getCtx(this), call = this.leadLine();
    const raw = call ?? wordOf(ctx.pack, ctx.progress, this.featured, ctx.tuning, talkRng);
    if (!raw) return false;
    this.showTalk(raw, call !== null);
    return true;
  }

  /**
   * The care lead's call in the speech panel as the lobby comes in (or once the seen guides are read):
   * a line of guide_lobby_care that stays up. Nothing while there is no lead, he is not the one
   * standing, or the pool is missing or empty (a tap then brings his usual lines).
   */
  private sayLead(): void {
    if (!this.ready || this.leaving) return;
    const line = this.leadLine();
    if (line) this.showTalk(line, true);
  }

  /**
   * A line of the care lead's call (guide_lobby_care) while he is the one standing, else null (none,
   * or an empty pool): another than the one shown last when the pool has another.
   */
  private leadLine(): ScriptLine | null {
    if (this.lead === null || this.featured !== this.lead) return null;
    const pool = linePool(getCtx(this).pack, CARE_GUIDE_POOL.lobby), others = pool.filter(l => l !== this.leadSaid);
    const from = others.length > 0 ? others : pool;
    return from.length === 0 ? null : from[Math.min(from.length - 1, Math.floor(talkRng() * from.length))];
  }

  /** The care lead now (core/careLead.ts careLeadOn): none while the care room is not built or this launch has not read the seen guides yet. */
  private leadNow(ctx: GameCtx = getCtx(this)): string | null {
    if (!isImplemented('Care')) return null;
    return careLeadOn(ctx.tuning.careLead, ctx.pack, ctx.progress, statsOf(ctx), seenGuidesNow(this)?.ids() ?? null, guidesOn());
  }

  /**
   * The seen guides have been read since the lobby was built: the care lead is worked out again,
   * and a lead who is on now stands here (the kept 대표 동료 setting unchanged) and calls.
   */
  private applyLead(): void {
    const lead = this.leadNow();
    if (lead === this.lead) return;
    this.lead = lead;
    if (lead !== null && lead !== this.featured) this.showMember(lead);
    else this.refresh();
    this.sayLead();
    this.publish();
  }

  /** `raw` in the speech panel: for a few seconds, or kept up (`held`: the care lead's call). */
  private showTalk(raw: ScriptLine, held: boolean): void {
    const ctx = getCtx(this), t = this.theme, sp = t.space;
    const line = personalizeLine(raw, { name: ctx.progress.playerName, title: ctx.playerTitle });
    this.talkText = line.text;
    this.talkHeld = held;
    if (held) this.leadSaid = raw;
    const { panel, text } = this.talk;
    const w = held ? TALK_HELD.w : TALK.w, x = held ? TILE.xs[0] - TALK_HELD.gap - TALK_HELD.w : TALK.x;
    text.setWordWrapWidth(w - 2 * sp[6], true).setText(line.text);
    if (held && text.getWrappedText().length > 1) text.setText(breakAfterLastSentence(line.text));
    // The panel fits its text; rebuilt at the new height (Panel draws its frame once).
    const h = text.height + 2 * sp[5];
    const fresh = new Panel(this, x, TALK.y, w, h, { variant: 'default', theme: t }).setDepth(DEPTH.talk);
    panel.remove(text);
    fresh.add(text);
    panel.destroy();
    this.talk = { panel: fresh, text };
    fresh.setAlpha(0).setY(TALK.y + sp[4]);
    this.tweens.add({ targets: fresh, alpha: 1, y: TALK.y, duration: t.motion.panelIn.ms, ease: t.motion.panelIn.ease });
    this.talkTimer?.remove();
    this.talkTimer = held ? null : this.time.delayedCall(TALK.holdMs, () => {
      this.tweens.add({ targets: fresh, alpha: 0, duration: t.motion.panelOut.ms, ease: t.motion.panelOut.ease, onComplete: () => { if (this.talk.panel === fresh) { this.talkText = ''; this.publish(); } } });
    });
    this.publish();
  }

  /** The team row: a titled panel with one chip per member (painted by paintTeam). */
  private makeTeam(ctx: GameCtx): Panel {
    const t = this.theme, col = t.colors, sp = t.space;
    const panel = new Panel(this, TEAM.x, TEAM.y, TEAM.w, TEAM.h, { variant: 'inset', theme: t });
    const c = panel.content();
    this.teamTitle = addText(this, t, 'caption', '팀 컨디션', col.gold).setPosition(c.x, c.y);
    panel.add(this.teamTitle);
    const ids = ctx.progress.roster.filter(id => id in ctx.pack.characters).slice(0, ctx.tuning.partyMax);
    const top = c.y + this.teamTitle.height + sp[3];
    ids.forEach((id, i) => {
      const x = c.x + i * (TEAM.chipW + TEAM.chipGap);
      const content = this.add.container(x, top);
      const hit = this.add.zone(x, top, TEAM.chipW, c.y + c.h - top).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => { if (this.feature(id)) soundCue(this, 'ui.tap'); });
      panel.add([content, hit]);
      this.teamChips.set(id, { rect: { x: TEAM.x + x, y: TEAM.y + top, w: TEAM.chipW, h: c.y + c.h - top }, content });
    });
    return panel;
  }

  /** Each chip: the face (gold edge on the featured), the name, a 히트 bar in his level's colour (core heatLevel), and 과열 in blood. */
  private paintTeam(ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, p = ctx.progress, max = ctx.tuning.overheatAt;
    const art = textureResolver(this.textures);
    for (const [id, chip] of this.teamChips) {
      chip.content.removeAll(true);
      const level = heatLevel(p, id, ctx.tuning), hot = level === 'over', fat = fatigueOf(p, id);
      const well = { x: (TEAM.chipW - TEAM.face) / 2, y: 0, w: TEAM.face, h: TEAM.face };
      const g = this.add.graphics();
      g.fillStyle(hexToInt(id === this.featured ? col.gold : col.panelEdge)).fillRect(well.x - 2, well.y - 2, well.w + 4, well.h + 4);
      g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.12))).fillRect(well.x, well.y, well.w, well.h);
      chip.content.add(g);
      const face = faceArt(art, id);
      if (face) chip.content.add(addCoverArt(this, face, well));
      else chip.content.add(addFigure(this, t, id, well.x, well.y, well.w, well.h));
      const name = addText(this, t, 'caption', characterName(ctx.pack, id), id === this.featured ? col.text : col.textDim)
        .setOrigin(0.5, 0).setPosition(TEAM.chipW / 2, well.h + sp[2]);
      const bar = this.add.graphics();
      drawBar(bar, t, { x: well.x, y: name.y + name.height + sp[2], w: well.w, h: sp[1] + 2 }, fat / max, col[HEAT_TONE[level]]);
      chip.content.add([name, bar]);
      // His level in the face's lower corner.
      if (!hot) {
        const lv = addText(this, t, 'numberSmall', `LV ${levelOf(p, id, ctx.tuning)}`, col.gold).setOrigin(1, 1).setPosition(well.x + well.w - sp[1], well.y + well.h);
        chip.content.add([this.add.graphics().fillStyle(hexToInt(col.bg), 0.72).fillRect(well.x + well.w - lv.width - sp[3], well.y + well.h - 28, lv.width + sp[3], 28), lv]);
      }
      if (hot) {
        // Blood over the face and a 과열 strip along its bottom, clear of his eyes.
        chip.content.add(this.add.graphics().fillStyle(hexToInt(col.danger), 0.22).fillRect(well.x, well.y, well.w, well.h));
        chip.content.add(addStateTag(this, t, { x: well.x, y: well.y + well.h - 26, w: well.w, h: 26 }, '과열', col.danger));
      }
      // The kept 대표 동료 (Settings.lobbyRep): a gold 대표 tag over the face's top-left corner.
      if (id === ctx.settings.lobbyRep) chip.content.add(addStateTag(this, t, { x: well.x, y: well.y, ...REP_TAG }, '대표', col.gold));
    }
  }

  /**
   * A team chip tap: that member stands in the lobby and is kept as the 대표 동료 (Settings.lobbyRep,
   * critique 66), who stands here and greets on the next launches too. A tap on the one standing
   * keeps him without bringing him in again. False (nothing happens) while the lobby takes no tap;
   * the chip sounds the button tap otherwise.
   */
  private feature(id: string): boolean {
    if (!this.ready || this.busy()) return false;
    if (getCtx(this).settings.lobbyRep !== id) commitSettings(this, { ...getCtx(this).settings, lobbyRep: id });
    if (id === this.featured) {
      this.paintTeam(getCtx(this));
      this.publish();
      return true;
    }
    this.registry.set(LOBBY_CHAR_KEY, id);
    this.showMember(id);
    this.publish();
    return true;
  }

  /** Member `id` stands in the lobby (his name band and readouts follow; the speech panel goes). */
  private showMember(id: string): void {
    const t = this.theme;
    this.featured = id;
    this.setName(id);
    this.talkTimer?.remove();
    this.talk.panel.setVisible(false);
    this.talkText = '';
    this.talkHeld = false;
    this.dressStanding();
    this.standing.setAlpha(0);
    this.tweens.add({ targets: this.standing, alpha: 1, duration: t.motion.panelIn.ms, ease: t.motion.panelIn.ease });
    this.refresh();
  }

  /**
   * The menu: settings, help, versions and 타이틀로. False (nothing happens, the plate sounds no tap)
   * while the lobby comes in, is leaving, or has something open over it or still closing (busy():
   * a list or popup's field is cleared only once its exit motion ends).
   */
  private openMenu(): boolean {
    if (!this.ready || this.busy()) return false;
    this.gameMenu = new GameMenu(this, this.theme, {
      action: { label: '타이틀로', run: () => this.go('Title') },
      // 공공장소 가리기 takes the CG backdrop away at once, and gives it back.
      onSettings: () => dressStage(this, this.backdrop, this.backdropPlace, () => this.publish()),
      onChange: () => this.publish(),
      onClose: () => { this.gameMenu = null; this.publish(); },
    });
    this.publish();
    return true;
  }

  /**
   * Opens the chapter's node list (이야기 tile and goal card), on this chapter, with a tab for each
   * chapter from the first to this one once there are two (core chapterTabs). False when it is open
   * already or the lobby is leaving (nothing happens).
   */
  private openChapter(): boolean {
    if (this.list || this.leaving) return false;
    const ctx = getCtx(this), t = this.theme;
    const chapterId = chapterIdOf(ctx.pack, ctx.progress);
    const ids = chapterTabs(ctx.pack, ctx.progress);
    const nodesOf = (id: string): NodeView[] => { const c = getCtx(this); return chapterNodes(c.pack, c.progress, statsOf(c), id); };
    this.list = new ChapterList(this, {
      theme: t,
      chapters: (ids.length > 0 ? ids : [chapterId]).map(id => ({
        id, title: ctx.pack.chapters[id]?.title ?? id, eyebrow: `CHAPTER ${String(chapterNumber(ctx.pack, id)).padStart(2, '0')}`,
      })),
      current: chapterId,
      nodes: nodesOf,
      nextId: id => nextNode(nodesOf(id))?.id ?? null,
      counts: id => chapterCounts(nodesOf(id)),
      actionFor: n => this.actionFor(n),
      openText: n => this.openText(n),
      recordFor: n => this.recordFor(n),
      onClose: () => { this.list = null; this.publish(); },
      // Also once the panel has come to rest after its entrance (Modal.OPENED): its tabs' and rows' rects are final then.
      onChange: () => this.publish(),
    });
    this.publish();
    return true;
  }

  /**
   * A node row's button: scenes go to Story, runs to Party, care works here, minigames wait. A seen
   * scene that stands in for content this boot does not have gets none (standIn.ts): its replay
   * would show the stand-in's text. A won 전담 의뢰 whose story after is still unseen plays that
   * story first (뒤 이야기, core story.ts commissionAfter; `due`, so the list opens on it): no other
   * row leads to it.
   */
  private actionFor(n: NodeView): NodeAction | null {
    if (n.state === 'locked' || (n.type === 'scene' && !playable(getCtx(this).pack, n.ref))) return null;
    const soon: NodeAction = { label: '준비 중', enabled: false, run: () => {} };
    const done = n.state === 'done';
    switch (n.type) {
      case 'scene': return isImplemented('Story') ? { label: done ? '다시 보기' : '보기', enabled: true, run: () => this.go('Story', { sceneId: n.ref }) } : soon;
      case 'run': {
        const after = done && isImplemented('Story') ? commissionAfter(getCtx(this).pack, getCtx(this).progress, n.ref) : null;
        if (after) return { label: '뒤 이야기', enabled: true, due: true, run: () => this.go('Story', { sceneId: after }) };
        return isImplemented('Party') ? { label: done ? '다시 토벌' : '출격', enabled: true, run: () => this.departFor(n.ref) } : soon;
      }
      case 'interact': return { label: '케어', enabled: true, run: () => this.go('Care', { char: n.ref }) };
      case 'minigame': return soon;
    }
  }

  /**
   * A done hunt row's record (통합 할 일 15): the hunt the row sends out now (core/rematch.ts
   * huntRunId: the rematch once 폭주한 무진 is beaten), its wins and best rounds, and a star per medal
   * of that hunt, lit for one ever earned. Null for any other row.
   */
  private recordFor(n: NodeView): NodeRecord | null {
    const ctx = getCtx(this);
    if (n.type !== 'run' || n.state !== 'done') return null;
    const runId = huntRunId(ctx.pack, ctx.progress, n.ref), run = ctx.pack.runs[runId];
    if (!run) return null;
    const rec = huntRecord(ctx.progress, runId);
    return { text: recordText(rec), stars: medalIds(run).map(id => rec.medals.includes(id)) };
  }

  private openText(n: NodeView): string {
    switch (n.type) {
      case 'scene': return n.kind === SCENE_KIND_NAMES.adult ? SCENE_KIND_NAMES.adult : '이야기 장면';
      case 'run': return runRowText(getCtx(this).pack, n.ref);
      case 'interact': return '케어 · 호감도와 과열 진정';
      case 'minigame': return '준비 중';
    }
  }

  /**
   * Opens the chapter-open card when a commit has moved the player on to the next chapter since the
   * lobby last showed one (ctx.ts CHAPTER_OPENED_KEY), once: the move is taken from the registry as
   * the card opens. Called as the lobby becomes ready, before the content, update and event popups
   * can take their turn (they wait while it is open, busy()).
   */
  private openChapterCard(): void {
    const move = this.registry.get(CHAPTER_OPENED_KEY) as ChapterOpened | undefined;
    if (!move || this.busy()) return;
    this.registry.remove(CHAPTER_OPENED_KEY);
    const ctx = getCtx(this);
    if (!Object.hasOwn(ctx.pack.chapters, move.to)) return;
    const ch = ctx.pack.chapters[move.to];
    const soon = chapterNodes(ctx.pack, ctx.progress, statsOf(ctx), move.to).length === 0;
    const card = this.opened = new ChapterOpenPopup(this, this.theme, move.to, chapterNumber(ctx.pack, move.to), ch.title, soon, () => {
      if (this.opened === card) this.opened = null;
      this.openResume();
      this.publish();
    });
    // Where 확인 is, once the card has come to rest after its entrance.
    card.modal.once(Modal.OPENED, () => this.publish());
  }

  /**
   * Opens the left-run card when the save keeps a hunt left when the app closed and no run is in
   * progress (runSession.ts leftRun). Called as the lobby becomes ready and once the chapter-open card
   * has closed, before the content, update and event popups take their turn (they wait while it is open).
   */
  /**
   * The back button with no popup open (backRoute.ts): the lobby is the first screen, so it asks
   * 「게임을 끝낼까요?」 where the game can quit itself (in a browser it does nothing).
   */
  onBack(): boolean {
    if (this.boardPanel) { this.boardPanel.back(); return true; }
    if (!this.ready || this.busy() || !canExit()) return true;
    this.quit = new QuitPopup(this, this.theme, {
      trouble: () => getCtx(this).saveTrouble(),
      onQuit: () => exitApp(),
      onClose: () => { this.quit = null; this.publish(); },
      onChange: () => this.publish(),
    });
    this.publish();
    return true;
  }

  private openResume(): void {
    if (this.busy() || !this.ready) return;
    const left = leftRun(this);
    if (!left) return;
    const ctx = getCtx(this);
    const card = this.resume = new ResumePopup(this, this.theme, ctx.tuning, ctx.pack, left.rs,
      () => this.goOn(left), () => this.giveUpLeft(left), () => {
        if (this.resume === card) this.resume = null;
        this.publish();
      });
    // Where the buttons are, once the card has come to rest after its entrance.
    card.modal.once(Modal.OPENED, () => this.publish());
  }

  /** 이어 하기: the left run is the run in progress again; the run hub sends it on to where it stands. */
  private goOn(left: RunSession): void {
    restoreRun(this, left);
    this.go('Run');
  }

  /** 그만두기 (after the hold): the left run ends lost (core abandonRun) and the result settles it. */
  private giveUpLeft(left: RunSession): void {
    restoreRun(this, { ...left, rs: abandonRun(left.rs) });
    this.go('Result');
  }

  /** True while the lobby is leaving or something is open over it (covered). */
  private busy(): boolean {
    return this.leaving || this.covered();
  }

  /** True while something is open over the lobby: a list, a card or a popup, the menu, the title picker. */
  private covered(): boolean {
    return this.boardPanel !== null || this.list !== null || this.opened !== null || this.resume !== null || this.quit !== null || this.updatePopup !== null || this.contentPopup !== null || this.notice !== null || this.gameMenu !== null || this.picker !== null;
  }

  /**
   * The speech panel hides while something is open over the lobby (the care lead's call stays up and
   * would show through a popup's veil) and comes back once it is closed, if its line is still up.
   * publish() calls it: every opening and closing publishes.
   */
  private syncTalk(): void {
    if (this.talk) this.talk.panel.setVisible(this.talkText !== '' && !this.covered());
  }

  /**
   * Wipes to `key` when that scene exists (unbuilt ones are disabled before a tap can get here);
   * false when it does not or the lobby is leaving already (nothing happens: a Button whose onTap
   * returns this sounds no tap then).
   */
  private go(key: 'Party' | 'Story' | 'Gallery' | 'Care' | 'Title' | 'Event' | 'Run' | 'Result', data?: object): boolean {
    if (this.leaving || !isImplemented(key)) return false;
    this.leaving = true;
    this.list?.modal.close();
    this.gameMenu?.close();
    if (this.notice && !this.notice.modal.closing) this.notice.modal.close();
    if (this.picker && !this.picker.modal.closing) this.picker.modal.close();
    this.publish();
    wipeTo(this, this.theme, key, data);
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  /** Opens the update popup for `offer` (offerAppUpdateWhenSafe: the lobby is up with nothing open). */
  private openUpdate(offer: UpdateOffer, up: NonNullable<GameCtx['appUpdate']>): void {
    const popup = this.updatePopup = new UpdatePopup(this, this.theme, offer, up.updater, up.url, () => this.publish(), () => {
      if (this.updatePopup === popup) this.updatePopup = null;
      this.publish();
    });
    this.publish();
  }

  /** Opens the content popup (watchContentWhenSafe: the lobby is up with nothing open). */
  private openContent(): void {
    const popup = this.contentPopup = new ContentPopup(this, this.theme, getCtx(this).content, this.scene.key, () => this.publish(), () => {
      if (this.contentPopup === popup) this.contentPopup = null;
      this.publish();
    });
    // The buttons' rects are final once the popup has come in.
    this.time.delayedCall(this.theme.motion.panelIn.ms, () => this.publish());
    this.publish();
  }

  /** Where a tap on the player plate lands, in world px. */
  private plateRect(): Rect {
    const z = this.plate!.hit, b = this.plate!.box;
    return { x: b.x + z.x, y: b.y + z.y, w: z.width, h: z.height };
  }

  /** Where a tap on the character lands now, in world px (the zone over his face first). */
  private tapRects(): Rect[] {
    return this.tapZones.map(z => ({ x: z.x, y: z.y, w: z.width, h: z.height }));
  }

  /** Opens the new-event notice for `ev` (announceEventWhenSafe: the lobby is up with nothing open). */
  private openNotice(ev: EventDef): void {
    const ctx = getCtx(this);
    const notice = this.notice = new EventNoticePopup(this, this.theme, ctx.pack, ev, ctx.clock.now(), () => this.go('Event', { eventId: ev.id }), () => {
      if (this.notice === notice) this.notice = null;
      this.publish();
    });
    this.time.delayedCall(this.theme.motion.panelIn.ms, () => this.publish());
    this.publish();
  }

  private publish(): void {
    const ctx = getCtx(this);
    this.syncTalk();
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    publishState(this, 'lobby', {
      ready: this.ready && !this.leaving,
      backdrop: stageView(this, this.backdrop),
      featured: {
        id: this.featured, name: characterName(ctx.pack, this.featured), affection: ctx.progress.affection[this.featured] ?? 0, art: this.featuredArt,
        kept: ctx.settings.lobbyRep === this.featured,
        bond: this.bondGoal ? {
          sceneId: this.bondGoal.sceneId, title: this.bondGoal.title, ready: this.bondGoal.ready,
          met: this.bondGoal.met, total: this.bondGoal.total, ratio: this.bondGoal.ratio,
        } : null,
        bondText: this.bond.words.text,
        bondHint: this.bond.hint.text || null,
      },
      nodes: this.nodes(ctx).map(n => ({
        id: n.id, type: n.type, ref: n.ref, kind: n.kind, title: n.title, state: n.state,
        missing: n.conditions.filter(c => !c.met).map(formatCondition),
      })),
      buttons: {
        party: btn(this.tiles.party), gallery: { ...btn(this.tiles.gallery), isNew: this.newTag.visible, ...this.galleryCount },
        story: { ...btn(this.tiles.story), caption: this.storyCaption }, care: { ...btn(this.tiles.care), caption: this.careCaption, dot: this.careDot.visible }, sortie: {
          ...btn(this.sortie), sub: this.sortie.subText, label: this.sortie.labelText, step: this.stepView(), subRect: this.sortie.subBounds(),
          chevronsX: this.sortie.chevronsLeft(),
        },
        menu: btn(this.menu),
      },
      board: { ...btn(this.boardEntry), dot: this.boardDot.visible, open: !!this.boardPanel },
      wallet: this.wallet.bounds(),
      fatigue: fatigueOf(ctx.progress, this.featured),
      overheated: isOverheated(ctx.progress, this.featured, ctx.tuning),
      heatTone: HEAT_TONE[heatLevel(ctx.progress, this.featured, ctx.tuning)],
      careLeft: ctx.progress.careLeft,
      team: [...this.teamChips].map(([id, c]) => ({
        id, rect: c.rect, fatigue: fatigueOf(ctx.progress, id), overheated: isOverheated(ctx.progress, id, ctx.tuning), tone: HEAT_TONE[heatLevel(ctx.progress, id, ctx.tuning)],
      })),
      talk: this.talkText || null,
      talkHeld: this.talkText !== '' && this.talkHeld,
      // The speech panel shows now (it hides while something is open over the lobby, syncTalk).
      talkShown: this.talkText !== '' && this.talk.panel.visible,
      careLead: this.lead,
      talkTarget: this.tapRects()[0],
      talkTargets: this.tapRects(),
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
      modal: this.boardPanel ? 'bulletins' : this.opened ? 'chapterOpen' : this.resume ? 'resume' : this.quit ? 'quit' : this.contentPopup ? 'content' : this.updatePopup ? 'update' : this.notice ? 'notice' : this.picker ? 'title' : this.list ? 'chapter' : this.gameMenu ? 'menu' : null,
      chapterOpen: this.opened?.view() ?? null,
      resume: this.resume?.view() ?? null,
      quit: this.quit?.view() ?? null,
      update: this.updatePopup?.view() ?? null,
      content: this.contentPopup?.view() ?? null,
      events: {
        entry: { ...btn(this.eventEntry), dot: this.eventDot.visible },
        banner: this.banner ? {
          rect: { x: BANNER.x, y: BANNER.y, w: BANNER.w, h: BANNER.h }, eventId: this.banner.ev.id, phase: eventPhase(this.banner.ev, ctx.clock.now()),
          title: this.banner.title, left: this.banner.left.text, dot: this.banner.dot.visible,
        } : null,
      },
      notice: this.notice?.view() ?? null,
      player: this.plate ? {
        rect: this.plateRect(), title: shownTitle(ctx.progress), chip: this.plate.parts.chipText,
        chipRect: this.plate.parts.chip ? { ...this.plate.parts.chip, x: PLAYER_PLATE.x + this.plate.parts.chip.x, y: PLAYER_PLATE.y + this.plate.parts.chip.y } : null,
      } : null,
      titlePicker: this.picker?.view() ?? null,
      nodeActions: this.list ? Object.fromEntries([...this.list.actions].map(([id, b]) => [id, { ...btn(b), label: b.labelText }])) : {},
      chapterList: this.list ? this.list.view() : null,
      chapter: { id: chapterIdOf(ctx.pack, ctx.progress), soon: ctx.pack.chapters[chapterIdOf(ctx.pack, ctx.progress)] !== undefined && this.nodes(ctx).length === 0 },
      goalNext: this.goal.next.text,
      goalNextRect: rectOf(this.goal.next.getBounds()),
      goalBoss: this.goal.boss,
      goalBossLeft: this.goal.bossLeft === null ? null : this.goal.picture.getWorldTransformMatrix().tx + this.goal.bossLeft,
      goalMarksEnd: this.goal.picture.getWorldTransformMatrix().tx + this.goal.marksEnd,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
