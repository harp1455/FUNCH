import config from '../../data/config.json' with { type: 'json' };
import type { CareLead } from './careLead';
import type { SoundKnobs } from './sound';
import type { StatBlock } from './types';

/** Numeric/string knobs read from `data/config.json`. */
export type Tuning = {
  /** Chapter id a new game starts in. */
  startChapter: string;
  /** The scene a player who has not seen it is taken to from the title, before the lobby. */
  openingScene: string;
  /**
   * Who calls the player to the care room the first time, and when (config `careLead`, an object
   * of its own, not a {value,min,max,step} number; core/careLead.ts careLeadOn): shipped, 태호
   * once 「첫 과열」 (ch1_firstheat) has been seen.
   */
  careLead: CareLead;
  /** Extra damage multiplier on a crit: damage uses `1 + critMultiplier`. */
  critMultiplier: number;
  /** Fraction of taken damage reflected to the attacker. */
  reflectRatio: number;
  /** Battle is lost when the round counter would exceed this. */
  battleRoundLimit: number;
  /** Fraction of a run's exp reward granted on a lost run. */
  loseExpRatio: number;
  /** Maximum party/ally size. */
  partyMax: number;
  /**
   * The ultimate gauge (spec 2026-12-20-battle-ultimate §1): an ally's gauge is full at `ultMax`;
   * it gains `ultGainAct` when the ally acts (a skill, a guard included) and `ultGainHit` when it
   * takes damage (reflected damage too). With `ultAuto` (config 1) AUTO uses a full gauge's
   * ultimate first.
   */
  ultMax: number;
  ultGainAct: number;
  ultGainHit: number;
  ultAuto: boolean;
  /**
   * The team's 열기 (spec 2026-12-22-battle-break §1): its cap, what a battle starts with, and what
   * breaking an enemy gives. Basic attacks add to it, stronger skills spend it.
   */
  heatMax: number;
  heatStart: number;
  heatOnBreak: number;
  /** More damage on a weakness, and to a broken enemy (0.25 = +25%); both add up. */
  weakBonus: number;
  brokenBonus: number;
  /** 자세 an enemy gains each time it stands up again after a break. */
  breakToughen: number;
  /** 전원 협공: each ally's hit, times his attack. */
  rallyPower: number;
  /** Turns a broken enemy loses before it stands up again. */
  brokenTurns: number;
  /**
   * 막기 (§2): the big attack an enemy gathered for is met with a tap as its ring closes. A block
   * within blockGoodMs of the hit cuts its damage by blockGood; within blockPerfectMs by
   * blockPerfect, and it also takes blockBreaks 자세 from the attacker and gives blockHeat 열기.
   * blockWindupMs is how long the ring takes to close.
   */
  blockGood: number;
  blockPerfect: number;
  blockBreaks: number;
  blockHeat: number;
  blockGoodMs: number;
  blockPerfectMs: number;
  blockWindupMs: number;
  /**
   * The first 막기 practice (spec 2026-12-26-battle-teaching §3): the ring the 막기 guide opens closes
   * at blockPracticeSlow of its speed (its windows wider in time by as much), and a miss lets it
   * close blockPracticeRetries more times. guideToastMs: how long the note on AUTO's first use stays.
   */
  blockPracticeSlow: number;
  blockPracticeRetries: number;
  guideToastMs: number;
  /**
   * The lost result's streak help (spec 2026-12-26-battle-teaching §5, core/lossTip.ts lossHelp): once
   * the same hunt has been lost this many times in a row, the result offers an easier 막기 판정 (or
   * points to 편성·강화) before anything else.
   */
  lossHelpAt: number;
  /**
   * Levels (core/growth.ts): the first level-up takes levelExpBase 토벌 experience and each further
   * one levelExpStep more, up to levelMax. Each level adds levelGrowth of the base hp, atk and def,
   * and never less than levelGrowthMin of each (critique 44: 3% of a small stat rounds to nothing).
   */
  levelMax: number;
  levelExpBase: number;
  levelExpStep: number;
  levelGrowth: number;
  levelGrowthMin: number;
  /** Between a run's battles each member gets this share of max hp back; one who fell stands up with reviveRatio. */
  restRatio: number;
  reviveRatio: number;
  /** Times a run may deal its augment cards again. */
  augmentRerolls: number;
  /** How often each augment rarity is dealt, relative to the others. */
  rarityWeights: { common: number; rare: number; epic: number };
  /** An augment sharing a tag with one already held is dealt this many times as often (sets come together). */
  tagPull: number;
  /** 전원 협공 the 총공세 medal asks (core/grade.ts). */
  medalRallies: number;
  /** More currency per medal a won run earns (core/grade.ts). */
  medalBonus: number;
  /** Dialogue typewriter speed in characters (UTF-16 code units) per second. */
  textSpeed: number;
  /** Auto mode: base wait in ms after a line finishes, before the next line. */
  autoWaitBaseMs: number;
  /** Auto mode: extra wait in ms per character of the finished line. */
  autoWaitPerCharMs: number;
  /** Skip mode: ms each line stays on screen while fast-forwarding. */
  skipIntervalMs: number;
  /** CG 감상 under auto: ms the window stays lowered over a new CG before it comes back by itself. */
  cgViewMs: number;
  /** A script's `[화면: 흔들림]` (통합 할 일 13): how long in ms the story's screen shakes. */
  storyShakeMs: number;
  /**
   * How far it shakes, as a share of the screen (Phaser's camera shake intensity); 0 under 메뉴 ›
   * 화면 흔들림 끄기 (settings.ts applySettings), when the story does not shake.
   */
  storyShakeIntensity: number;
  /** A script's `[화면: 번쩍]`: how long in ms the story's white flash takes to fade. */
  storyFlashMs: number;
  /**
   * CG 감상 (메뉴 › 설정, settings.ts applySettings; spec 2026-12-28-cg-viewing-design §2): the story lowers
   * its window when a new CG comes in. Not from config: false until the settings turn it on.
   */
  cgView: boolean;
  /**
   * The dialogue window in its large type (메뉴 › 설정 대사 글자 크기 크게, settings.ts applySettings;
   * theme text dialogueLarge, the window lifted by theme sizes dialogueLargeLift). Not from config:
   * false until the settings turn it on.
   */
  largeDialogue: boolean;
  /** Danger buttons: how long in ms the press must be held to confirm (docs/ui/ui-direction.md §3.2). */
  dangerHoldMs: number;
  /** Boot: the longest wait in ms for the bundled fonts before drawing with the fallback stack. */
  fontLoadTimeoutMs: number;
  /**
   * Boot: the longest wait in ms for the bundled character art before the first screen. A picture
   * still loading then shows from the next screen it is drawn on; until then its placeholder shows.
   */
  artLoadTimeoutMs: number;
  /**
   * Frame pacing (src/platform/framePace.ts): on a screen faster than about 1.6 times this many
   * frames a second (120 Hz and up for 60), the game steps on every other refresh; 0 steps on every refresh.
   */
  frameCap: number;
  /**
   * Boot: whether the WebGL canvas uses MSAA (edge smoothing); config 1 = on. Off by default: on a
   * Galaxy S26+ (Exynos, Xclipse GPU) battles stuttered with it on. The diagnostics panel (five
   * taps on the title's VER) can turn it on for one phone.
   */
  msaa: boolean;
  /** Boot: the longest wait in ms for the installed content pack before booting with the base pack. */
  packLoadTimeoutMs: number;
  /**
   * While the game runs (src/core/updateWatch.ts): how often (ms) the distribution server is asked
   * for a newer content release, and the game-latest release for a newer APK; and the least time
   * (ms) since the last check before coming back to the game checks again at once.
   */
  contentCheckMs: number;
  appCheckMs: number;
  resumeCheckGapMs: number;
  /**
   * A story's own pictures (backgrounds and CGs, spec 2026-12-26-first-run §3.8): the first wait in
   * ms for them, the further wait while what failed is read once more, and how long the wait runs
   * before the screen says '그림 불러오는 중'. After both waits the story starts with placeholders
   * for what has not come.
   */
  storyArtTimeoutMs: number;
  storyArtRetryMs: number;
  storyArtMarkMs: number;
  /**
   * Content releases (spec 2026-12-26-first-run §3.5, §3.6): an update whose download is at least
   * `contentAskBytes` is offered with its size before it is fetched (a smaller one is fetched
   * quietly on the title or the lobby); on a first run the server's list is waited for at most
   * `contentFirstCheckMs`, and the first download fetches `contentParallel` files at a time.
   */
  contentAskBytes: number;
  contentFirstCheckMs: number;
  contentParallel: number;
  /** A release file bigger than this (bytes; config bigFileKb) is fetched alone, after the others (update.ts stageUpdate). */
  bigFileBytes: number;
  /** The sound's volumes, fades and limits (통합 할 일 13; core/sound.ts, platform/sound.ts). */
  sound: SoundKnobs;
  /**
   * Season events (core/events.ts): how often (ms) a screen that shows them (the event hub, the
   * lobby's banner) works out their phases again while it is open, so a season that opens or
   * closes meanwhile changes it in place.
   */
  eventRefreshMs: number;
  /** Season events: how long (ms) the toast a claimed reward shows stays before it goes (event hub). */
  eventToastMs: number;
  /**
   * The season events' clock (core/clock.ts, platform/serverClock.ts) is stored again only when
   * its offset from the device moved by clockSaveDriftMs (ms) or more, or the latest server time
   * it saw rose by clockSaveFloorMs (ms) or more (core/clock.ts clockWorthSaving).
   */
  clockSaveDriftMs: number;
  clockSaveFloorMs: number;
  /**
   * 히트 and 과열 (spec 2026-12-21-lobby-care-overheat §2; the gauge is Progress.fatigue, called 히트
   * on screen, not the battle's 열기): a character is overheated at `overheatAt` 히트 (also its cap).
   * A 점화자 who uses his power or gets hurt gets 히트: each battle adds `fatigueBattle` to every ally
   * who fought, `fatigueUlt` per ultimate it used and `fatigueKo` when it fell.
   */
  overheatAt: number;
  fatigueBattle: number;
  fatigueUlt: number;
  fatigueKo: number;
  /**
   * 히트 each augment of a run leaves on the companion whose body it changed (통합 할 일 12; spec
   * 2026-12-30-augment-body-design: 증폭 is using his power), added when the run is settled (core/run.ts
   * bodyHeat, finishRun). 0 turns it off.
   */
  augmentHeat: number;
  /**
   * The care room's state word: below this share of overheatAt (0..1) he reads 안정, from it
   * 달아오름 (and his bar turns warm), at overheatAt 과열. Display only.
   */
  heatWarm: number;
  /** 케어 기회: care actions a finished run that fought refills to, not a 소탕 (a new game starts with them). */
  careMax: number;
  /** Affection calming an overheated character (과열 진정) adds, with or without a scene. */
  overheatAffection: number;
  /**
   * Affection a won run adds to each of its party, fallen or not, but not a 소탕 (RunState.sweep;
   * core/sweep.ts) (통합 할 일 15; spec 2026-12-30-hunt-records-design §1: a hunt won under the
   * player's command brings them closer, less than a care talk). core/run.ts finishRun. Set it and
   * winAffectionMedals to 0 to turn it off.
   */
  winAffection: number;
  /** What winAffection becomes for a won run that earned every one of its medals (core/grade.ts medalsOf); none for a 소탕 either. */
  winAffectionMedals: number;
  /** Name entry: the longest player name, in UTF-16 code units (`string.length`). */
  playerNameMax: number;
  /**
   * Party screen: what one point of each stat adds to 전투력 (combat power, a display rating —
   * battles never read it). From config powerHp, powerAtk, powerDef, powerSpd, powerCrit, powerReflect.
   */
  powerWeights: StatBlock;
  /** Battle screen pacing and hit effects (docs/ui/ui-direction.md §3.8). */
  battle: BattleTuning;
};

/** The battle screen's pacing and hit-effect knobs, from config battle* and fx* (one entry each). */
export type BattleTuning = {
  /** The 2× speed: every battle effect's duration is divided by this (UI presses keep their pace). */
  fastScale: number;
  /** Pause in ms between one action's effects ending and the next actor moving. */
  turnGapMs: number;
  /** An ally HP bar turns `danger` below this fraction of max hp. */
  lowHpRatio: number;
  /**
   * The field's shake on a landed hit (the HUD stays still): duration in ms and amplitude in world
   * px, a crit's stronger pair, and how many half-swings it makes while it fades.
   */
  shakeMs: number;
  shakeCritMs: number;
  shakePx: number;
  shakeCritPx: number;
  shakeSwings: number;
  /** Number popups: how far (world px) a popup rises over motion popupRise, and its tilt in degrees. */
  popupRise: number;
  popupTiltDeg: number;
  /** Hit sparks: particles per hit, their lifespan in ms and launch speed in px/s. */
  particleCount: number;
  particleLifeMs: number;
  particleSpeed: number;
  /** How far (world px) an actor lunges toward its target (motion strike) and first pulls back (windUp). */
  lungePx: number;
  windUpPx: number;
  /** How far (world px) a hit target is pushed away from its attacker (knockback), and a fallen unit sinks (koSink). */
  knockbackPx: number;
  koSinkPx: number;
  /** The actor's "ready" pose before it acts (motion ready): its scale. */
  readyScale: number;
  /** A number popup's punch-in: the scale it lands from (damagePunch), and a crit's. */
  punchScale: number;
  punchCritScale: number;
  /**
   * Every screen's tween clock (set in src/main.ts): a frame longer than tweenMaxLagMs moves the
   * animations only tweenLagSkipMs (Phaser TweenManager.setLagSmooth), so a hitch slows a motion
   * for a frame instead of making it jump.
   */
  tweenMaxLagMs: number;
  tweenLagSkipMs: number;
  /** Turn-order strip: the scale a chip that newly leads the strip grows from (motion chipLead). */
  chipLeadScale: number;
  /**
   * The HUD's hit beat: a struck bar's ghost holds this long (ms) before it drains (motion
   * hpDrain), and its number counts to the new hp in at most hpCountSteps steps (motion hpCount).
   */
  hpGhostHoldMs: number;
  hpCountSteps: number;
  /** A struck ally's card flinches sideways this far (world px) in this many half-swings (motion flinch). */
  flinchPx: number;
  flinchSwings: number;
  /** The skill board's swap to the next ally: cells drop this far (px) going out (boardOut) and rise this far coming in (panelIn). */
  boardOutPx: number;
  boardInPx: number;
  /** While the player's turn waits, the usable skill cells pulse to this scale (motion turnPulse). */
  turnPulseScale: number;
  /** An intent badge grows in from this scale (badgeIn); a changed number punches from numberPunchScale (numberPunch). */
  badgeInScale: number;
  numberPunchScale: number;
  /**
   * Building a screen over the battle (the augment pick, while the 승리 band plays): at most this
   * long (ms, measured on the device) per frame, one step past it at most (battle feel findings P5).
   */
  buildBudgetMs: number;
  /**
   * The ultimate cut-in (spec 2026-12-20-battle-ultimate §2): the screen dims to `bg` at cutinDim
   * alpha while the band plays; the ultimate's hit shakes the field cutinShakePx for cutinShakeMs
   * and its numbers punch in from cutinPunchScale.
   */
  cutinShakeMs: number;
  cutinShakePx: number;
  cutinPunchScale: number;
  cutinDim: number;
  /** Ms between the numbers of a skill that strikes several times. */
  splitMs: number;
  /** The hold (ms) as an enemy breaks: longer than a hit's hitStop. */
  breakHoldMs: number;
  /** 전원 협공: how long its cut-in plays, and ms between the allies' hits after it. */
  rallyCutMs: number;
  rallyStepMs: number;
  /** A word over a unit (약점, 막기, …): how far (world px) it rises, and the scale a big one lands from. */
  wordRise: number;
  wordPunch: number;
  /** Embers drifting over a stage. */
  embers: number;
  /** A standing enemy breathes to this height (motion idleBreath). */
  breathScale: number;
  /** An enemy gathering strength swells to this scale. */
  gatherScale: number;
  /** 막기: the scale its ring closes from. */
  ringScale: number;
};

type Entry = { value: number };
type ConfigLike = {
  meta: { startChapter: string; openingScene?: string };
  /** The care lead as the config writes it (its conditions' kinds are plain text in JSON). */
  careLead?: { char: string; requires: readonly { kind: string }[] };
  critMultiplier?: Entry; reflectRatio?: Entry; battleRoundLimit?: Entry; loseExpRatio?: Entry; partyMax?: Entry;
  ultMax?: Entry; ultGainAct?: Entry; ultGainHit?: Entry; ultAuto?: Entry;
  heatMax?: Entry; heatStart?: Entry; heatOnBreak?: Entry; weakBonus?: Entry; brokenBonus?: Entry; breakToughen?: Entry; rallyPower?: Entry;
  brokenTurns?: Entry; blockGood?: Entry; blockPerfect?: Entry; blockBreaks?: Entry; blockHeat?: Entry;
  blockGoodMs?: Entry; blockPerfectMs?: Entry; blockWindupMs?: Entry; blockPracticeSlow?: Entry; blockPracticeRetries?: Entry; guideToastMs?: Entry; lossHelpAt?: Entry;
  levelMax?: Entry; levelExpBase?: Entry; levelExpStep?: Entry; levelGrowth?: Entry; levelGrowthMin?: Entry; restRatio?: Entry; reviveRatio?: Entry; augmentRerolls?: Entry; rarityCommon?: Entry; rarityRare?: Entry; rarityEpic?: Entry; tagPull?: Entry; medalRallies?: Entry; medalBonus?: Entry;
  textSpeed?: Entry; autoWaitBaseMs?: Entry; autoWaitPerCharMs?: Entry; skipIntervalMs?: Entry; cgViewMs?: Entry; storyShakeMs?: Entry; storyShakeIntensity?: Entry; storyFlashMs?: Entry;
  dangerHoldMs?: Entry; fontLoadTimeoutMs?: Entry; artLoadTimeoutMs?: Entry; frameCap?: Entry; msaa?: Entry; packLoadTimeoutMs?: Entry; contentCheckMs?: Entry; appCheckMs?: Entry; resumeCheckGapMs?: Entry; playerNameMax?: Entry;
  storyArtTimeoutMs?: Entry; storyArtRetryMs?: Entry; storyArtMarkMs?: Entry; contentAskBytes?: Entry; contentFirstCheckMs?: Entry; contentParallel?: Entry; bigFileKb?: Entry;
  volume?: Entry; volumeLow?: Entry; musicVolume?: Entry; sfxVolume?: Entry; musicFadeMs?: Entry; musicCacheMb?: Entry; sfxCacheMb?: Entry; sfxMaxKb?: Entry; sfxGapMs?: Entry; sfxVoices?: Entry; sfxCutMs?: Entry;
  eventRefreshMs?: Entry; eventToastMs?: Entry; clockSaveDriftMs?: Entry; clockSaveFloorMs?: Entry;
  overheatAt?: Entry; fatigueBattle?: Entry; fatigueUlt?: Entry; fatigueKo?: Entry; augmentHeat?: Entry; heatWarm?: Entry; careMax?: Entry; overheatAffection?: Entry; winAffection?: Entry; winAffectionMedals?: Entry;
  powerHp?: Entry; powerAtk?: Entry; powerDef?: Entry; powerSpd?: Entry; powerCrit?: Entry; powerReflect?: Entry;
  battleFastScale?: Entry; battleTurnGapMs?: Entry; battleLowHpRatio?: Entry; fxShakeMs?: Entry; fxShakeCritMs?: Entry;
  fxShakePx?: Entry; fxShakeCritPx?: Entry; fxShakeSwings?: Entry;
  fxPopupRise?: Entry; fxPopupTiltDeg?: Entry; fxParticleCount?: Entry; fxParticleLifeMs?: Entry; fxParticleSpeed?: Entry;
  fxLungePx?: Entry; fxChipLeadScale?: Entry; fxWindUpPx?: Entry; fxKnockbackPx?: Entry; fxKoSinkPx?: Entry;
  fxReadyScale?: Entry; fxPunchScale?: Entry; fxPunchCritScale?: Entry; fxTweenMaxLagMs?: Entry; fxHpGhostHoldMs?: Entry; fxHpCountSteps?: Entry; fxFlinchPx?: Entry; fxFlinchSwings?: Entry;
  fxBoardOutPx?: Entry; fxBoardInPx?: Entry; fxTurnPulseScale?: Entry; fxBadgeInScale?: Entry; fxNumberPunchScale?: Entry; fxTweenLagSkipMs?: Entry;
  fxBuildBudgetMs?: Entry; fxCutinShakeMs?: Entry; fxCutinShakePx?: Entry; fxCutinPunchScale?: Entry; fxCutinDim?: Entry;
  fxHitSplitMs?: Entry; fxBreakHoldMs?: Entry; fxRallyCutMs?: Entry; fxRallyStepMs?: Entry; fxWordRise?: Entry; fxWordPunch?: Entry; fxEmbers?: Entry; fxBreathScale?: Entry; fxGatherScale?: Entry; fxRingScale?: Entry;
};

/** Builds a `Tuning` from a config-shaped object (pure; omitted numeric entries fall back to the shipped config). */
export function tuningFrom(cfg: ConfigLike): Tuning {
  return {
    startChapter: cfg.meta.startChapter,
    openingScene: cfg.meta.openingScene ?? config.meta.openingScene,
    careLead: structuredClone(cfg.careLead ?? config.careLead) as CareLead,
    critMultiplier: (cfg.critMultiplier ?? config.critMultiplier).value,
    reflectRatio: (cfg.reflectRatio ?? config.reflectRatio).value,
    battleRoundLimit: (cfg.battleRoundLimit ?? config.battleRoundLimit).value,
    loseExpRatio: (cfg.loseExpRatio ?? config.loseExpRatio).value,
    partyMax: (cfg.partyMax ?? config.partyMax).value,
    ultMax: (cfg.ultMax ?? config.ultMax).value,
    ultGainAct: (cfg.ultGainAct ?? config.ultGainAct).value,
    ultGainHit: (cfg.ultGainHit ?? config.ultGainHit).value,
    ultAuto: (cfg.ultAuto ?? config.ultAuto).value === 1,
    heatMax: (cfg.heatMax ?? config.heatMax).value,
    heatStart: (cfg.heatStart ?? config.heatStart).value,
    heatOnBreak: (cfg.heatOnBreak ?? config.heatOnBreak).value,
    weakBonus: (cfg.weakBonus ?? config.weakBonus).value,
    brokenBonus: (cfg.brokenBonus ?? config.brokenBonus).value,
    breakToughen: (cfg.breakToughen ?? config.breakToughen).value,
    rallyPower: (cfg.rallyPower ?? config.rallyPower).value,
    brokenTurns: (cfg.brokenTurns ?? config.brokenTurns).value,
    blockGood: (cfg.blockGood ?? config.blockGood).value,
    blockPerfect: (cfg.blockPerfect ?? config.blockPerfect).value,
    blockBreaks: (cfg.blockBreaks ?? config.blockBreaks).value,
    blockHeat: (cfg.blockHeat ?? config.blockHeat).value,
    blockGoodMs: (cfg.blockGoodMs ?? config.blockGoodMs).value,
    blockPerfectMs: (cfg.blockPerfectMs ?? config.blockPerfectMs).value,
    blockWindupMs: (cfg.blockWindupMs ?? config.blockWindupMs).value,
    blockPracticeSlow: (cfg.blockPracticeSlow ?? config.blockPracticeSlow).value,
    blockPracticeRetries: (cfg.blockPracticeRetries ?? config.blockPracticeRetries).value,
    guideToastMs: (cfg.guideToastMs ?? config.guideToastMs).value,
    lossHelpAt: (cfg.lossHelpAt ?? config.lossHelpAt).value,
    levelMax: (cfg.levelMax ?? config.levelMax).value,
    levelExpBase: (cfg.levelExpBase ?? config.levelExpBase).value,
    levelExpStep: (cfg.levelExpStep ?? config.levelExpStep).value,
    levelGrowth: (cfg.levelGrowth ?? config.levelGrowth).value,
    levelGrowthMin: (cfg.levelGrowthMin ?? config.levelGrowthMin).value,
    restRatio: (cfg.restRatio ?? config.restRatio).value,
    reviveRatio: (cfg.reviveRatio ?? config.reviveRatio).value,
    augmentRerolls: (cfg.augmentRerolls ?? config.augmentRerolls).value,
    rarityWeights: {
      common: (cfg.rarityCommon ?? config.rarityCommon).value,
      rare: (cfg.rarityRare ?? config.rarityRare).value,
      epic: (cfg.rarityEpic ?? config.rarityEpic).value,
    },
    tagPull: (cfg.tagPull ?? config.tagPull).value,
    medalRallies: (cfg.medalRallies ?? config.medalRallies).value,
    medalBonus: (cfg.medalBonus ?? config.medalBonus).value,
    textSpeed: (cfg.textSpeed ?? config.textSpeed).value,
    autoWaitBaseMs: (cfg.autoWaitBaseMs ?? config.autoWaitBaseMs).value,
    autoWaitPerCharMs: (cfg.autoWaitPerCharMs ?? config.autoWaitPerCharMs).value,
    skipIntervalMs: (cfg.skipIntervalMs ?? config.skipIntervalMs).value,
    cgViewMs: (cfg.cgViewMs ?? config.cgViewMs).value,
    storyShakeMs: (cfg.storyShakeMs ?? config.storyShakeMs).value,
    storyShakeIntensity: (cfg.storyShakeIntensity ?? config.storyShakeIntensity).value,
    storyFlashMs: (cfg.storyFlashMs ?? config.storyFlashMs).value,
    cgView: false,
    largeDialogue: false,
    dangerHoldMs: (cfg.dangerHoldMs ?? config.dangerHoldMs).value,
    fontLoadTimeoutMs: (cfg.fontLoadTimeoutMs ?? config.fontLoadTimeoutMs).value,
    artLoadTimeoutMs: (cfg.artLoadTimeoutMs ?? config.artLoadTimeoutMs).value,
    frameCap: (cfg.frameCap ?? config.frameCap).value,
    msaa: (cfg.msaa ?? config.msaa).value === 1,
    packLoadTimeoutMs: (cfg.packLoadTimeoutMs ?? config.packLoadTimeoutMs).value,
    contentCheckMs: (cfg.contentCheckMs ?? config.contentCheckMs).value,
    appCheckMs: (cfg.appCheckMs ?? config.appCheckMs).value,
    resumeCheckGapMs: (cfg.resumeCheckGapMs ?? config.resumeCheckGapMs).value,
    storyArtTimeoutMs: (cfg.storyArtTimeoutMs ?? config.storyArtTimeoutMs).value,
    storyArtRetryMs: (cfg.storyArtRetryMs ?? config.storyArtRetryMs).value,
    storyArtMarkMs: (cfg.storyArtMarkMs ?? config.storyArtMarkMs).value,
    contentAskBytes: (cfg.contentAskBytes ?? config.contentAskBytes).value,
    contentFirstCheckMs: (cfg.contentFirstCheckMs ?? config.contentFirstCheckMs).value,
    contentParallel: (cfg.contentParallel ?? config.contentParallel).value,
    bigFileBytes: (cfg.bigFileKb ?? config.bigFileKb).value * 1024,
    sound: {
      volume: (cfg.volume ?? config.volume).value,
      volumeLow: (cfg.volumeLow ?? config.volumeLow).value,
      musicVolume: (cfg.musicVolume ?? config.musicVolume).value,
      sfxVolume: (cfg.sfxVolume ?? config.sfxVolume).value,
      musicFadeMs: (cfg.musicFadeMs ?? config.musicFadeMs).value,
      musicCacheMb: (cfg.musicCacheMb ?? config.musicCacheMb).value,
      sfxCacheMb: (cfg.sfxCacheMb ?? config.sfxCacheMb).value,
      sfxMaxKb: (cfg.sfxMaxKb ?? config.sfxMaxKb).value,
      sfxGapMs: (cfg.sfxGapMs ?? config.sfxGapMs).value,
      sfxVoices: (cfg.sfxVoices ?? config.sfxVoices).value,
      sfxCutMs: (cfg.sfxCutMs ?? config.sfxCutMs).value,
    },
    eventRefreshMs: (cfg.eventRefreshMs ?? config.eventRefreshMs).value,
    eventToastMs: (cfg.eventToastMs ?? config.eventToastMs).value,
    clockSaveDriftMs: (cfg.clockSaveDriftMs ?? config.clockSaveDriftMs).value,
    clockSaveFloorMs: (cfg.clockSaveFloorMs ?? config.clockSaveFloorMs).value,
    overheatAt: (cfg.overheatAt ?? config.overheatAt).value,
    fatigueBattle: (cfg.fatigueBattle ?? config.fatigueBattle).value,
    fatigueUlt: (cfg.fatigueUlt ?? config.fatigueUlt).value,
    fatigueKo: (cfg.fatigueKo ?? config.fatigueKo).value,
    augmentHeat: (cfg.augmentHeat ?? config.augmentHeat).value,
    heatWarm: (cfg.heatWarm ?? config.heatWarm).value,
    careMax: (cfg.careMax ?? config.careMax).value,
    overheatAffection: (cfg.overheatAffection ?? config.overheatAffection).value,
    winAffection: (cfg.winAffection ?? config.winAffection).value,
    winAffectionMedals: (cfg.winAffectionMedals ?? config.winAffectionMedals).value,
    playerNameMax: (cfg.playerNameMax ?? config.playerNameMax).value,
    powerWeights: {
      hp: (cfg.powerHp ?? config.powerHp).value,
      atk: (cfg.powerAtk ?? config.powerAtk).value,
      def: (cfg.powerDef ?? config.powerDef).value,
      spd: (cfg.powerSpd ?? config.powerSpd).value,
      crit: (cfg.powerCrit ?? config.powerCrit).value,
      reflect: (cfg.powerReflect ?? config.powerReflect).value,
    },
    battle: {
      fastScale: (cfg.battleFastScale ?? config.battleFastScale).value,
      turnGapMs: (cfg.battleTurnGapMs ?? config.battleTurnGapMs).value,
      lowHpRatio: (cfg.battleLowHpRatio ?? config.battleLowHpRatio).value,
      shakeMs: (cfg.fxShakeMs ?? config.fxShakeMs).value,
      shakeCritMs: (cfg.fxShakeCritMs ?? config.fxShakeCritMs).value,
      shakePx: (cfg.fxShakePx ?? config.fxShakePx).value,
      shakeCritPx: (cfg.fxShakeCritPx ?? config.fxShakeCritPx).value,
      shakeSwings: (cfg.fxShakeSwings ?? config.fxShakeSwings).value,
      popupRise: (cfg.fxPopupRise ?? config.fxPopupRise).value,
      popupTiltDeg: (cfg.fxPopupTiltDeg ?? config.fxPopupTiltDeg).value,
      particleCount: (cfg.fxParticleCount ?? config.fxParticleCount).value,
      particleLifeMs: (cfg.fxParticleLifeMs ?? config.fxParticleLifeMs).value,
      particleSpeed: (cfg.fxParticleSpeed ?? config.fxParticleSpeed).value,
      lungePx: (cfg.fxLungePx ?? config.fxLungePx).value,
      chipLeadScale: (cfg.fxChipLeadScale ?? config.fxChipLeadScale).value,
      windUpPx: (cfg.fxWindUpPx ?? config.fxWindUpPx).value,
      knockbackPx: (cfg.fxKnockbackPx ?? config.fxKnockbackPx).value,
      koSinkPx: (cfg.fxKoSinkPx ?? config.fxKoSinkPx).value,
      readyScale: (cfg.fxReadyScale ?? config.fxReadyScale).value,
      punchScale: (cfg.fxPunchScale ?? config.fxPunchScale).value,
      punchCritScale: (cfg.fxPunchCritScale ?? config.fxPunchCritScale).value,
      tweenMaxLagMs: (cfg.fxTweenMaxLagMs ?? config.fxTweenMaxLagMs).value,
      tweenLagSkipMs: (cfg.fxTweenLagSkipMs ?? config.fxTweenLagSkipMs).value,
      hpGhostHoldMs: (cfg.fxHpGhostHoldMs ?? config.fxHpGhostHoldMs).value,
      hpCountSteps: (cfg.fxHpCountSteps ?? config.fxHpCountSteps).value,
      flinchPx: (cfg.fxFlinchPx ?? config.fxFlinchPx).value,
      flinchSwings: (cfg.fxFlinchSwings ?? config.fxFlinchSwings).value,
      boardOutPx: (cfg.fxBoardOutPx ?? config.fxBoardOutPx).value,
      boardInPx: (cfg.fxBoardInPx ?? config.fxBoardInPx).value,
      turnPulseScale: (cfg.fxTurnPulseScale ?? config.fxTurnPulseScale).value,
      badgeInScale: (cfg.fxBadgeInScale ?? config.fxBadgeInScale).value,
      numberPunchScale: (cfg.fxNumberPunchScale ?? config.fxNumberPunchScale).value,
      buildBudgetMs: (cfg.fxBuildBudgetMs ?? config.fxBuildBudgetMs).value,
      cutinShakeMs: (cfg.fxCutinShakeMs ?? config.fxCutinShakeMs).value,
      cutinShakePx: (cfg.fxCutinShakePx ?? config.fxCutinShakePx).value,
      cutinPunchScale: (cfg.fxCutinPunchScale ?? config.fxCutinPunchScale).value,
      cutinDim: (cfg.fxCutinDim ?? config.fxCutinDim).value,
      splitMs: (cfg.fxHitSplitMs ?? config.fxHitSplitMs).value,
      breakHoldMs: (cfg.fxBreakHoldMs ?? config.fxBreakHoldMs).value,
      rallyCutMs: (cfg.fxRallyCutMs ?? config.fxRallyCutMs).value,
      rallyStepMs: (cfg.fxRallyStepMs ?? config.fxRallyStepMs).value,
      wordRise: (cfg.fxWordRise ?? config.fxWordRise).value,
      wordPunch: (cfg.fxWordPunch ?? config.fxWordPunch).value,
      embers: (cfg.fxEmbers ?? config.fxEmbers).value,
      breathScale: (cfg.fxBreathScale ?? config.fxBreathScale).value,
      gatherScale: (cfg.fxGatherScale ?? config.fxGatherScale).value,
      ringScale: (cfg.fxRingScale ?? config.fxRingScale).value,
    },
  };
}

/** Tuning built from the shipped `data/config.json`. */
export const defaultTuning: Tuning = tuningFrom(config);
