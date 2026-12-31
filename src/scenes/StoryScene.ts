import { addText, fitText } from '../ui/text';
// Story — the visual-novel screen (docs/ui/ui-direction.md §3.11, Task 13). Story scenes and adult
// scenes (the repo holds dummy text only) play here alike, one SceneDef at a time:
//   start     `{ sceneId, from? }` from the lobby's chapter list, the gallery or the event hub, `{ sceneId,
//             run }` from the party screen's 출격 (a run's intro); with no data, the
//             address's `?script=<SceneDef id>` (R12). A scene that cannot play warns on the console
//             and the lobby opens instead — never a crash. Whether a scene is unlocked is the
//             caller's question (the lobby and gallery offer only playable ones).
//   stage     background, CG and up to three standings (StoryStage) from core stageAt(): bg and cg
//             carry over until a line changes them; the speaker stands lit and in front. The
//             script's own backgrounds and CGs load as the scene opens and leave with it. A CG is
//             shown whole, and the window goes sheer over it (cgVeilAlpha) so the picture shows.
//             With CG 감상 on (메뉴 › 설정, tuning cgView; spec 2026-12-28-cg-viewing-design §2) a page that
//             brings in a new CG lowers the window first (DialogueBox lower): the whole picture, then
//             a tap (under auto, cgViewMs) brings the window back and the line types out. Not under skip.
//             Under 공공장소 가리기 (메뉴 › 설정, spec §4) no CG shows, the page's place in its stead;
//             the pictures still load, so a change under the story's menu shows or hides it at once.
//   window    the DialogueBox with its controls (로그 / 오토 / 스킵 / 숨김) and the menu plate
//             (disabled until a menu exists). A tap anywhere on the stage is a tap on the window.
//   names     every line goes through personalizeLine() as it is shown: {{user}} becomes the
//             player's name and {{title}} the honorific (R24); when the protagonist speaks the name
//             plate carries the honorific as its title. The scripts stay raw.
//   choices   Secondary buttons at (480, 300 + 120i, 960 x 96), label left. The stage dims
//             under them (bg at half the scrim) while the question stays lit in the window; they
//             deal in (cardDeal, stagger) and take taps after skipGuard; the pick shows gold, the
//             rest fade, and the story goes on at its goto. Hidden with the window (숨김).
//   backlog   every line read so far, names filled in; the window is paused while it is open.
//   sound     the script's cues (통합 할 일 13, spec 2026-12-30-sound-design rules 8-11): the music is
//             the last `[음악: …]` along the lines read (core musicAt; none: the table's `story`),
//             asked as the scene opens and as a page brings a new one; a page plays its
//             `[효과음: …]` once and its `[화면: 흔들림|번쩍]` (a camera shake, under 화면 흔들림 끄기
//             none; a white flash). Not while skipping, nor on the page skip stops on: once skip
//             ends, the music is the one of the page it stopped on. A page that comes in under the
//             menu, the backlog or the skip question plays its cues when they close. The effects are
//             read ahead.
//   auto/skip auto waits at choices; skip stops at choices and on the scene's last page. Skip runs
//             through every line ("read lines only" needs read tracking: a later task). `fast`
//             (과열 진정's 빨리 보기) opens the scene with skip on. On a scene not seen yet the
//             window's 스킵 asks once a play before it skips (skipPopup.ts SkipAsk; critique 43).
//   end       the first time a scene ends, its choices' flags and affection and its onComplete
//             (bonus, flags, heat) go into progress and are saved (finishStory), and a 결속 장면 or
//             an attack episode releases its character's 히트 to 0 (story.ts releasedBy), by
//             whichever screen it was opened from; a replay changes nothing, and so does a scene
//             that stands in for content this boot does not have (SceneDef standIn). A 과열 진정
//             scene (`calm`) saves the calm with its end only. When
//             a 결속 장면's play gave something (a first view's gains or its release of 히트, a calm), a small reward panel
//             over the last frame says what, and what his next goal is (bondReward.ts); it goes on
//             by itself after motion bondReward, or at a tap. Then back to the screen it came from, or on to the scene's `next` (another story
//             that keeps the same `from`, once its conditions hold in the new progress (core
//             chainTarget), or a run's party screen, opened with the sortie draft as the lobby's
//             출격 opens it: core sortieDraft) on a first play only. A run's intro (`run`,
//             from the party screen's 출격) goes on into that run instead, and leaving it goes back
//             to the party screen. Opened from
//             the event hub (`from: 'Event'`, with its `eventId`), it goes back to the hub showing
//             that event, and a chain into a run carries the way back to it (eventRoute.ts).
import * as Phaser from 'phaser';
import { nextBond } from '../core/bond';
import { bondReward, type BondReward } from '../core/bondView';
import { calmOverheat, fatigueOf, isOverheated } from '../core/care';
import { castOf } from '../core/content';
import { characterName, sceneTitle } from '../core/labels';
import { huntRunId } from '../core/rematch';
import { sortieDraft } from '../core/sortie';
import { SOUND_TABLE, cueNames } from '../core/sound';
import {
  advance, atEnd, backlog, chainTarget, current, finishStory, firstViewHeat, lineScreen, lineSfx, musicAt, releasedBy, scriptSfx, stageAt, startStory,
  type StoryCursor,
} from '../core/story';
import { PLAYER_SPEAKER, fillNames, personalizeLine, type PlayerNames } from '../core/text';
import type { Progress } from '../core/progress';
import type { HeatChange, SceneDef, ScriptLine } from '../core/types';
import { params } from '../hook';
import { textureResolver } from '../ui/art';
import { loadArt } from '../ui/artLoad';
import { Backlog } from '../ui/Backlog';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { DialogueBox, type Choice } from '../ui/DialogueBox';
import { SAFE, centerCamera, slots, viewArea, type Rect } from '../ui/layout';
import { storyPictures } from '../ui/storyArt';
import { loadStoryArt, wallClock } from '../ui/storyArtLoad';
import { soundCue } from '../ui/soundCue';
import { StoryStage, type StageView } from '../ui/StoryStage';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { BondRewardPanel } from './bondReward';
import type { PartyData } from './PartyScene';
import { commitProgress, getCtx, statsOf } from './ctx';
import { carry, eventReturnOf, hubData, type EventReturn } from './eventRoute';
import { GameMenu } from './GameMenu';
import { SkipAsk } from './skipPopup';
import { publishState } from './hookState';
import { uiBounds } from './uiBounds';
import type { BackHandler } from './backRoute';

/** The screens a story returns to. */
export type StoryFrom = 'Lobby' | 'Gallery' | 'Care' | 'Event' | 'Party';

/**
 * What starts a story: the SceneDef to play and where to go after it (the lobby by default); from
 * the care room, the member to select there again (a 과열 진정 scene) and `calm`, the member the
 * scene calms: his 과열 진정 is saved with the scene's end, and not at all when the story is left
 * before it; from the event hub, the event it showed (eventRoute.ts). `run`: the scene is that run's
 * intro (RunDef `intro`), played from the party screen's 출격: its end starts the run (never a
 * chain), and 이야기 나가기 goes back to the party screen for it. `fast`: the scene opens with the
 * window's skip on (과열 진정's 빨리 보기, 통합 할 일 5); skip still stops at a choice and on the last page.
 * From the party screen (a 결속 장면 an upgrade opened, played with 지금 보기), `party`: that screen
 * as it was (its run, its way back to the hub, the draft and the member shown), to come back to.
 */
export type StoryData = {
  sceneId?: string; from?: StoryFrom; char?: string; calm?: string; eventId?: string; run?: string; fast?: boolean;
  party?: PartyData;
};

/** §3.11 choices: left edge, first row, row pitch, size. */
const CHOICE = { x: 480, y: 300, pitch: 120, w: 960, h: 96 } as const;
/** Draw order: the stage (0), the tap-anywhere zone, the choices' dimmer, the window and menu, choices, the backlog, the reward panel. */
const DEPTH = { tap: 1, dim: 5, box: 10, choices: 20, backlog: 30, reward: 40 } as const;

/** The story screen. */
export class StoryScene extends Phaser.Scene implements BackHandler {
  private theme!: Theme;
  private def!: SceneDef;
  private cur!: StoryCursor;
  private from: StoryFrom = 'Lobby';
  /** The care room's member to come back to (from 'Care'). */
  private char: string | undefined;
  /** The member this scene calms when it ends (StoryData `calm`). */
  private calm: string | undefined;
  /** The event hub's event to come back to (from 'Event'). */
  private back: EventReturn | null = null;
  /** The run this scene is the intro of (StoryData `run`): its end starts it, leaving goes back to its party screen. */
  private run: string | undefined;
  /** The party screen to come back to as it was (from 'Party', StoryData `party`). */
  private party: PartyData | undefined;
  private names: PlayerNames = { name: '', title: '' };
  /** The scene's name at the top left (labels.ts sceneTitle). */
  private heading = '';
  private replay = false;
  /** The scene opened with the window's skip on (StoryData `fast`, 과열 진정's 빨리 보기). */
  private fast = false;
  /** The first-view reward panel once the scene has ended (bondReward.ts), or null. */
  private reward: BondRewardPanel | null = null;
  private ready = false;
  private finished = false;
  private stage!: StoryStage;
  private box!: DialogueBox;
  private menu!: Button;
  private log!: Backlog;
  private tapZone!: Phaser.GameObjects.Zone;
  private choiceLayer!: Phaser.GameObjects.Container;
  private choiceDim!: Phaser.GameObjects.Graphics;
  private choiceButtons: Button[] = [];
  /** The menu popup, while it is open (the window is paused under it). */
  private gameMenu: GameMenu | null = null;
  /** The skip question, while it is open (the window is paused under it). */
  private skipAsk: SkipAsk | null = null;
  /** True once the player said 스킵 on the skip question: this play does not ask again. */
  private skipAsked = false;
  /** The CG the last page showed (CG 감상 lowers the window only for a new one). */
  private lastCg: string | null = null;
  private choicesReady = false;
  private picking = false;
  private guard: Phaser.Time.TimerEvent | null = null;
  /** The script line on screen, raw, and as shown (names filled in). */
  private sceneLabel!: Phaser.GameObjects.Text;
  private placeLabel!: Phaser.GameObjects.Text;
  private raw: ScriptLine | null = null;
  private shown: ScriptLine | null = null;
  /** The state last published, packed into one number (see signature()). */
  private sig = -1;
  /** The stage's layer counts last published (StoryStage.layerKey): a fade's end changes them between pages. */
  private stageSig = -1;
  /** The window's veil last published: republished once a thinning or thickening has ended. */
  private veilSig = -1;
  /** 1 once the wait for the scene's pictures went into its second round (ui/storyArtLoad.ts), else 0. */
  private artRetry: 0 | 1 = 0;
  /** The music the story last asked for (null: none yet), so a page asks again only for another. */
  private music: string | null = null;
  /** How many times the story asked for music, for the checks. */
  private musicAsks = 0;
  /**
   * A page's cues waiting for the window: the page came in under the menu, the backlog or the skip
   * question (a choice's fade lets them open), so its sound and screen effects wait until they close.
   */
  private held: ScriptLine | null = null;
  /** The window's skip as watch() last saw it: its end brings the music up to the page. */
  private skipWas = false;
  /** How many times the story shook and flashed the screen (`[화면: …]`), for the checks. */
  private effects = { shake: 0, flash: 0 };

  constructor() { super('Story'); }

  create(data?: StoryData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme;
    this.ready = false;
    this.finished = false;
    this.choiceButtons = [];
    this.choicesReady = false;
    this.picking = false;
    this.guard = null;
    this.raw = null;
    this.shown = null;
    this.sig = -1;
    this.stageSig = -1;
    this.veilSig = -1;
    this.gameMenu = null;
    this.skipAsk = null;
    this.skipAsked = false;
    this.lastCg = null;
    this.reward = null;
    this.fast = data?.fast === true;
    this.input.enabled = true;
    centerCamera(this);

    const id = data?.sceneId ?? params.get('script') ?? '';
    const def = ctx.pack.scenes[id];
    let cur: StoryCursor | null = null;
    try {
      if (def) cur = startStory(def.script, ctx.pack);
    } catch (e) {
      console.warn(`story: scene '${id}' cannot start:`, e);
    }
    if (!def || !cur) {
      console.warn(`story: no playable scene '${id}'; opening the lobby instead`);
      this.scene.start('Lobby');
      return;
    }
    this.def = def;
    this.cur = cur;
    this.music = null;
    this.musicAsks = 0;
    this.held = null;
    this.skipWas = false;
    this.effects = { shake: 0, flash: 0 };
    // The music of the first page (or the table's), and the script's effects read ahead.
    this.syncMusic();
    ctx.sound.prepare([...scriptSfx(ctx.pack.scripts[def.script]), ...cueNames([])]);
    this.back = eventReturnOf(data);
    this.from = data?.from === 'Gallery' || data?.from === 'Care' || data?.from === 'Party' ? data.from : this.back ? 'Event' : 'Lobby';
    this.char = data?.char;
    this.calm = data?.calm;
    this.run = typeof data?.run === 'string' && data.run !== '' ? data.run : undefined;
    this.party = this.from === 'Party' ? data?.party : undefined;
    // A scene that stands in for content this boot does not have plays like a replay: it records
    // nothing and chains to nothing (standIn.ts, critique 새1).
    this.replay = ctx.progress.seenScenes.includes(def.id) || def.standIn !== undefined;
    this.names = { name: ctx.progress.playerName, title: ctx.playerTitle };

    this.artRetry = 0;
    const keys = storyPictures(ctx.pack.scripts[def.script], key => (ctx.storyArt.keys.includes(key) ? key : null))
      .filter(key => !this.textures.exists(key));
    if (keys.length === 0) { this.build(def); return; }
    // The script's own pictures come first, under the wipe's colour, and leave the graphics memory with the scene.
    this.cameras.main.setBackgroundColor(t.colors.bg);
    let open = true;
    this.events.once('shutdown', () => {
      open = false;
      // A CG's soft copy (StoryStage) goes with it.
      for (const key of keys) for (const k of [key, `${key}~soft`]) if (this.textures.exists(k)) this.textures.remove(k);
    });
    // Whatever the wait runs into, the story opens: with its pictures, or with what stands in for them.
    void this.loadPictures(keys, () => open)
      .catch((e: unknown) => console.warn('story: the wait for its pictures stopped:', e))
      .then(() => { if (open) this.build(def); });
  }

  /**
   * Reads `keys` from ctx.storyArt and makes them textures (ui/storyArtLoad.ts, spec
   * 2026-12-26-first-run §3.8): a first wait of config storyArtTimeoutMs, then, when some have not
   * come, storyArtRetryMs more in which what is still being read is waited for and what failed is
   * read once more (the address's ?artWait=<ms> replaces both waits). Meanwhile the screen is the
   * wipe's colour, says '그림 불러오는 중' once config storyArtMarkMs has passed, and tells the checks
   * `{ ready: false, loading: true, retry }`. Never rejects: a picture that fails or is late is
   * warned about, and the page shows what stands in for it. Nothing is loaded once `isOpen` says
   * the scene has been left, nor once the wait is over.
   */
  private async loadPictures(keys: readonly string[], isOpen: () => boolean): Promise<void> {
    const { storyArt, tuning } = getCtx(this), t = this.theme;
    const artWait = Number(params.get('artWait')) || 0;
    const warn = (...args: unknown[]): void => console.warn(...args);
    const revoke = (files: Record<string, string>): void => { for (const url of Object.values(files)) URL.revokeObjectURL(url); };
    const say = (): void => {
      publishState(this, 'story', { ready: false, loading: true, retry: this.artRetry });
      publishState(this, 'bounds', uiBounds(this));
    };
    // Not at once: a story whose pictures come quickly never flashes it.
    const mark = addText(this, t, 'body', '그림 불러오는 중', t.colors.textDim).setOrigin(0.5)
      .setPosition(SAFE.x + SAFE.w / 2, SAFE.y + SAFE.h / 2).setVisible(false);
    const later = this.time.delayedCall(tuning.storyArtMarkMs, () => { mark.setVisible(true); say(); });
    say();
    let waiting = true;
    const wanted = (): boolean => waiting && isOpen();
    try {
      await loadStoryArt({
        keys, clock: wallClock, warn,
        timeoutMs: artWait > 0 ? artWait : tuning.storyArtTimeoutMs,
        retryMs: artWait > 0 ? artWait : tuning.storyArtRetryMs,
        has: key => this.textures.exists(key),
        read: async some => {
          // The test seam for a slow device (src/env.d.ts); players have none.
          await window.__funchArtDelay?.(some);
          if (!wanted()) return {};
          const urls = await storyArt.read(some);
          if (wanted()) return urls;
          revoke(urls); // too late: the story has started without them, or was left
          return {};
        },
        load: async (files, waitMs) => {
          const loaded = await loadArt(this.load, files, waitMs, warn);
          // Loaded textures keep their own copy (revoking a bundled picture's address does nothing); one still loading needs its address.
          if (!loaded.timedOut) revoke(files);
          return loaded;
        },
        onRetry: () => { if (isOpen()) { this.artRetry = 1; say(); } },
        drop: url => URL.revokeObjectURL(url),
      });
    } finally {
      waiting = false;
      if (isOpen()) { later.remove(); mark.destroy(); }
    }
  }

  /** Builds the screen for `def`, its pictures being in, and opens the first page. */
  private build(def: SceneDef): void {
    const ctx = getCtx(this), t = this.theme;
    this.stage = new StoryStage(this, t, textureResolver(this.textures));
    // A tap anywhere on the stage counts as a tap on the window (below the window and controls).
    this.tapZone = this.add.zone(0, 0, 1, 1).setOrigin(0).setInteractive().setDepth(DEPTH.tap);
    this.tapZone.on('pointerdown', () => this.box.advance());
    const fit = (): void => { const v = viewArea(this); this.tapZone.setPosition(v.x, v.y).setSize(v.w, v.h); };
    fit();
    this.scale.on('resize', fit);
    this.events.once('shutdown', () => this.scale.off('resize', fit));

    this.sceneLabel = addText(this, t, 'labelSmall', '', t.colors.paper).setPosition(72, 42)
      .setShadow(2, 3, t.colors.ink).setDepth(DEPTH.box);
    // The scene's name, as the chapter list and the lobby give it (labels.ts sceneTitle, critique 47);
    // none for a scene with no name at all, whose id is no name to show.
    const heading = sceneTitle(ctx.pack, def.id);
    this.heading = heading === def.id ? '' : heading;
    fitText(this.sceneLabel, this.heading, { w: 560, h: 42 });
    // Where the page is, after the title (or in its place).
    const x = this.sceneLabel.x + (this.heading ? this.sceneLabel.displayWidth + t.space[5] : 0);
    this.placeLabel = addText(this, t, 'caption', '', t.colors.text).setOrigin(0, 0.5)
      .setPosition(x, this.sceneLabel.y + this.sceneLabel.displayHeight / 2).setShadow(1, 2, t.colors.ink, 4).setDepth(DEPTH.box);
    this.box = new DialogueBox(this, t, {
      tuning: ctx.tuning,
      titleOf: () => this.plateTitle(),
      onNext: () => this.next(),
      onBacklog: () => this.openBacklog(),
      onChoices: choices => this.showChoices(choices),
      confirmSkip: go => this.askSkip(go),
    }).setDepth(DEPTH.box);
    // The app went to the back: auto stops, so lines do not run on unread when the player comes back (critique 50).
    const away = (e: Event): void => {
      if ((e.type === 'pause' || document.visibilityState === 'hidden') && this.box.auto) { this.box.setAuto(false); this.publish(); }
    };
    document.addEventListener('visibilitychange', away);
    document.addEventListener('pause', away);
    this.events.once('shutdown', () => {
      document.removeEventListener('visibilitychange', away);
      document.removeEventListener('pause', away);
    });
    const m = slots(t).menu;
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, theme: t, onTap: () => this.openMenu(),
    }).setName('menu').setDepth(DEPTH.box);
    this.choiceLayer = this.add.container(0, 0).setDepth(DEPTH.choices);
    // The stage dims under the choices; the window (above it) keeps the question lit.
    this.choiceDim = this.add.graphics().setDepth(DEPTH.dim).setVisible(false);
    const dim = (): void => {
      const v = viewArea(this);
      this.choiceDim.clear().fillStyle(hexToInt(t.colors.bg), t.shape.scrimAlpha / 2).fillRect(v.x, v.y, v.w, v.h);
    };
    dim();
    this.scale.on('resize', dim);
    this.events.once('shutdown', () => this.scale.off('resize', dim));
    this.log = new Backlog(this, t).setDepth(DEPTH.backlog);
    // The skip question or the menu can still be up (opened as the backlog slid out): the window stays paused under it.
    this.log.onClose = () => { if (!this.skipAsk && !this.gameMenu) this.box.setPaused(false); this.publish(); };

    // The first page's stage is up under the wipe; its text starts once the screen is uncovered.
    this.stage.set(this.stageView(), false);
    this.box.setSheer(this.stage.view!.cg !== null, false);
    this.namePlace();
    wipeIn(this, t, () => {
      this.ready = true;
      // 빨리 보기: skip runs from the first page (it still stops at a choice and on the last page).
      if (this.fast) this.box.setSkip(true);
      this.showLine();
    });
    this.events.on('update', this.watch, this);
    this.events.once('shutdown', () => this.events.off('update', this.watch, this));
    this.publish();
  }

  // --- pages ---------------------------------------------------------------------------------

  /** Shows the cursor's line: stage first (changes only at a page turn), then the text. */
  private showLine(): void {
    const pack = getCtx(this).pack;
    this.clearChoices();
    this.held = null;
    this.raw = current(this.cur, pack);
    this.shown = personalizeLine(this.raw, this.names);
    this.stage.set(this.stageView(), !this.box.skip);
    this.box.setSheer(this.stage.view!.cg !== null, !this.box.skip);
    this.namePlace();
    // Read before show(): a choice page stops skip inside show(), and a page skip reached stays up.
    const skipping = this.box.skip;
    this.box.show(this.shown);
    // The page's cues; skip passes them by, and the music catches up once it ends (watch). Under an
    // overlay they wait for it to close (watch), so they are not spent where the page cannot be read.
    if (!skipping && this.box.paused) this.held = this.raw;
    else if (!skipping) this.cue(this.raw);
    // CG 감상: a new CG first, whole, with the window down (not while skipping).
    const cg = this.stage.view!.cg;
    if (cg !== null && cg !== this.lastCg && getCtx(this).tuning.cgView && !skipping) this.box.lower();
    this.lastCg = cg;
    // Skip never carries the player out of a scene: it stops on the last page.
    if (this.box.skip && atEnd(this.cur, pack)) this.box.setSkip(false);
    // Skip stopped on this page (a choice, or the last): its music now, as watch may never have
    // seen skip on (it can go on and stop within one frame); watch then asks for nothing new.
    if (skipping && !this.box.skip) this.syncMusic();
    this.publish();
  }

  /** Plays `line`'s sound and screen cues, and asks for the music now due. */
  private cue(line: ScriptLine): void {
    const ctx = getCtx(this), k = ctx.tuning, cam = this.cameras.main;
    for (const name of lineSfx(line)) ctx.sound.sfx(name);
    for (const fx of lineScreen(line)) {
      if (fx === 'shake' && k.storyShakeMs > 0 && k.storyShakeIntensity > 0) {
        cam.shake(k.storyShakeMs, k.storyShakeIntensity, true);
        this.effects.shake += 1;
      } else if (fx === 'flash' && k.storyFlashMs > 0) {
        // Phaser's forced restart starts from the strength it has now: a flash still fading would
        // leave this one, and every later one, that faint
        cam.flashEffect.alpha = 1;
        cam.flash(k.storyFlashMs, 255, 255, 255, true);
        this.effects.flash += 1;
      }
    }
    this.syncMusic();
  }

  /**
   * Asks for the music the lines read so far call for (core musicAt; none: the table's `story`), if
   * it is another; true when it was.
   */
  private syncMusic(): boolean {
    const name = musicAt(this.cur, getCtx(this).pack) ?? SOUND_TABLE.music.story;
    if (name === this.music) return false;
    this.music = name;
    this.musicAsks += 1;
    getCtx(this).sound.music(name);
    return true;
  }

  /**
   * The page's stage again for the settings now (공공장소 가리기 takes its CG away, or gives it back),
   * at once and with the window's veil to match. The CG it shows now counts as shown, so CG 감상 does
   * not lower the window for it on the next line; a window CG 감상 had lowered for the CG taken away
   * comes back up (the menu can open as a choice fades, and the next page's CG lowers it under it).
   */
  private restage(): void {
    if (!this.stage.view) return;
    this.stage.set(this.stageView(), false);
    if (this.box.lowered && this.stage.view.cg === null) this.box.setHidden(false);
    this.box.setSheer(this.stage.view.cg !== null, false);
    this.lastCg = this.stage.view.cg;
    this.namePlace();
    this.publish();
  }

  /** Says where the page is (the script's words), while another place stands in for its picture. */
  private namePlace(): void {
    this.placeLabel.setText(this.stage.standIn ? this.stage.view?.bg ?? '' : '');
  }

  /** The window asks for the next line (tap, auto or skip; never on a line with choices). */
  private next(): void {
    if (!this.ready || this.finished) return;
    const r = advance(this.cur, getCtx(this).pack);
    if (r === 'done') { this.finish(); return; }
    this.cur = r;
    this.showLine();
  }

  /**
   * The stage for the cursor: core stageAt() with names and the line's direction, the speaker lit
   * when he stands on stage. The script's own speaker label (before the names are filled in) is
   * mapped to a character id through castOf(), so a short md label (`태호`) lights the portrait
   * of that character, and a player named like a character on stage does not light him on the
   * protagonist's own lines. A story's CG whose picture is not installed is left out, so the page
   * keeps its place and people; in an adult scene its placeholder shows. Under 공공장소 가리기 (메뉴 ›
   * 설정, spec 2026-12-28-cg-viewing-design §4) no CG shows: the page's place stands in its stead.
   */
  private stageView(): StageView {
    const pack = getCtx(this).pack;
    const st = stageAt(this.cur, pack);
    const line = current(this.cur, pack);
    const who = line.speaker === undefined ? undefined : castOf(pack)[line.speaker];
    const cast = st.portraits.map(p => ({ char: p.char, name: characterName(pack, p.char), pose: p.pose ?? null, pos: p.pos }));
    const covered = getCtx(this).settings.cover === 'on';
    // A background may name an installed texture directly, even after name substitution.
    const bg = st.bg === null ? null : fillNames(st.bg, this.names);
    const cg = covered || (st.cg !== null && this.def.kind === 'story' && !this.textures.exists(st.cg)) ? null : st.cg;
    const onStage = who !== undefined && cast.some(p => p.char === who);
    return {
      // the bg/cg key is also the placeholder's caption, so it takes the player's name like the direction does
      bg: covered && bg?.startsWith('cg_') ? null : bg, cg: cg === null ? null : fillNames(cg, this.names),
      direction: line.direction === undefined ? null : fillNames(line.direction, this.names),
      portraits: cast.map(p => ({ ...p, lit: !onStage || p.char === who })),
    };
  }

  /** The name plate's title: the honorific when the protagonist speaks under his own name. */
  private plateTitle(): string | undefined {
    return this.raw?.speaker === PLAYER_SPEAKER && this.names.name.trim() !== '' ? this.names.title : undefined;
  }

  // --- choices -------------------------------------------------------------------------------

  /**
   * Deals the line's choices in; they take taps once skipGuard has passed. Their buttons sound no
   * tap of their own: choose() sounds the one it takes (a tap before the choices take taps, skipGuard after they start to fade in, or after a pick, is silent).
   */
  private showChoices(choices: readonly Choice[]): void {
    this.clearChoices();
    const t = this.theme, m = t.motion;
    this.choiceDim.setVisible(true).setAlpha(0);
    this.tweens.add({ targets: this.choiceDim, alpha: 1, duration: m.panelIn.ms, ease: m.panelIn.ease });
    this.choiceButtons = choices.map((c, i) => {
      const y = CHOICE.y + i * CHOICE.pitch;
      const b = new Button(this, CHOICE.x, y, {
        label: c.text, variant: 'secondary', width: CHOICE.w, height: CHOICE.h, align: 'left', theme: t, cue: null, onTap: () => this.choose(i),
      }).setName(`choice-${i}`);
      this.choiceLayer.add(b);
      b.setAlpha(0).setY(y + t.space[5]);
      this.tweens.add({ targets: b, alpha: 1, y, duration: m.cardDeal.ms, ease: m.cardDeal.ease, delay: i * m.stagger.ms });
      return b;
    });
    this.guard = this.time.delayedCall(m.skipGuard.ms, () => { this.choicesReady = true; this.publish(); });
    this.publish();
  }

  /** The player picks choice `i`: the tap sounds, it shows gold, the others fade, then the story goes to its goto. */
  private choose(i: number): void {
    if (!this.choicesReady || this.picking || this.finished) return;
    soundCue(this, 'ui.tap');
    this.picking = true;
    const out = this.theme.motion.panelOut;
    const picked = this.choiceButtons[i].setSelected(true);
    for (const b of this.choiceButtons) {
      if (b !== picked) this.tweens.add({ targets: b, alpha: 0, duration: out.ms, ease: out.ease });
    }
    this.tweens.add({ targets: this.choiceDim, alpha: 0, duration: out.ms, ease: out.ease, delay: out.ms });
    this.tweens.add({
      targets: picked, alpha: 0, duration: out.ms, ease: out.ease, delay: out.ms,
      onComplete: () => {
        const r = advance(this.cur, getCtx(this).pack, i);
        if (r === 'done') { this.finish(); return; }
        this.cur = r;
        this.showLine();
      },
    });
    this.publish();
  }

  private clearChoices(): void {
    this.guard?.remove();
    this.guard = null;
    for (const b of this.choiceButtons) { this.tweens.killTweensOf(b); b.destroy(); }
    this.choiceButtons = [];
    this.tweens.killTweensOf(this.choiceDim);
    this.choiceDim.setVisible(false);
    this.choicesReady = false;
    this.picking = false;
  }

  // --- menu ----------------------------------------------------------------------------------

  /**
   * The menu: settings (the window takes a new text speed at once), help, and 이야기 나가기 — back to
   * where the story came from with nothing recorded (a first play is not seen, and its `next` is not
   * followed). The window is paused while it is open. False when it does not open (the menu still
   * up or sliding out, the story ended or not yet uncovered): nothing happens, and the 메뉴 plate
   * sounds no tap.
   */
  private openMenu(): boolean {
    if (this.gameMenu || this.finished || !this.ready) return false;
    this.box.setPaused(true).setAuto(false).setSkip(false);
    this.gameMenu = new GameMenu(this, this.theme, {
      action: { label: '이야기 나가기', run: () => this.quit() },
      onSettings: () => { this.box.setTuning(getCtx(this).tuning); this.restage(); },
      onChange: () => this.publish(),
      // The backlog can be up (opened as the menu slid out): the window stays paused under it.
      onClose: () => { this.gameMenu = null; if (!this.finished && !this.skipAsk && !this.log.isOpen) this.box.setPaused(false); this.publish(); },
    });
    this.publish();
    return true;
  }

  /**
   * The window's 스킵 on a scene not seen yet (critique 43): asks once a play, the window paused under
   * the question; a seen scene, a stand-in (plays like a replay) or a play already asked skips at once.
   * False when it neither asks nor skips (DialogueBox confirmSkip: the control sounds no tap).
   */
  private askSkip(go: () => void): boolean {
    // Nothing to ask: skip goes on at once, as the control did before the question (also under the
    // menu or backlog on its way out, whose close unpauses the window as before).
    if (this.replay || this.skipAsked) { go(); return true; }
    // The question: not while the menu or the backlog is still up or on its way out (their close
    // would unpause the window under it), nor while the question itself is up or closing.
    if (this.finished || !this.ready || this.skipAsk || this.gameMenu || this.log.visible) return false;
    this.box.setPaused(true);
    this.skipAsk = new SkipAsk(this, this.theme, {
      onSkip: () => { this.skipAsked = true; go(); },
      onClose: () => {
        this.skipAsk = null;
        if (!this.finished && !this.gameMenu && !this.log.isOpen) this.box.setPaused(false);
        this.publish();
      },
      onChange: () => this.publish(),
    });
    this.publish();
    return true;
  }

  /** 이야기 나가기: leaves without recording anything. */
  private quit(): void {
    if (this.finished) return;
    this.finished = true;
    this.publish();
    this.goBack();
  }

  /**
   * Back to the screen the story came from: the party screen for a run's intro (keeping the way back
   * to the hub), the care room on its member, the hub on its event, the party screen as it was.
   */
  private goBack(): void {
    if (this.run !== undefined) wipeTo(this, this.theme, 'Party', { runId: this.run, ...carry(this.back) });
    else if (this.back) wipeTo(this, this.theme, 'Event', hubData(this.back));
    else wipeTo(this, this.theme, this.from, this.from === 'Care' ? { char: this.char } : this.from === 'Party' ? this.party : undefined);
  }

  // --- backlog and end -----------------------------------------------------------------------

  /**
   * The back button with no popup open (backRoute.ts): closes the backlog, else brings a hidden
   * window back; otherwise nothing (a story is left at its end or by the menu's 이야기 나가기).
   */
  onBack(): boolean {
    if (!this.ready) return true; // still waiting for its pictures: nothing is up yet
    if (this.log.isOpen) this.log.close();
    else if (this.box.hidden) {
      this.box.setHidden(false);
      this.publish();
    }
    return true;
  }

  /**
   * Opens the backlog with every line read so far, the window paused until it closes. False when
   * the story has ended or the backlog is up already (nothing happens; 로그 sounds no tap).
   */
  private openBacklog(): boolean {
    if (this.finished || this.log.isOpen) return false;
    this.box.setPaused(true);
    const read = backlog(this.cur, getCtx(this).pack, this.cur.history.length + 1);
    this.log.open(read.map(l => personalizeLine(l, this.names)));
    this.publish();
    return true;
  }

  /**
   * The scene has ended: progress takes it the first time (and is saved); a 결속 장면 whose play gave
   * something shows its reward panel first; then back we go, or on.
   */
  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.box.setAuto(false).setSkip(false);
    const ctx = getCtx(this);
    // 과열 진정 counts once the scene is seen to its end (expansion 작업 2), then the scene's own record.
    const calming = this.calm !== undefined && isOverheated(ctx.progress, this.calm, ctx.tuning);
    const calmed = calming ? calmOverheat(ctx.progress, this.calm!, ctx.tuning) : ctx.progress;
    // A first full view of a 결속 장면 (or an attack episode) releases his 히트 (finishStory); the
    // reward panel says so when it was above 0 and no calm already did.
    const who = this.replay ? null : releasedBy(this.def);
    const released = who !== null && fatigueOf(calmed, who) > 0;
    // …and the 히트 its onComplete.heat actually moves, read before finishStory applies it.
    const heat = this.replay ? [] : firstViewHeat(calmed, this.def, ctx.tuning);
    const next = this.replay ? calmed : finishStory(calmed, this.cur, this.def, ctx.tuning);
    if (next !== ctx.progress) void commitProgress(this, next);
    const reward = this.rewardOf(calming, released, heat);
    if (reward) this.reward = new BondRewardPanel(this, this.theme, reward, DEPTH.reward, () => { this.publish(); this.goOn(next); });
    this.publish();
    if (!reward) this.goOn(next);
  }

  /**
   * What the reward panel shows for the play that just ended (core/bondView.ts bondReward), or null:
   * `heat` is what its onComplete.heat changed (core/story.ts firstViewHeat), and the next goal is
   * read on the progress just committed (the context's).
   */
  private rewardOf(calming: boolean, released: boolean, heat: readonly HeatChange[]): BondReward | null {
    const ctx = getCtx(this), char = this.def.char;
    const goal = char === undefined ? null : nextBond(ctx.pack, ctx.progress, statsOf(ctx), char, ctx.clock.now());
    return bondReward(ctx.pack, this.def, { firstView: !this.replay, calm: calming ? ctx.tuning.overheatAffection : null, released, heat }, goal);
  }

  /** After the end (and its reward panel): into the run, on to the chained scene, or back. */
  private goOn(next: Progress): void {
    const ctx = getCtx(this);
    // A run's intro goes on into its run, and nowhere else.
    if (this.run !== undefined) { wipeTo(this, this.theme, 'Run', { runId: this.run, ...carry(this.back) }); return; }
    // A chained scene opens only when it may (story.ts chainTarget): playable (standIn.ts), its
    // conditions met by the progress this scene has just made, and an adult one not seen before.
    const chain = chainTarget(ctx.pack, next, this.def, this.replay);
    if (!chain) this.goBack();
    else if ('scene' in chain) wipeTo(this, this.theme, 'Story', { sceneId: chain.scene, from: this.from, char: this.char, party: this.party, ...carry(this.back) });
    // Into a run's party screen with the sortie draft (core sortieDraft), as the lobby's 출격 opens it:
    // read on the context's progress, the one just committed (withJoined put a new member on the roster there).
    // The run that goes out is its rematch once its quest is done (core/rematch.ts huntRunId), as from the lobby.
    else wipeTo(this, this.theme, 'Party', { runId: huntRunId(ctx.pack, ctx.progress, chain.run), draft: sortieDraft(ctx.progress, ctx.pack, ctx.tuning), ...carry(this.back) });
  }

  // --- checks --------------------------------------------------------------------------------

  /** Every frame: choices and the menu hide with the window; the state republishes when it changed. */
  private watch(): void {
    const skip = this.box.skip;
    // skip has ended (on the page it stopped on, already published): the music catches up
    if (this.skipWas && !skip && this.syncMusic()) this.publish();
    this.skipWas = skip;
    // the overlay over a page that came in under it has closed: its cues now (none if skip went on)
    if (this.held && !this.box.paused) {
      const line = this.held;
      this.held = null;
      if (!skip) { this.cue(line); this.publish(); }
    }
    const hidden = this.box.hidden;
    this.sceneLabel.setVisible(!hidden);
    this.placeLabel.setVisible(!hidden);
    if (this.choiceLayer.visible === hidden) this.choiceLayer.setVisible(!hidden);
    if (hidden && this.choiceDim.visible) this.choiceDim.setVisible(false);
    if (!hidden && !this.choiceDim.visible && this.choiceButtons.length > 0) this.choiceDim.setVisible(true);
    if (this.menu.visible === hidden) this.menu.setVisible(!hidden);
    const veil = this.box.veil, sh = this.theme.shape, settled = veil === sh.dialogueAlpha || veil === sh.cgVeilAlpha;
    if (this.signature() !== this.sig || this.stage.layerKey !== this.stageSig || (settled && veil !== this.veilSig)) this.publish();
  }

  /** What the checks watch, packed into one number so the per-frame comparison allocates nothing. */
  private signature(): number {
    const b = this.box;
    return (b.complete ? 1 : 0) | (b.waiting ? 2 : 0) | (b.auto ? 4 : 0) | (b.skip ? 8 : 0) | (b.hidden ? 16 : 0)
      | (b.paused ? 32 : 0) | (this.log.isOpen ? 64 : 0) | (this.choicesReady ? 128 : 0) | (this.ready ? 256 : 0)
      | (this.finished ? 512 : 0) | (this.log.visible ? 1024 : 0) | (this.log.lineCount > 0 ? 2048 : 0) | (this.cur.i << 12);
  }

  private publish(): void {
    this.sig = this.signature();
    this.stageSig = this.stage.layerKey;
    this.veilSig = this.box.veil;
    const b = this.box, st = b.status(), t = this.theme;
    const stage = this.stage.view;
    const rest = (i: number): Rect => ({ x: CHOICE.x, y: CHOICE.y + i * CHOICE.pitch, w: CHOICE.w, h: CHOICE.h });
    publishState(this, 'story', {
      ready: this.ready && !this.finished,
      loading: false,
      retry: this.artRetry,
      sceneId: this.def.id,
      heading: this.heading,
      kind: this.def.kind,
      standIn: this.def.standIn ?? null,
      calm: this.calm ?? null,
      fast: this.fast,
      from: this.from,
      run: this.run ?? null,
      replay: this.replay,
      line: this.cur.i,
      speaker: this.shown?.speaker ?? null,
      title: this.shown?.speaker ? this.plateTitle() ?? null : null,
      text: this.shown?.text ?? '',
      complete: st.complete, waitingChoice: st.waitingChoice, nextMark: st.nextMark,
      auto: st.auto, skip: st.skip, hidden: st.hidden, lowered: st.lowered, paused: st.paused,
      skipAsk: this.skipAsk ? this.skipAsk.view() : null,
      asksSkip: this.ready && !this.finished && !this.replay && !this.skipAsked && !st.skip && !st.waitingChoice && !this.gameMenu && !this.log.visible,
      choices: this.choiceButtons.length > 0 ? this.shown!.choice!.map((c, i) => ({ text: c.text, rect: rest(i) })) : null,
      choicesReady: this.choicesReady && !this.picking,
      backlog: { open: this.log.isOpen, visible: this.log.visible, lines: this.log.lineCount, close: this.log.closeBounds() },
      stage: {
        bg: stage?.bg ?? null, backdrop: this.stage.backdrop, cg: stage?.cg ?? null, direction: stage?.direction ?? null,
        portraits: (stage?.portraits ?? []).map(p => ({ char: p.char, pose: p.pose, pos: p.pos, lit: p.lit })),
        layers: this.stage.layerCounts,
        cgArea: this.stage.cgArea,
      },
      veil: st.veil,
      effects: { ...this.effects },
      music: this.music,
      musicAsks: this.musicAsks,
      type: { large: st.large, fontSize: st.fontSize, text: st.textRect, lines: st.lines },
      targets: {
        dialogue: slots(t).dialogue,
        log: b.controlBounds('log'), auto: b.controlBounds('auto'), skip: b.controlBounds('skip'), hide: b.controlBounds('hide'),
        menu: { rect: this.menu.bounds(), enabled: !this.menu.disabled },
      },
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
      reward: this.reward && !this.reward.finished ? this.reward.view() : null,
      done: this.finished,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
