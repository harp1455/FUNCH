// Result — 결과 (docs/ui/ui-direction.md §3.10; spec 2026-12-22-battle-break §5, §7, §9), in the place
// the hunt was in. Eye path: the banner → the reward board top to bottom → what was learned → the
// unlock card (largest, last) → 로비로.
//   settle    on arrival the finished run is settled once by core finishRun — a won run pays the
//             run's exp to every member, its currency (more with medals), affection to every member
//             (config winAffection, more with every medal), and records its quest (completesQuest)
//             and its hunt's clear, best rounds and medals (core/records.ts); a lost run (a lost battle or 토벌 포기) pays floor(exp × loseExpRatio)
//             only, a run given up before its first battle nothing ("전투 전 포기 · 보상 없음" on the
//             board) — and the new progress is committed (saved) at once; the run in progress is
//             cleared, so nothing is paid twice. What it paid is read off the two progresses.
//   banner    "토벌 완료" (ember slash) or "토벌 실패" (blood slash); "소탕 완료" for a 소탕.
//   sweep     a 소탕 (통합 할 일 15의 2; spec 2026-12-30-sweep-design; RunState.sweep, core/sweep.ts) is
//             settled as a won run that paid no affection and refilled no 케어 기회: no MVP slab (the
//             party's first member stands in the middle), its medals lit as the hunt's record holds
//             them but with no currency and no NEW, no tally; the secondary is 다시 소탕 (another sweep
//             at once, runSession.ts beginSweep) while the record still holds every medal.
//   body      right of the banner (통합 할 일 12; spec 2026-12-30-augment-body-design §1): "이번 토벌에서
//             강태호가 얻은 몸" and the pictures of the augments that changed his body (core run.ts
//             bodyOwner), in the order taken, at most three ("+n" after them for more). Not for a run
//             with no augment or no such companion, nor one given up before its first battle. The
//             히트 they left (config augmentHeat each) is in his row's "히트 n (+m)".
//   party     the members side by side in leaning panels, the one who dealt the most damage in the
//             middle, larger, under an MVP slab with his damage; the others a shade darker.
//   medals    under the party, the run's three medals (core/grade.ts), a star each (ui/marks.ts
//             drawStar: the star is the medals' mark alone): lit with the currency each added, or
//             unlit with what it asks; a NEW tag on its top edge for one this hunt never earned before.
//   board     on its head right, a won run's record: "클리어 3회 · 최고 9라운드", or gold "최고 기록 · 8라운드"
//             when the run took the best below an earlier one (통합 할 일 15).
//             ① a row per member: face, level (→ the new one), the exp bar filling, "+60 EXP", the
//             히트 the run left on him ("히트 64 (+36)", blood "과열" once it reached overheatAt; spec
//             2026-12-21-lobby-care-overheat §2), "호감도 +1" left of it on a won run, and what the
//             new level taught him; LearnCall then
//             says so across the screen for the first of them, ② what the battles counted up (with
//             room for it), ③ currency, ④ 다음 결속 (won runs, 통합 할 일 5): the member whose next
//             결속 장면 the run took furthest (core/bondChange.ts bondRise; not one the unlock card
//             names): its title, a bar filling from where he was to where he is, "조건 n/m" and his
//             first unmet condition; dropped like the tally when the rows leave no room, ⑤ the unlock
//             card when the rewards just unlocked a scene (NEW, "새 결속 장면이 열렸어요" and the title,
//             "외 n개" for more) with 지금 보기, which plays the first of them; no unlock step for a lost run.
//   loss      (spec 2026-12-26-battle-teaching §5) a lost run's board, after 재화: ⑥ 진 까닭 when a
//             battle was lost (or given up on the pause panel) — the cause's name and the tip for it
//             (core/lossTip.ts lossTip; the run session's `loss` says why and whether AUTO was on, it
//             is not saved), ⑦ the streak help once the hunt has been lost tuning.lossHelpAt times in
//             a row (core lossHelp on progress.ts lostInRow): "같은 토벌에서 n번 연달아 졌다", what it
//             would change, and 넉넉하게로 바꾸기 / 자동으로 바꾸기, which stores 막기 판정 as the menu
//             and the pause panel do (commitSettings) and then reads 넉넉하게로 바꿨다, off; with
//             막기 판정 자동 already it points to 편성·강화 instead. Both heights are in the board's
//             fixed sum; on a board too crowded for the tip's lines (exp rows under EXP_ROWS.floor:
//             five members, the help and the overheat note) 진 까닭 keeps its head line alone.
//             편성·강화 (Secondary, left of the secondary) opens the party screen for this run on
//             every lost run that fought a battle, lit when the help points to it; not when the
//             secondary is 편성으로 already. A run given up before its first battle shows none of these.
//   event     토벌 뒤 이벤트 (통합 할 일 8; spec 2026-12-26-hunt-episodes-fixed-sortie §4): when the
//             run's own `next` story is not offered, a won run, or a lost one that fought a battle,
//             asks core/episodes.ts huntEpisode on the new progress for one 이벤트 장면 (a story event
//             first, else a place or attack one; after a loss an attack one only). With one, the
//             primary is 이벤트 보기 and plays it (Story, back to the lobby or the event hub at its
//             end; seen, it is never offered again, 회상 replays it). Its title rides on the button
//             after the label when it fits there (Button subFits), else on a line just over the
//             button row, its kind of event dim before it, cut with "…"; the board then stands that
//             band higher. The unlock card's 지금 보기 hides, as it does for 이야기 계속.
//   buttons   다시 토벌 (Secondary: the same run again with its 고정 출격 members and the saved party;
//             its rematch once its quest is done, core/rematch.ts huntRunId, as the lobby sends it)
//             and 로비로 (Primary). While a 고정 출격 member of that run (core party.ts fixedMembers) is
//             overheated the run cannot start (core care.ts hotFixed), so the secondary is 케어로 on
//             him, and the note at the board's foot says he must calm down first.
//             When nobody can go (the run has no 고정 출격 member, and every one in the saved party
//             is overheated) the secondary is 편성으로 (the party screen for this run) while another
//             member can, else 케어로 (the care room); while a fresh 고정 출격 member still goes,
//             다시 토벌 stays. A note at the board's foot names who the overheat keeps out (review G-05).
//             Either 케어로 opens the care room alone: it has no way back to the event hub.
//             A hunt started from the event hub (its run session's `back`, eventRoute.ts) has
//             이벤트로 instead of 로비로, and 다시 토벌 / 편성으로 and a story or event it leads on to keep that way back.
//             A season hunt whose events are all past their open days (core/events.ts seasonShut, at
//             ctx.clock.now()) cannot be started again: 다시 토벌 stays off with a note saying so.
//   rhythm    bannerSlash → exp rows (stagger + countUp) → LearnCall → medals and currency countUp →
//             다음 결속 (panelIn, its bar countUp) → 진 까닭 and the help (panelIn) → unlock card
//             rewardReveal → the buttons wake. A tap after skipGuard jumps to the end of the part
//             playing.
//   sound     (통합 할 일 13 PR 3; spec 2026-12-30-sound-design "### PR 3", rule 12) the screen prepares
//             the result effects on entry (cueNames(['result'])). result.win (a won run, a 소탕 too)
//             or result.lose (a lost run, a forfeit) when the banner's step starts; result.levelup
//             from an exp row's count frames, the first time that member's level passes the one he
//             came with (resultSound.ts levelUpLatch: once a row, however many levels); result.medal
//             when a lit medal's step starts (unlit plates are silent); result.unlock when the unlock
//             card's step starts. Each hangs on a tween's onStart or onUpdate, which a skip (endPart:
//             stop, then the finals) never runs, so a skip sounds nothing that had not sounded.
// Opened with no finished run (a dev address) it goes to the lobby.
import * as Phaser from 'phaser';
import { bondRise, type BondRise } from '../core/bondChange';
import { fatigueOf, heatLevel, hotFixed, isOverheated, sortieParty, type HeatLevel } from '../core/care';
import { EPISODE_TYPE_NAMES, episodeOpen, huntEpisode } from '../core/episodes';
import { seasonShut } from '../core/events';
import { galleryVisible } from '../core/eventViews';
import { galleryEntries, newlyUnlocked } from '../core/gallery';
import type { RunTally, Medal } from '../core/grade';
import { medalsOf } from '../core/grade';
import { canSweep } from '../core/sweep';
import { levelView, newlyLearned, type LearnView } from '../core/growth';
import { josa } from '../core/format';
import { characterName, runTitle, sceneTitle } from '../core/labels';
import { LOSS_CAUSE_NAMES, lossHelp, lossTip, type LossHelp } from '../core/lossTip';
import { fixedMembers } from '../core/party';
import { huntRunId } from '../core/rematch';
import { lostInRow, type Progress } from '../core/progress';
import { huntRecord, recordText } from '../core/records';
import { bodyHeat, bodyOwner, finishRun } from '../core/run';
import { cueNames } from '../core/sound';
import { playable } from '../core/standIn';
import { effectiveStats } from '../core/stats';
import type { EpisodeType } from '../core/types';
import { faceArt, portraitKey, textureResolver } from '../ui/art';
import { BAKE, portraitTexture } from '../ui/bake';
import { augmentPicture, rarityColor } from './augmentLook';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, slots, type Rect } from '../ui/layout';
import { HEAT_TONE, addNewTag, drawBar, drawStar } from '../ui/marks';
import { Panel } from '../ui/Panel';
import { HAIRLINE, insetPolygon, slantOffset, tagPoints, type Pt } from '../ui/shapes';
import { addEmbers, addVeiledStage } from '../ui/stage';
import { soundCue } from '../ui/soundCue';
import { addText, fitText, formatNumber, textMetrics } from '../ui/text';
import type { TextStyleToken, Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, commitSettings, getCtx, type GameCtx } from './ctx';
import { levelUpLatch } from './resultSound';
import { screenMusic } from './screenMusic';
import { publishState } from './hookState';
import { callLearned } from './LearnCall';
import { carry, hubData, type EventReturn } from './eventRoute';
import { beginSweep, getRun, setRun, type RunLoss } from './runSession';
import { uiBounds } from './uiBounds';

// §3.10 layout (world px).
const BANNER = { x: 72, y: 60, h: 120 } as const;
const SLASH = { x: 72, y: 184, w: 560, h: 8 } as const;
/** The party's leaning panels stand on y + h; the others are this share of the MVP's height. */
const ART = { x: 72, y: 232, w: 1000, h: 648, mvpBase: 406, sideBase: 240, gap: 14 } as const;
const SIDE_SCALE = 0.8;
/** The multiply tint on the members beside the MVP, so the MVP reads first. */
const SIDE_TINT = 0xa8a8a8;
const MEDALS = { x: 72, y: 920, w: 312, h: 104, gap: 16 } as const;
/**
 * 「이번 토벌에서 ○○가 얻은 몸」: a plate right of the banner ending at the party art's right edge,
 * clear of the run's title under the slash: its head line's middle, then a row of augment pictures
 * (16:9 with the rarity's edge), at most `max`.
 */
const BODY = { right: ART.x + ART.w, y: 28, w: 512, h: 130, pad: 20, headY: 24, tileY: 46, tile: { w: 120, h: 68, gap: 10, edge: 2 }, max: 3 } as const;
/** The board stands on `bottom` and grows up to `y` with what is on it: head, exp rows, tally, coin, 다음 결속 or 진 까닭 and the help, unlock card, note. */
const BOARD = { x: 1128, y: 104, w: 720, bottom: 904, head: 68, foot: 24, gap: 16 } as const;
/**
 * An exp row's height: as tall as the board allows, at most `max`; under `min` the tally makes way.
 * Under `floor` a row's 히트 line would run into the next row's EXP number (makeExpRow: the lines
 * sit 0.3 and 0.27 of the row from its middle), so a lost run's 진 까닭 then keeps only its head line.
 */
const EXP_ROWS = { min: 92, max: 160, floor: 78 } as const;
/** What the battles counted up, when the rows leave the room. */
const TALLY_H = 96;
const COIN_H = 76;
const UNLOCK_H = 112;
/** The unlock card's 지금 보기 (secondary), on the card's right end: its width and its inset from the card's edge. */
const UNLOCK_PLAY = { w: 220, inset: 12 } as const;
/** The 다음 결속 block (won runs): its height, the middles of its head line and its condition line, the bar's top and height. */
const BOND = { h: 92, headY: 16, barY: 38, barH: 8, lineY: 72 } as const;
/** The 진 까닭 block (lost runs): the middle of its head line, the top of its tip lines (body text, a line box each), its height with the head line alone. */
const TIP = { headY: 14, linesY: 32, headOnly: 28 } as const;
/** The streak help (lost runs): its height (its button's), the middles of its two lines, its button's width. */
const HELP = { h: 88, lineY: 24, hintY: 62, buttonW: 280 } as const;
/** The overheat note's line at the board's foot. */
const HOT_NOTE_H = 36;
/**
 * The event's line over the button row (토벌 뒤 이벤트, when its title does not fit the primary):
 * the band the board stands higher to make room for it, the line in the middle of what is left
 * between the board and the buttons (72 px over the primary, its one line clear of both). At most
 * 40, so the most crowded board still keeps exp rows of EXP_ROWS.floor: a lost run that fought,
 * five members, 재화, 진 까닭's head line, the streak help and the overheat note (276 px) leave
 * floor((BOARD.bottom - 40 - BOARD.y - BOARD.head - BOARD.foot - 276) / 5) = 78.
 */
const EPISODE_NOTE = { h: 40 } as const;
const NEW_TAG = { w: 88, h: 34 } as const;
/** A medal plate's NEW tag (first earned on its hunt): its left inset; it stands across the plate's top edge. */
const MEDAL_NEW = { x: 16 } as const;
/** How many learned things LearnCall says across the screen; the rows name them all. */
const CALLS = 2;
/** How dark the place behind the screen is. */
const VEIL = 0.46;

/** What the run paid, read off the progress before and after. */
type Rewards = {
  won: boolean; runId: string; exp: Record<string, number>; currency: number; unlocked: { id: string; title: string }[]; party: string[]; mvp: string;
  /**
   * Per member: the 히트 the run added, where it stands now, whether he is overheated, and his 히트
   * level (core/care.ts heatLevel), which colours the row as the lobby and care room colour his bar.
   */
  fatigue: Record<string, { gain: number; now: number; hot: boolean; level: HeatLevel }>;
  /** The run's `next` story scene when the run was won and that scene is unseen: the CTA plays it. */
  story: string | null;
  /**
   * 토벌 뒤 이벤트: the 이벤트 장면 the CTA plays (core huntEpisode) when there is no `story`, the run
   * was won or lost after fighting a battle, and one is open; its title and kind of event. Else null.
   */
  episode: { id: string; title: string; type: EpisodeType } | null;
  /** True for a run given up before its first battle: it paid nothing (core finishRun). */
  forfeit: boolean;
  /** True for a 소탕 (RunState.sweep): won without its battles (see the file comment). */
  sweep: boolean;
  /**
   * 통합 할 일 12: the companion whose body the run's augments changed (core bodyOwner), the augments
   * in the order taken and the 히트 they left him (core bodyHeat, before the overheat cap), and the
   * 히트 the run's battles left him (RunState.fatigue; shown summed in his 히트 row); null with no
   * augment or no such companion, and for a forfeit.
   */
  body: { char: string; augments: string[]; heat: number; battles: number } | null;
  /** Each member's exp before the run, and what the new exp taught him. */
  expBefore: Record<string, number>;
  learned: Record<string, LearnView[]>;
  medals: Medal[];
  /** The ids of the medals the run earned that its hunt's record did not have before (each gets a NEW tag). */
  medalsNew: string[];
  /**
   * A won run's line on the board's head (core/records.ts): its hunt's wins and best rounds, or,
   * when the run took the best below an earlier one, that ("최고 기록 · n라운드", gold); else null.
   */
  record: { text: string; best: boolean } | null;
  /** The affection the run added to each member (a won run's tuning.winAffection, core finishRun; 0 for a lost run or a 소탕). */
  affection: Record<string, number>;
  /** The currency one medal added. */
  medalPay: number;
  tally: RunTally | null;
  dealt: Record<string, number>;
  /** Where the secondary button goes, its label, and the note on who the overheat keeps out. */
  retry: RetryWay;
  /** The event hub the run was started from (the primary goes back there), else null for the lobby. */
  back: EventReturn | null;
  /** Won runs: the member the run took furthest toward his next 결속 장면 (bondRise), else null. */
  bond: BondRise | null;
  /** A run lost in a battle (or given up on its pause panel): why, whether AUTO was on, and the tip's lines; else null. */
  tip: (RunLoss & { lines: string[] }) | null;
  /** A lost run that fought a battle, once its hunt was lost lossHelpAt times in a row: the help it offers (lossHelp); else null. */
  help: LossHelp | null;
  /** Whether 편성·강화 is offered: a lost run that fought a battle, unless the secondary is 편성으로 already. */
  offerParty: boolean;
};

/** The 다음 결속 block: its container, and `show(r)` draws its bar at ratio r. */
type BondBlock = { box: Phaser.GameObjects.Container; show: (ratio: number) => void; from: number; to: number };

/**
 * A member's exp row: its parts fade in together, and `show(n)` draws it with n of the exp gone in;
 * `levelUp(n)` is true once, the first time n takes him past his level (resultSound.ts levelUpLatch).
 */
type ExpRow = { row: Phaser.GameObjects.Container; value: number; show: (gained: number) => void; levelUp: (gained: number) => boolean };

/**
 * The secondary button: the same run again; 케어로 on an overheated 고정 출격 member (`char`), who
 * keeps the run from starting; or (nobody can go) the party screen or the care room. `to` null keeps it off.
 */
type RetryWay = { to: 'Run' | 'Party' | 'Care' | null; label: string; note: string | null; char: string | null; sweep?: true };

/** The height of one line of text style `token` (its line box: size x lineHeight, ui/text.ts textMetrics). */
const lineBox = (t: Theme, token: TextStyleToken): number => textMetrics(t.text[token]).fontSize;

/** True when run `runId` is a season hunt that no open event leads to at ctx.clock.now() (core/events.ts seasonShut). */
const huntShut = (ctx: GameCtx, runId: string): boolean => seasonShut(ctx.pack, ctx.clock.now()).runs.has(runId);

/** 다시 토벌 for a season hunt whose events have all closed: off, and the note says why. */
const SHUT_RETRY: RetryWay = { to: null, label: '다시 토벌', note: '이벤트 기간이 끝나 다시 토벌할 수 없어요', char: null };
/** The same after a 소탕: 다시 소탕, off. */
const SHUT_SWEEP_RETRY: RetryWay = { to: null, label: '다시 소탕', note: '이벤트 기간이 끝나 다시 소탕할 수 없어요', char: null, sweep: true };

/** The banner's words: 소탕 완료 for a sweep, else 토벌 완료 or 토벌 실패. */
const resultTitle = (r: Pick<Rewards, 'won' | 'sweep'>): string => (r.sweep ? '소탕 완료' : r.won ? '토벌 완료' : '토벌 실패');

/** The result screen. */
export class ResultScene extends Phaser.Scene {
  private theme!: Theme;
  private rewards!: Rewards;
  /** Each member's picture in the party art (null: the placeholder bust). */
  private partyArt: Record<string, string | null> = {};
  private ready = false;
  private leaving = false;
  private revealed = false;
  private startedAt = 0;
  private cta!: Button;
  private retry!: Button;
  /** The unlock card's 지금 보기, when there is a card. */
  private unlockPlay: Button | null = null;
  /** The 다음 결속 block's member and scene when the board has room for it, else null. */
  private bondShown: BondRise | null = null;
  /** How many of the tip's lines the 진 까닭 block shows (0: its head line alone, on a crowded board). */
  private tipShown = 0;
  /** 편성·강화 on a lost run (Rewards.offerParty), else null. */
  private partyBtn: Button | null = null;
  /** The event's line over the button row as shown (its kind and title, the title maybe cut), when the title does not fit the primary; else null. */
  private episodeNote: string | null = null;
  /** The streak help's 막기 판정 button, when the help offers one; and whether it has been pressed. */
  private helpBtn: Button | null = null;
  private helpDone = false;
  /**
   * Each reveal step's end state, applied by a skip, and the reveal's own tweens; and the counter
   * tween that ends the part playing. It runs on the tweens' clock, not the scene's: the scene clock
   * runs ahead of the lag-smoothed tweens on slow frames (config fxTweenMaxLagMs, main.ts), and a
   * timer on it would end a part before its last steps started, dropping their sounds.
   */
  private finals: (() => void)[] = [];
  private revealTweens: Phaser.Tweens.Tween[] = [];
  private wakeTimer: Phaser.Tweens.Tween | null = null;
  /** What follows the part of the reveal playing now, and whether LearnCall is up (it takes the taps then). */
  private after: (() => void) | null = null;
  private calling = false;

  constructor() { super('Result'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    screenMusic(this, 'result');
    this.ready = false;
    this.leaving = false;
    this.revealed = false;
    this.finals = [];
    this.revealTweens = [];
    this.wakeTimer = null;
    this.after = null;
    this.calling = false;
    this.unlockPlay = null;
    this.bondShown = null;
    this.tipShown = 0;
    this.partyBtn = null;
    this.episodeNote = null;
    this.helpBtn = null;
    this.helpDone = false;
    this.input.enabled = true;
    centerCamera(this);
    const rewards = this.settle(ctx);
    if (!rewards) {
      this.leaving = true;
      wipeTo(this, t, 'Lobby');
      return;
    }
    // The reveal's effects (and the button tap), decoded ahead. Boot keeps them decoded for the launch
    // (SoundPlayer.keep): read at boot with 소리 on, or when 소리 came on from 끄기, so the banner's
    // on the first frame is ready once that read has ended. Not if 소리 came on only just now, nor
    // for one the effects' cache let go: this read is late for the band, and a not-decoded effect is
    // dropped, never late.
    ctx.sound.prepare(cueNames(['result']));
    this.rewards = rewards;
    addVeiledStage(this, t, ctx.pack.runs[rewards.runId].stage ?? 'gym', VEIL);
    if (rewards.won) addEmbers(this, ctx.tuning.battle.embers, hexToInt(mix(col.accent, col.gold, 0.4)));

    // Banner and its slash.
    const title = resultTitle(rewards);
    const banner = addText(this, t, 'title', title, col.text).setOrigin(0, 0.5).setPosition(BANNER.x, BANNER.y + BANNER.h / 2);
    const lean = slantOffset(SLASH.h, t.shape.slantDeg);
    const slash = this.add.graphics().fillStyle(hexToInt(rewards.won ? col.accent : col.danger)).fillPoints(vecs([
      { x: SLASH.x, y: SLASH.y + SLASH.h }, { x: SLASH.x + lean, y: SLASH.y }, { x: SLASH.x + SLASH.w + lean, y: SLASH.y }, { x: SLASH.x + SLASH.w, y: SLASH.y + SLASH.h },
    ]), true);
    addText(this, t, 'caption', runTitle(ctx.pack, rewards.runId), col.textDim).setOrigin(0, 1).setPosition(SLASH.x + SLASH.w + lean + sp[5], SLASH.y + SLASH.h);
    this.paintParty(ctx);
    const body = this.makeBody(ctx);
    const medals = this.makeMedals();

    // The primary first, so the event's title can be measured on it: a won run with a `next` scene
    // goes on to that story (e.g. 무진's join after his rampage), one the hunt leads to an event
    // plays that (이벤트 보기, its title after the label when it fits); else the lobby (or the event hub).
    const ctaR = slots(t).cta, sec = slots(t).ctaSecondary;
    this.cta = new Button(this, ctaR.x, ctaR.y, {
      label: this.ctaLabel(), variant: 'primary', sub: rewards.episode?.title, disabled: true, theme: t,
      onTap: () => this.onward(),
    }).setName('cta');
    const noteFor = rewards.episode && !this.cta.subFits ? rewards.episode : null;
    if (noteFor) this.cta.setSub('');
    // The board stands EPISODE_NOTE.h higher when the event's title goes on its own line over the buttons.
    const bottom = BOARD.bottom - (noteFor ? EPISODE_NOTE.h : 0);
    if (noteFor) this.makeEpisodeNote(noteFor, { x: ctaR.x + sp[6], y: bottom, w: ctaR.w - sp[6], h: ctaR.y - bottom });

    // The reward board.
    const members = rewards.party.length, unlocks = rewards.won && rewards.unlocked.length > 0, room = bottom - BOARD.y - BOARD.head - BOARD.foot;
    // A lost run's streak help, and its 진 까닭: the head line and a body line box per tip line, or the
    // head line alone when the exp rows would grow thinner than EXP_ROWS.floor with the lines (five
    // members, the help and the overheat note): the help, which the result offers first, stays whole.
    const helpH = rewards.help ? HELP.h + BOARD.gap : 0;
    const others = COIN_H + helpH + (unlocks ? UNLOCK_H + BOARD.gap : 0) + (rewards.retry.note ? HOT_NOTE_H + BOARD.gap : 0);
    const tipFull = rewards.tip ? TIP.linesY + rewards.tip.lines.length * lineBox(t, 'body') + BOARD.gap : 0;
    this.tipShown = rewards.tip && (room - others - tipFull) / members >= EXP_ROWS.floor ? rewards.tip.lines.length : 0;
    const tipH = !rewards.tip ? 0 : this.tipShown > 0 ? tipFull : TIP.headOnly + BOARD.gap;
    const base = others + tipH, tallyH = TALLY_H + BOARD.gap;
    // 다음 결속 goes before the tally; either is left out when the exp rows would grow too thin for it.
    const bondH = BOND.h + BOARD.gap, bond = rewards.bond && (room - base - bondH) / members >= EXP_ROWS.min ? rewards.bond : null;
    this.bondShown = bond;
    const fixed = base + (bond ? bondH : 0);
    const tally = rewards.tally && (room - fixed - tallyH) / members >= EXP_ROWS.min ? rewards.tally : null;
    const rowH = Math.min(EXP_ROWS.max, Math.floor((room - fixed - (tally ? tallyH : 0)) / members));
    const boardH = BOARD.head + members * rowH + (tally ? tallyH : 0) + fixed + BOARD.foot;
    const board = new Panel(this, BOARD.x, bottom - boardH, BOARD.w, boardH, { variant: 'default', theme: t });
    const c = board.content();
    const capY = BOARD.head - t.text.caption.size - sp[3];
    board.add(addText(this, t, 'caption', '성장', col.textDim).setPosition(c.x, capY));
    if (rewards.forfeit) board.add(addText(this, t, 'caption', '전투 전 포기 · 보상 없음', col.textDim).setOrigin(1, 0).setPosition(c.x + c.w, capY));
    // A won run's record where a forfeit's note stands (the two never meet): gold when it is a new best.
    else if (rewards.record) board.add(addText(this, t, 'caption', rewards.record.text, rewards.record.best ? col.gold : col.textDim).setOrigin(1, 0).setPosition(c.x + c.w, capY));
    const expRows = rewards.party.map((id, i) => this.makeExpRow(ctx, board, id, { x: c.x, y: BOARD.head + i * rowH, w: c.w, h: rowH }));
    let y = BOARD.head + members * rowH + BOARD.gap;
    if (tally) {
      board.add(this.makeTally(tally, { x: c.x, y, w: c.w, h: TALLY_H }));
      y += tallyH;
    }
    const coinY = y - BOARD.gap / 2 + COIN_H / 2;
    y += COIN_H;
    const coinRow = this.add.container(0, 0);
    const coinLabel = addText(this, t, 'caption', '재화', col.textDim).setOrigin(0, 0.5).setPosition(c.x, coinY);
    const r = sp[3], cx = c.x + c.w - r;
    const coin = this.add.graphics().fillStyle(hexToInt(col.gold)).fillPoints(vecs([
      { x: cx, y: coinY - r }, { x: cx + r, y: coinY }, { x: cx, y: coinY + r }, { x: cx - r, y: coinY },
    ]), true);
    const coinNum = addText(this, t, 'numberLarge', '+0', col.gold).setOrigin(1, 0.5).setPosition(cx - r - sp[3], coinY);
    coinRow.add([coinLabel, coin, coinNum]);
    board.add(coinRow);

    let bondBlock: BondBlock | null = null;
    if (bond) {
      bondBlock = this.makeBond(bond, { x: c.x, y, w: c.w, h: BOND.h });
      board.add(bondBlock.box);
      y += bondH;
    }

    let tipBlock: Phaser.GameObjects.Container | null = null;
    if (rewards.tip) {
      tipBlock = this.makeTip(rewards.tip.cause, rewards.tip.lines.slice(0, this.tipShown), { x: c.x, y, w: c.w, h: tipH - BOARD.gap });
      board.add(tipBlock);
      y += tipH;
    }
    let helpBlock: Phaser.GameObjects.Container | null = null;
    if (rewards.help) {
      helpBlock = this.makeHelp(rewards.help, { x: c.x, y, w: c.w, h: HELP.h });
      board.add(helpBlock);
      y += helpH;
    }

    let unlock: Phaser.GameObjects.Container | null = null;
    if (unlocks) {
      unlock = this.add.container(BOARD.x + c.x, board.y + y);
      y += UNLOCK_H + BOARD.gap;
      const ug = this.add.graphics();
      ug.fillStyle(hexToInt(col.gold)).fillRect(0, 0, c.w, UNLOCK_H);
      ug.fillStyle(hexToInt(col.bg)).fillRect(t.shape.edge, t.shape.edge, c.w - 2 * t.shape.edge, UNLOCK_H - 2 * t.shape.edge);
      const tag = addNewTag(this, t, { x: sp[5], y: sp[5], w: NEW_TAG.w, h: NEW_TAG.h });
      const head = addText(this, t, 'caption', '새 결속 장면이 열렸어요', col.gold).setOrigin(0, 0.5).setPosition(sp[5] + NEW_TAG.w + sp[4], sp[5] + NEW_TAG.h / 2);
      const more = rewards.unlocked.length > 1 ? ` 외 ${rewards.unlocked.length - 1}개` : '';
      // 지금 보기 plays the first scene the card names (off until the reveal has played). Not while the
      // run's story goes on (이야기 계속) or an event is offered (이벤트 보기): that comes first, and the
      // scene waits in 회상 and the care room.
      const playNow = rewards.story === null && rewards.episode === null;
      const playH = t.sizes.secondaryH, playX = playNow ? c.w - UNLOCK_PLAY.inset - UNLOCK_PLAY.w : c.w;
      const text = addText(this, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(sp[5], UNLOCK_H - sp[5] - t.text.labelSmall.size / 2);
      fitText(text, `${rewards.unlocked[0].title}${more}`, { w: playX - sp[5] - sp[4], h: t.text.labelSmall.size * 1.4 });
      unlock.add([ug, tag, head, text]);
      if (playNow) {
        this.unlockPlay = new Button(this, playX, (UNLOCK_H - playH) / 2, {
          label: '지금 보기', variant: 'secondary', width: UNLOCK_PLAY.w, height: playH, disabled: true, theme: t, onTap: () => this.playUnlocked(),
        }).setName('unlock-play');
        unlock.add(this.unlockPlay);
      }
    }

    this.retry = new Button(this, sec.x, sec.y, { label: rewards.retry.label, variant: 'secondary', disabled: true, theme: t, onTap: () => this.again() }).setName('retry');
    // 편성·강화 left of the secondary, on the same line (a lost run has no medals down there).
    if (rewards.offerParty) {
      this.partyBtn = new Button(this, sec.x - sp[5] - sec.w, sec.y, {
        label: '편성·강화', variant: 'secondary', disabled: true, theme: t, onTap: () => this.toParty(),
      }).setName('party');
    }
    // A help that points to 편성·강화 lights it (or 편성으로, which goes to the same screen).
    if (rewards.help?.kind === 'party') (this.partyBtn ?? (rewards.retry.to === 'Party' ? this.retry : null))?.setSelected(true);
    if (rewards.retry.note) board.add(addText(this, t, 'caption', rewards.retry.note, rewards.retry.to === null ? col.textDim : col.danger).setOrigin(0, 0.5).setPosition(c.x, y + HOT_NOTE_H / 2));

    this.reveal({ banner, slash, body, board, expRows, medals, coinRow, coinNum, bond: bondBlock, tip: tipBlock, help: helpBlock, unlock });
    this.startedAt = this.time.now;
    this.input.on('pointerdown', () => {
      if (!this.revealed && this.time.now - this.startedAt >= t.motion.skipGuard.ms) this.skip();
    });
    wipeIn(this, t);
    this.publish();
  }

  /**
   * Settles the finished run once (finishRun → commitProgress, run cleared) and returns what it
   * paid; null when there is no finished run.
   */
  private settle(ctx: GameCtx): Rewards | null {
    const session = getRun(this);
    if (!session || (session.rs.status !== 'won' && session.rs.status !== 'lost')) return null;
    const rs = session.rs, before = ctx.progress;
    const after = finishRun(rs, before, ctx.pack, ctx.tuning);
    const stats = (p: Progress) => (char: string) => effectiveStats(char, p, ctx.pack);
    // What the gallery will show (a season scene it leaves out now is not announced).
    const shown = (p: Progress) => galleryVisible(galleryEntries(ctx.pack, p, stats(p)), ctx.pack, p, ctx.clock.now());
    const unlocked = newlyUnlocked(shown(before), shown(after));
    // One write pays the run and takes it out of the save (finishRun); ending the session after it writes nothing.
    void commitProgress(this, after);
    setRun(this, null);
    const exp = Object.fromEntries(rs.party.map(id => [id, (after.exp[id] ?? 0) - (before.exp[id] ?? 0)]));
    const dealt = session.dealt;
    const mvp = rs.party.reduce((best, id) => ((dealt[id] ?? 0) > (dealt[best] ?? 0) ? id : best), rs.party[0]);
    const fatigue = Object.fromEntries(rs.party.map(id => [id, {
      gain: fatigueOf(after, id) - fatigueOf(before, id), now: fatigueOf(after, id), hot: isOverheated(after, id, ctx.tuning),
      level: heatLevel(after, id, ctx.tuning),
    }]));
    const next = ctx.pack.runs[rs.runId]?.next?.scene;
    // A scene that stands in for content this boot does not have is not offered (standIn.ts).
    const target = next && ctx.pack.scenes[next];
    const story = rs.status === 'won' && target && playable(ctx.pack, target.id) && !after.seenScenes.includes(target.id)
      && (target.kind !== 'episode' || episodeOpen(ctx.pack, after, stats(after), target)) ? target.id : null;
    // 다음 결속: who the run took furthest, past the scenes the unlock card names already.
    const bond = rs.status === 'won' ? bondRise(ctx.pack, before, after, rs.party, ctx.clock.now(), new Set(unlocked.map(e => e.id))) : null;
    // A lost run that fought: why (the battle left it on the session), and the help once the hunt is lost often enough in a row.
    const lostFought = rs.status === 'lost' && (rs.fought ?? 0) > 0, loss = rs.status === 'lost' ? session.loss : undefined;
    // 토벌 뒤 이벤트, judged on the new progress: only when the run's own story is not offered, and
    // not for a run given up before its first battle; only events whose companions went on it.
    const epId = story === null && (rs.status === 'won' || lostFought)
      ? huntEpisode(ctx.pack, after, stats(after), rs.runId, rs.party, rs.status === 'won' ? 'won' : 'lost') : null;
    const epType = epId ? ctx.pack.scenes[epId]?.episode?.type : undefined;
    const episode = epId && epType ? { id: epId, title: sceneTitle(ctx.pack, epId), type: epType } : null;
    const sweep = rs.sweep === true;
    const retry = this.retryWay(ctx, after, rs.runId, sweep);
    const forfeit = rs.status === 'lost' && (rs.fought ?? 0) === 0;
    const owner = rs.augments.length > 0 && !forfeit ? bodyOwner(rs) : null;
    const had = huntRecord(before, rs.runId), has = huntRecord(after, rs.runId);
    // A sweep earned no medal: its plates show the record's instead (none new, nothing paid).
    const medals = medalsOf(rs, ctx.pack, ctx.tuning).map(m => (sweep ? { ...m, earned: has.medals.includes(m.id) } : m));
    const lower = rs.status === 'won' && had.best !== null && has.best !== null && has.best < had.best;
    const recordLine = rs.status === 'won' ? recordText(has) : null;
    return {
      won: rs.status === 'won', runId: rs.runId, exp, currency: after.currency - before.currency,
      unlocked: unlocked.map(e => ({ id: e.id, title: e.title })), party: [...rs.party], mvp, fatigue, story, episode,
      forfeit, sweep,
      body: owner === null ? null : { char: owner, augments: [...rs.augments], heat: bodyHeat(rs, ctx.tuning)[owner] ?? 0, battles: rs.fatigue?.[owner] ?? 0 },
      expBefore: Object.fromEntries(rs.party.map(id => [id, before.exp[id] ?? 0])),
      learned: Object.fromEntries(rs.party.map(id => [id, newlyLearned(id, before, after, ctx.pack, ctx.tuning)])),
      medals, medalPay: sweep ? 0 : Math.floor(ctx.pack.runs[rs.runId].rewards.currency * ctx.tuning.medalBonus),
      medalsNew: sweep ? [] : medals.filter(m => m.earned && !had.medals.includes(m.id)).map(m => m.id),
      record: lower ? { text: `최고 기록 · ${has.best}라운드`, best: true } : recordLine === null ? null : { text: recordLine, best: false },
      affection: Object.fromEntries(rs.party.map(id => [id, (after.affection[id] ?? 0) - (before.affection[id] ?? 0)])),
      tally: rs.tally ?? null, dealt: { ...dealt },
      retry,
      back: session.back ?? null,
      bond,
      tip: loss ? { ...loss, lines: lossTip(loss.cause, loss.auto) } : null,
      help: lostFought ? lossHelp(ctx.settings.block, lostInRow(after, rs.runId), ctx.tuning.lossHelpAt) : null,
      offerParty: lostFought && retry.to !== 'Party',
    };
  }

  /**
   * Review G-05: 다시 토벌 starts the run with its 고정 출격 members (core party.ts fixedMembers)
   * and the saved party, minus the overheated (core sortieParty). While a fixed member is
   * overheated the run does not start at all (core hotFixed), so the button is 케어로 on him, and
   * the note says he must calm down first (정하실 것 8). When the rest leaves nobody, the button
   * goes where the player can fix it: the party screen while another roster member can go, else the
   * care room (his overheated first member). A season hunt no open event leads to any more is not
   * started again (SHUT_RETRY). The run that would go out is `runId`'s rematch once its quest is done
   * in `p` (core/rematch.ts huntRunId: the first win over 폭주한 무진 is not fought again), so its
   * fixed members decide. After a 소탕 (`sweep`) the button is 다시 소탕 instead while the record of
   * that run still holds every medal (core/sweep.ts canSweep), its notes saying 소탕.
   */
  private retryWay(ctx: GameCtx, p: Progress, runId: string, sweep = false): RetryWay {
    if (huntShut(ctx, runId)) return sweep ? SHUT_SWEEP_RETRY : SHUT_RETRY;
    const next = huntRunId(ctx.pack, p, runId);
    const fixed = fixedMembers(ctx.pack, p, next, ctx.tuning.partyMax);
    const hotFix = hotFixed(p, fixed, ctx.tuning)[0];
    if (hotFix !== undefined) {
      return { to: 'Care', label: '케어로', note: `${josa(characterName(ctx.pack, hotFix), '이가')} 과열이라 먼저 진정해야 출격할 수 있어요`, char: hotFix };
    }
    const party = p.party.filter(id => id in ctx.pack.characters);
    const hot = party.filter(id => isOverheated(p, id, ctx.tuning));
    const names = hot.map(id => characterName(ctx.pack, id)).join(' · ');
    if (sortieParty(p, ctx.pack, ctx.tuning, fixed).length > 0) {
      // After a sweep, another one while the record still holds every medal of the run that would go out.
      if (sweep && canSweep(p, ctx.pack, next)) {
        return { to: 'Run', label: '다시 소탕', note: hot.length > 0 ? `${names} 과열 — 다음 소탕에서 빠집니다` : null, char: null, sweep: true };
      }
      return { to: 'Run', label: '다시 토벌', note: hot.length > 0 ? `${names} 과열 — 다음 토벌에서 빠집니다` : null, char: null };
    }
    const others = p.roster.some(id => id in ctx.pack.characters && !isOverheated(p, id, ctx.tuning));
    if (others) return { to: 'Party', label: '편성으로', note: '파티 전원 과열 — 다른 동료로 편성하세요', char: null };
    return { to: 'Care', label: '케어로', note: '전원 과열 — 케어에서 진정시키세요', char: hot[0] ?? null };
  }

  /** A member's row on the board in `r`: face, name, level, exp bar, "+0 EXP", 히트, and what he learned. */
  private makeExpRow(ctx: GameCtx, board: Panel, id: string, r: Rect): ExpRow {
    const t = this.theme, col = t.colors, sp = t.space, w = this.rewards, row = this.add.container(0, 0), cy = r.y + r.h / 2;
    const f = Math.round(r.h - 24), pick = faceArt(textureResolver(this.textures), id);
    const face = this.add.image(r.x, cy - f / 2, portraitTexture(this, t, 'result-face', f, f, { shape: (fw, fh) => tagPoints(fw, fh, 12), char: id, art: pick?.key ?? null, focusY: pick?.focusY ?? 0 })).setOrigin(0).setScale(1 / BAKE);
    const x = r.x + f + sp[5], right = r.x + r.w, top = cy - r.h * 0.27, low = cy + r.h * 0.3, barW = right - x;
    const name = addText(this, t, 'labelSmall', characterName(ctx.pack, id), col.text).setOrigin(0, 0.5).setPosition(x, top);
    const level = addText(this, t, 'numberSmall', '', col.gold).setOrigin(0, 0.5).setPosition(x + name.width + sp[4], top);
    const num = addText(this, t, 'numberStat', '+0 EXP', col.accent2).setOrigin(1, 0.5).setPosition(right, top);
    const g = this.add.graphics();
    const tired = w.fatigue[id], text = tired ? (tired.hot ? `과열 · 히트 ${tired.now} (+${tired.gain})` : `히트 ${tired.now} (+${tired.gain})`) : '';
    const fatigue = addText(this, t, 'caption', text, tired ? col[HEAT_TONE[tired.level]] : col.textDim).setOrigin(1, 0.5).setPosition(right, low);
    // What the won run added to his affection, left of his 히트 (통합 할 일 15).
    const closer = w.affection[id] ?? 0;
    const affection = addText(this, t, 'caption', closer > 0 ? `호감도 +${closer}` : '', col.gold).setOrigin(1, 0.5).setPosition(right - (fatigue.width > 0 ? fatigue.width + sp[4] : 0), low);
    const names = (w.learned[id] ?? []).map(l => l.name).join(' · ');
    const learned = addText(this, t, 'caption', '', col.gold).setOrigin(0, 0.5).setPosition(x, low).setAlpha(0);
    const taken = fatigue.width + (closer > 0 ? affection.width + sp[4] : 0);
    if (names) fitText(learned, `배움 · ${names}`, { w: barW - taken - sp[4], h: 34 });
    const rule = this.add.graphics().fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha * 2).fillRect(r.x, r.y + r.h - HAIRLINE, r.w, HAIRLINE);
    row.add([face, name, level, num, g, fatigue, affection, learned, rule]);
    board.add(row);
    const before = w.expBefore[id] ?? 0, first = levelView(before, ctx.tuning).level;
    // The bar and the level as `gained` of the exp has gone in: a level-up starts the bar over.
    const show = (gained: number): void => {
      const v = levelView(before + gained, ctx.tuning);
      level.setText(v.level > first ? `LV ${first} → ${v.level}` : `LV ${v.level}`);
      num.setText(`+${formatNumber(gained)} EXP`);
      g.clear();
      drawBar(g, t, { x, y: cy - 1, w: barW, h: 8 }, v.need ? v.have / v.need : 1, v.level > first ? col.gold : col.accent2);
      learned.setAlpha(v.level > first && gained === (w.exp[id] ?? 0) ? 1 : 0);
    };
    show(0);
    return { row, value: w.exp[id] ?? 0, show, levelUp: levelUpLatch(before, ctx.tuning) };
  }

  /**
   * The 다음 결속 block in `r` (board coordinates): "다음 결속" and the scene's title, "조건 n/m" on
   * the right, the bar, and the first condition still unmet. `show(ratio)` redraws the bar: gold up
   * to where he was before the run, verdigris from there to `ratio`.
   */
  private makeBond(b: BondRise, r: Rect): BondBlock {
    const t = this.theme, col = t.colors, sp = t.space, box = this.add.container(0, 0), g = this.add.graphics();
    const head = addText(this, t, 'caption', '다음 결속', col.textDim).setOrigin(0, 0.5).setPosition(r.x, r.y + BOND.headY);
    const count = addText(this, t, 'caption', `조건 ${b.met}/${b.total}`, col.gold).setOrigin(1, 0.5).setPosition(r.x + r.w, r.y + BOND.headY);
    const titleX = head.x + head.width + sp[4];
    const title = addText(this, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(titleX, r.y + BOND.headY);
    fitText(title, b.title, { w: count.x - count.width - sp[4] - titleX, h: t.text.labelSmall.size * 1.4 });
    const parts: Phaser.GameObjects.GameObject[] = [g, head, title, count];
    if (b.next) {
      const line = addText(this, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(r.x, r.y + BOND.lineY);
      fitText(line, b.next, { w: r.w, h: t.text.caption.size * t.text.caption.lineHeight });
      parts.push(line);
    }
    box.add(parts);
    // Where he was in gold, what the run added after it in verdigris (the colour of gains on this board).
    const bar = { x: r.x, y: r.y + BOND.barY, w: r.w, h: BOND.barH };
    const show = (ratio: number): void => {
      g.clear();
      drawBar(g, t, bar, ratio, col.accent2);
      const was = Math.round(bar.w * Math.min(ratio, b.before));
      if (was > 0) g.fillStyle(hexToInt(col.gold)).fillRoundedRect(bar.x, bar.y, was, bar.h, Math.min(was / 2, bar.h / 3));
    };
    show(b.before);
    return { box, show, from: b.before, to: b.after };
  }

  /**
   * The 진 까닭 block in `r` (board coordinates; lost runs): "진 까닭" and the name of `cause`, then
   * the tip's `lines` (none on a crowded board), a body line a sentence, shrunk as a whole should a
   * line be wider than the board.
   */
  private makeTip(cause: RunLoss['cause'], lines: readonly string[], r: Rect): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space;
    const head = addText(this, t, 'caption', '진 까닭', col.textDim).setOrigin(0, 0.5).setPosition(r.x, r.y + TIP.headY);
    const name = addText(this, t, 'labelSmall', LOSS_CAUSE_NAMES[cause], col.danger).setOrigin(0, 0.5).setPosition(head.x + head.width + sp[4], r.y + TIP.headY);
    const box = this.add.container(0, 0, [head, name]);
    if (lines.length > 0) {
      const text = addText(this, t, 'body', lines.join('\n'), col.text).setPosition(r.x, r.y + TIP.linesY);
      box.add(text.setScale(Math.min(1, r.w / text.width)));
    }
    return box;
  }

  /**
   * The streak help in `r` (board coordinates; lost runs): "같은 토벌에서 n번 연달아 졌다" and what the
   * help would change on the left, and its 막기 판정 button on the right when it offers one.
   */
  private makeHelp(help: LossHelp, r: Rect): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space, box = this.add.container(0, 0);
    const textW = help.offer ? r.w - HELP.buttonW - sp[4] : r.w;
    const line = addText(this, t, 'caption', '', col.gold).setOrigin(0, 0.5).setPosition(r.x, r.y + HELP.lineY);
    fitText(line, help.line, { w: textW, h: lineBox(t, 'caption') });
    const hint = addText(this, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(r.x, r.y + HELP.hintY);
    fitText(hint, help.hint, { w: textW, h: lineBox(t, 'caption') });
    box.add([line, hint]);
    if (help.offer) {
      const h = t.sizes.secondaryH;
      this.helpBtn = new Button(this, r.x + r.w - HELP.buttonW, r.y + (r.h - h) / 2, {
        label: help.offer.label, variant: 'secondary', width: HELP.buttonW, height: h, disabled: true, theme: t, onTap: () => this.takeHelp(),
      }).setName('help');
      box.add(this.helpBtn);
    }
    return box;
  }

  /**
   * The event's line over the button row in `r` (world coordinates; 토벌 뒤 이벤트 whose title does
   * not fit the primary): its kind of event in dim caption, then its title in the text colour on
   * one line, cut with "…" at the band's right end. Records what it shows (episodeNote).
   */
  private makeEpisodeNote(ep: NonNullable<Rewards['episode']>, r: Rect): void {
    const t = this.theme, col = t.colors, sp = t.space, cy = r.y + r.h / 2;
    const kind = addText(this, t, 'caption', EPISODE_TYPE_NAMES[ep.type], col.textDim).setOrigin(0, 0.5).setPosition(r.x, cy);
    const titleX = kind.x + kind.width + sp[3];
    const title = addText(this, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(titleX, cy);
    fitText(title, ep.title, { w: r.x + r.w - titleX, h: lineBox(t, 'labelSmall') }, 1);
    this.episodeNote = `${kind.text} ${title.text}`;
  }

  /** What the run's battles counted up: rounds, 협공, breaks and blocks, a cell each. */
  private makeTally(y: RunTally, r: Rect): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, box = this.add.container(0, 0), g = this.add.graphics(), gap = t.space[3], w = (r.w - 3 * gap) / 4;
    box.add(g);
    ([['라운드', y.rounds], ['전원 협공', y.rallies], ['무너뜨림', y.breaks], ['막기', y.blocks]] as const).forEach(([label, n], i) => {
      const x = r.x + i * (w + gap);
      g.fillStyle(hexToInt(col.bg), 0.6).fillRect(x, r.y, w, r.h);
      box.add([
        addText(this, t, 'numberStat', formatNumber(n), n > 0 ? col.text : col.textDim).setOrigin(0.5).setPosition(x + w / 2, r.y + 34),
        addText(this, t, 'caption', label, col.textDim).setOrigin(0.5).setPosition(x + w / 2, r.y + 72),
      ]);
    });
    return box;
  }

  /**
   * 「이번 토벌에서 ○○가 얻은 몸」 (Rewards.body) on its plate right of the banner: the head line, then
   * the augments' pictures in the order taken, at most BODY.max ("+n" after them for the rest).
   * Null when the run has no body companion to show.
   */
  private makeBody(ctx: GameCtx): Phaser.GameObjects.Container | null {
    const b = this.rewards.body;
    if (!b) return null;
    const t = this.theme, col = t.colors, tile = BODY.tile;
    const box = this.add.container(BODY.right - BODY.w, BODY.y), g = this.add.graphics();
    g.fillStyle(hexToInt(col.bg), 0.72).fillRect(0, 0, BODY.w, BODY.h).fillStyle(hexToInt(col.gold)).fillRect(0, 0, 4, BODY.h);
    const head = addText(this, t, 'caption', '', col.text).setOrigin(0, 0.5).setPosition(BODY.pad, BODY.headY);
    fitText(head, `이번 토벌에서 ${josa(characterName(ctx.pack, b.char), '이가')} 얻은 몸`, { w: BODY.w - 2 * BODY.pad, h: 30 }, 0.8);
    box.add([g, head]);
    const shown = b.augments.slice(0, BODY.max);
    shown.forEach((id, i) => {
      const a = ctx.pack.augments[id], x = BODY.pad + i * (tile.w + tile.gap);
      if (!a) return;
      const edge = this.add.graphics().fillStyle(hexToInt(rarityColor(t, a.rarity))).fillRect(x, BODY.tileY, tile.w, tile.h);
      const pic = this.add.image(x + tile.edge, BODY.tileY + tile.edge, augmentPicture(this, t, a, tile.w - 2 * tile.edge, tile.h - 2 * tile.edge)).setOrigin(0).setScale(1 / BAKE);
      box.add([edge, pic]);
    });
    if (shown.length < b.augments.length) {
      const x = BODY.pad + shown.length * (tile.w + tile.gap);
      box.add(addText(this, t, 'numberStat', `+${b.augments.length - shown.length}`, col.gold).setOrigin(0, 0.5).setPosition(x, BODY.tileY + tile.h / 2));
    }
    return box;
  }

  /** The run's medals under the party, a star each, lit when earned (none for a lost run); one earned for the first time on this hunt wears a NEW tag. */
  private makeMedals(): Phaser.GameObjects.Container[] {
    const t = this.theme, col = t.colors, sp = t.space, w = this.rewards;
    if (!w.won) return [];
    return w.medals.map((m, i) => {
      const g = this.add.graphics(), cy = MEDALS.h / 2, pts = tagPoints(MEDALS.w, MEDALS.h, t.shape.tagCut);
      g.fillStyle(hexToInt(m.earned ? col.gold : col.panelEdge), m.earned ? 1 : 0.6).fillPoints(vecs(pts), true)
        .fillStyle(hexToInt(m.earned ? mix(col.bg, col.gold, 0.16) : col.bg), 1).fillPoints(vecs(insetPolygon(pts, t.shape.edge)), true);
      drawStar(g, t, 52, cy, 30, m.earned ? col.gold : col.panelEdge, m.earned);
      const x = 96, name = addText(this, t, 'labelSmall', m.name, m.earned ? col.text : col.textDim).setOrigin(0, 0.5).setPosition(x, cy - 20);
      const parts: Phaser.GameObjects.GameObject[] = [g, name];
      const note = addText(this, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(x, cy + 20);
      fitText(note, m.text, { w: MEDALS.w - x - sp[3], h: 34 }, 0.8);
      parts.push(note);
      if (m.earned && w.medalPay > 0) parts.push(addText(this, t, 'numberSmall', `+${w.medalPay}`, col.gold).setOrigin(1, 0.5).setPosition(MEDALS.w - sp[4], cy - 20));
      // NEW over the plate's top edge, at its left.
      if (w.medalsNew.includes(m.id)) parts.push(addNewTag(this, t, { x: MEDAL_NEW.x, y: -NEW_TAG.h / 2, w: NEW_TAG.w, h: NEW_TAG.h }).setName(`medal-new-${m.id}`));
      return this.add.container(MEDALS.x + i * (MEDALS.w + MEDALS.gap), MEDALS.y, parts);
    });
  }

  /** The party's panels, leaning like the blade: the MVP in the middle at full height, the others smaller either side. */
  private paintParty(ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, { party, mvp, dealt, won, sweep } = this.rewards;
    const others = party.filter(id => id !== mvp);
    // Alternate the others left and right of the centre figure, nearest first.
    const lineup: string[] = [mvp];
    others.forEach((id, i) => (i % 2 === 0 ? lineup.unshift(id) : lineup.push(id)));
    const lean = (h: number): number => h * 0.035;
    const slab = (w: number, h: number): Pt[] => [{ x: lean(h), y: 0 }, { x: w, y: 0 }, { x: w - lean(h), y: h }, { x: 0, y: h }];
    // Widths on the ground: every panel leans the same, so the gaps between them stay even.
    const side = Math.min(ART.sideBase, (ART.w - lean(ART.h) - ART.mvpBase) / Math.max(1, others.length) - ART.gap);
    const total = ART.mvpBase + others.length * (side + ART.gap) + lean(ART.h);
    let x = ART.x + Math.max(0, (ART.w - total) / 2);
    const art = textureResolver(this.textures);
    this.partyArt = {};
    for (const id of lineup) {
      const big = id === mvp, h = big ? ART.h : Math.round(ART.h * SIDE_SCALE), base = big ? ART.mvpBase : side, w = Math.round(base + lean(h)), y = ART.y + ART.h - h, key = art('result_' + id) ?? art(portraitKey(id));
      this.partyArt[id] = key;
      const img = this.add.image(x, y, portraitTexture(this, t, big ? 'result-mvp' : 'result-side', w, h, { shape: slab, char: id, art: key, band: 0.44 })).setOrigin(0).setScale(1 / BAKE);
      if (!big) img.setTint(SIDE_TINT);
      const cx = x + base / 2 + lean(h) * 0.08, foot = ART.y + ART.h;
      const name = addText(this, t, big ? 'label' : 'labelSmall', '', big ? col.text : col.textDim).setOrigin(0.5, 1).setPosition(cx, foot - (big ? 58 : 20));
      fitText(name, characterName(ctx.pack, id), { w: base - sp[3], h: 60 });
      if (big) {
        if ((dealt[id] ?? 0) > 0) addText(this, t, 'numberSmall', `${formatNumber(dealt[id])} DMG`, col.gold).setOrigin(0.5, 1).setPosition(cx, foot - 20);
        if (won && !sweep) {
          // The MVP slab on his panel's top edge (a sweep dealt no damage: none).
          const word = addText(this, t, 'cue', 'MVP', col.ink).setOrigin(0.5), sw = word.width + 2 * sp[5], sh = 48, sx = x + lean(h) - lean(sh) / 2, sy = y - sh / 2;
          this.add.graphics().fillStyle(hexToInt(col.gold)).fillPoints(vecs(slab(sw + lean(sh), sh).map(q => ({ x: q.x + sx, y: q.y + sy }))), true);
          this.children.bringToTop(word.setPosition(sx + (sw + lean(sh)) / 2, sy + sh / 2));
        }
      }
      x += base + ART.gap;
    }
  }

  /**
   * The reveal in two parts, LearnCall between them: the banner and the exp rows, then the medals,
   * the currency and the unlock card. Each step also records its end state for a skip. The sounds
   * (see the file comment) hang on a step's onStart and an exp count's frames: a skip stops the
   * tweens (only onStop runs) and draws the end states, so it sounds nothing.
   */
  private reveal(o: {
    banner: Phaser.GameObjects.Text; slash: Phaser.GameObjects.Graphics; body: Phaser.GameObjects.Container | null; board: Panel; expRows: ExpRow[]; medals: Phaser.GameObjects.Container[];
    coinRow: Phaser.GameObjects.Container; coinNum: Phaser.GameObjects.Text; bond: BondBlock | null;
    tip: Phaser.GameObjects.Container | null; help: Phaser.GameObjects.Container | null; unlock: Phaser.GameObjects.Container | null;
  }): void {
    const t = this.theme, mo = t.motion, sp = t.space;
    let at = 0;
    // `start` runs when the step's tween starts (after its delay; once, whatever its targets), never from a skip.
    const step = (targets: Phaser.GameObjects.GameObject[], from: () => void, to: object, m: { ms: number; ease: string }, end: () => void, start?: () => void): void => {
      from();
      this.revealTweens.push(this.tweens.add({ targets, ...to, duration: m.ms, ease: m.ease, delay: at, ...(start ? { onStart: () => start() } : {}) }));
      this.finals.push(end);
    };
    // `tick` sees the count's frames only: not its onComplete, not the end state a skip draws.
    const count = (value: number, show: (n: number) => void, tick?: (n: number) => void): void => {
      const c = { n: 0 };
      this.revealTweens.push(this.tweens.add({
        targets: c, n: value, duration: mo.countUp.ms, ease: mo.countUp.ease, delay: at,
        onUpdate: () => {
          const n = Math.round(c.n);
          show(n);
          tick?.(n);
        },
        onComplete: () => show(value),
      }));
      this.finals.push(() => show(value));
    };
    // What the second part shows waits unseen.
    const lossParts = [o.tip, o.help].filter((x): x is Phaser.GameObjects.Container => x !== null);
    const late: Phaser.GameObjects.Container[] = [...o.medals, o.coinRow, ...(o.bond ? [o.bond.box] : []), ...lossParts, ...(o.unlock ? [o.unlock] : [])];
    late.forEach(x => x.setAlpha(0));
    const bx = o.banner.x;
    // The band's sound with this step (not the banner's x tween beside it): 토벌·소탕 완료, or 토벌 실패.
    const band = this.rewards.won ? 'result.win' : 'result.lose';
    step([o.banner, o.slash], () => { o.banner.setAlpha(0).setX(bx - sp[8]); o.slash.setAlpha(0); }, { alpha: 1 }, mo.bannerSlash,
      () => { o.banner.setAlpha(1).setX(bx); o.slash.setAlpha(1); }, () => soundCue(this, band));
    this.revealTweens.push(this.tweens.add({ targets: o.banner, x: bx, duration: mo.bannerSlash.ms, ease: mo.bannerSlash.ease }));
    const body = o.body;
    if (body) step([body], () => body.setAlpha(0), { alpha: 1 }, mo.panelIn, () => body.setAlpha(1));
    at += mo.bannerSlash.ms;
    step([o.board], () => o.board.setAlpha(0), { alpha: 1 }, mo.panelIn, () => o.board.setAlpha(1));
    at += mo.panelIn.ms;
    o.expRows.forEach(r => {
      step([r.row], () => r.row.setAlpha(0), { alpha: 1 }, mo.panelIn, () => r.row.setAlpha(1));
      count(r.value, r.show, n => {
        if (r.levelUp(n)) soundCue(this, 'result.levelup');
      });
      at += mo.stagger.ms;
    });
    at += mo.countUp.ms;

    this.play(at, () => this.callLearned(() => {
      at = 0;
      // The medal plates are this.rewards.medals in order (makeMedals); a lit one sounds as it comes in.
      o.medals.forEach((m, i) => {
        const lit = this.rewards.medals[i]?.earned === true;
        step([m], () => m.setAlpha(0), { alpha: 1 }, mo.rewardReveal, () => m.setAlpha(1), lit ? () => soundCue(this, 'result.medal') : undefined);
        at += mo.stagger.ms;
      });
      step([o.coinRow], () => o.coinRow.setAlpha(0), { alpha: 1 }, mo.panelIn, () => o.coinRow.setAlpha(1));
      count(this.rewards.currency, n => o.coinNum.setText(`+${formatNumber(n)}`));
      at += mo.countUp.ms;
      if (o.bond) {
        // 다음 결속 comes in, and its bar fills from where he was to where the run took him.
        const b = o.bond, fill = { r: b.from };
        step([b.box], () => { b.box.setAlpha(0); b.show(b.from); }, { alpha: 1 }, mo.panelIn, () => { b.box.setAlpha(1); b.show(b.to); });
        this.revealTweens.push(this.tweens.add({
          targets: fill, r: b.to, duration: mo.countUp.ms, ease: mo.countUp.ease, delay: at + mo.panelIn.ms, onUpdate: () => b.show(fill.r),
        }));
        at += mo.panelIn.ms + mo.countUp.ms;
      }
      // A lost run's 진 까닭, then its help.
      lossParts.forEach(x => {
        step([x], () => x.setAlpha(0), { alpha: 1 }, mo.panelIn, () => x.setAlpha(1));
        at += mo.stagger.ms;
      });
      if (lossParts.length > 0) at += mo.panelIn.ms;
      if (o.unlock) {
        const u = o.unlock;
        step([u], () => u.setAlpha(0).setScale(t.shape.pressScale), { alpha: 1, scale: 1 }, mo.rewardReveal, () => u.setAlpha(1).setScale(1),
          () => soundCue(this, 'result.unlock'));
        at += mo.rewardReveal.ms;
      }
      this.play(at, () => this.wake());
    }));
  }

  /**
   * Runs `next` once the part of the reveal just queued has played (`ms` of the tweens' time, so
   * every step of it has started), or a skip has ended it.
   */
  private play(ms: number, next: () => void): void {
    this.after = next;
    this.wakeTimer = this.tweens.addCounter({ from: 0, to: 1, duration: ms, onComplete: () => this.endPart() });
  }

  /** The part playing is over: every step at its end state, then what follows. */
  private endPart(): void {
    // A skip stops the part's end (only onStop runs, so it does not come again); from its own onComplete this does nothing.
    this.wakeTimer?.stop();
    this.wakeTimer = null;
    for (const tw of this.revealTweens) tw.stop();
    for (const f of this.finals) f();
    this.revealTweens = [];
    this.finals = [];
    const next = this.after;
    this.after = null;
    next?.();
  }

  /** What the new levels taught, said across the screen: the first CALLS of them. */
  private callLearned(done: () => void): void {
    const { party, learned } = this.rewards, pack = getCtx(this).pack;
    const list = party.flatMap(id => learned[id].map(l => ({ id, l }))).slice(0, CALLS);
    this.calling = list.length > 0;
    const next = (i: number): void => {
      if (i >= list.length) {
        this.calling = false;
        done();
        return;
      }
      callLearned(this, this.theme, pack, characterName(pack, list[i].id), [list[i].l], () => next(i + 1));
    };
    next(0);
  }

  /** Jumps to the end of the part playing (LearnCall takes its own taps). */
  private skip(): void {
    if (!this.calling && this.after) this.endPart();
  }

  private wake(): void {
    if (this.revealed) return;
    this.revealed = true;
    this.ready = true;
    this.cta.setDisabled(false);
    this.retry.setDisabled(this.rewards.retry.to === null);
    this.unlockPlay?.setDisabled(!this.unlockPlayable());
    this.partyBtn?.setDisabled(false);
    this.helpBtn?.setDisabled(this.helpDone);
    this.publish();
  }

  /** True when the unlock card's first scene can be played (a stand-in never is; standIn.ts). */
  private unlockPlayable(): boolean {
    const first = this.rewards.unlocked[0];
    return first !== undefined && playable(getCtx(this).pack, first.id);
  }

  /**
   * 지금 보기 on the unlock card: plays its first scene, which goes back to the lobby (or the event hub)
   * at its end. False (no tap sound) when it plays nothing: before the reveal, no playable scene, or
   * the screen leaving already.
   */
  private playUnlocked(): boolean {
    const first = this.rewards.unlocked[0], back = this.rewards.back;
    if (!this.revealed || !first || !this.unlockPlayable()) return false;
    return this.go('Story', { sceneId: first.id, from: back ? 'Event' : 'Lobby', ...carry(back) });
  }

  /**
   * 다시 토벌: the same run again with its 고정 출격 members and the saved party; 케어로 on an
   * overheated 고정 출격 member; 편성으로 / 케어로 when nobody can go. 다시 토벌 and 편성으로 keep the
   * way back to the event hub; the care room does not take it (both 케어로 go there alone).
   * A season hunt whose event closed while this screen was up is not started: the button turns off.
   * The run started is this one's rematch once its quest is done (core/rematch.ts huntRunId).
   * 다시 소탕 settles another 소탕 of it with the party 다시 토벌 would take, on this screen again
   * (runSession.ts beginSweep); the party screen for it if that cannot start. False (no tap sound)
   * when it goes nowhere: the screen leaving already, or no way on (`to` null); true when it goes, and
   * when a season found closed turns the button off.
   */
  private again(): boolean {
    if (this.rewards.retry.to !== null && huntShut(getCtx(this), this.rewards.runId)) {
      this.rewards.retry = this.rewards.retry.sweep ? SHUT_SWEEP_RETRY : SHUT_RETRY;
      this.retry.setDisabled(true);
      this.publish();
      return true;
    }
    const ctx = getCtx(this), { to, char } = this.rewards.retry, back = carry(this.rewards.back);
    const runId = huntRunId(ctx.pack, ctx.progress, this.rewards.runId);
    if (to === 'Run' && this.rewards.retry.sweep) {
      // 다시 소탕: the same party as 다시 토벌 would take, settled on this screen again.
      const party = sortieParty(ctx.progress, ctx.pack, ctx.tuning, fixedMembers(ctx.pack, ctx.progress, runId, ctx.tuning.partyMax));
      if (beginSweep(this, runId, party, this.rewards.back)) return this.go('Result');
      return this.go('Party', { runId, ...back });
    }
    if (to === 'Run') return this.go('Run', { runId, ...back });
    if (to === 'Party') return this.go('Party', { runId, ...back });
    if (to === 'Care') return this.go('Care', char ? { char } : undefined);
    return false;
  }

  /** 편성·강화: the party screen for this run (강화 is in it), as 편성으로 opens it. False (no tap sound) before the reveal or while leaving. */
  private toParty(): boolean {
    if (!this.revealed) return false;
    return this.go('Party', { runId: this.rewards.runId, ...carry(this.rewards.back) });
  }

  /**
   * The streak help's button: 막기 판정 is stored as the menu and the pause panel store it
   * (commitSettings), and the button then says it is done and takes no more taps. False (no tap
   * sound) when it does nothing: before the reveal, while leaving, or done already.
   */
  private takeHelp(): boolean {
    const offer = this.rewards.help?.offer;
    if (!this.revealed || this.leaving || this.helpDone || !offer || !this.helpBtn) return false;
    const ctx = getCtx(this);
    if (ctx.settings.block !== offer.block) commitSettings(this, { ...ctx.settings, block: offer.block });
    this.helpDone = true;
    this.helpBtn.setLabel(offer.done).setDisabled(true);
    this.publish();
    return true;
  }

  /**
   * The primary: on to the story the run leads to, else to the event the hunt led to (토벌 뒤
   * 이벤트), each going back to the event hub or the lobby at its end; else back there now. False
   * (no tap sound) while the screen is leaving already.
   */
  private onward(): boolean {
    const { story, episode, back } = this.rewards;
    const scene = story ?? episode?.id ?? null;
    if (scene) return this.go('Story', { sceneId: scene, from: back ? 'Event' : 'Lobby', ...carry(back) });
    if (back) return this.go('Event', hubData(back));
    return this.go('Lobby');
  }

  /** The primary's label: 이야기 계속, 이벤트 보기 (토벌 뒤 이벤트), 이벤트로 (back to the event hub) or 로비로. */
  private ctaLabel(): string {
    const r = this.rewards;
    return r.story ? '이야기 계속' : r.episode ? '이벤트 보기' : r.back ? '이벤트로' : '로비로';
  }

  /** Wipes to `key`; false (nothing happens) when the screen is leaving already. */
  private go(key: 'Lobby' | 'Run' | 'Story' | 'Party' | 'Care' | 'Event' | 'Result', data?: object): boolean {
    if (this.leaving) return false;
    this.leaving = true;
    this.publish();
    wipeTo(this, this.theme, key, data);
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const r = this.rewards;
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    publishState(this, 'result', {
      ready: this.ready && !this.leaving,
      outcome: r.won ? 'won' : 'lost',
      title: resultTitle(r),
      sweep: r.sweep,
      runId: r.runId,
      exp: { ...r.exp },
      currency: r.currency,
      levels: Object.fromEntries(r.party.map(id => { const at = (n: number): number => levelView(n, getCtx(this).tuning).level; return [id, [at(r.expBefore[id]), at(r.expBefore[id] + r.exp[id])]]; })),
      learned: Object.fromEntries(r.party.map(id => [id, r.learned[id].map(l => l.id)])),
      medals: r.medals.map(m => ({ id: m.id, earned: m.earned, fresh: r.medalsNew.includes(m.id) })),
      // 통합 할 일 15: the hunt's record on the board's head and what the run added to each member's affection.
      record: r.record ? { ...r.record } : null,
      affection: { ...r.affection },
      unlocked: r.unlocked.map(u => u.id),
      fatigue: structuredClone(r.fatigue),
      mvp: r.mvp,
      art: { ...this.partyArt },
      cta: { ...btn(this.cta), label: this.ctaLabel(), sub: this.cta.subText || null },
      story: this.rewards.story,
      // 토벌 뒤 이벤트 (spec 2026-12-26-hunt-episodes-fixed-sortie §4): the event the primary plays, and its line over the buttons when its title does not fit the button.
      episode: r.episode ? { id: r.episode.id, type: r.episode.type, title: r.episode.title } : null,
      episodeNote: this.episodeNote,
      forfeit: r.forfeit,
      // 통합 할 일 12: whose body the run's augments changed, on the plate right of the banner.
      body: r.body ? { char: r.body.char, augments: [...r.body.augments], heat: r.body.heat, battles: r.body.battles, rect: { x: BODY.right - BODY.w, y: BODY.y, w: BODY.w, h: BODY.h } } : null,
      retry: { ...btn(this.retry), label: r.retry.label, to: r.retry.to, note: r.retry.note },
      unlockPlay: this.unlockPlay ? btn(this.unlockPlay) : null,
      bond: this.bondShown ? {
        char: this.bondShown.char, sceneId: this.bondShown.sceneId, title: this.bondShown.title,
        before: this.bondShown.before, after: this.bondShown.after, met: this.bondShown.met, total: this.bondShown.total,
      } : null,
      // A lost run's 진 까닭, streak help and 편성·강화 (spec 2026-12-26-battle-teaching §5).
      tip: r.tip ? { cause: r.tip.cause, auto: r.tip.auto, text: r.tip.lines.join(' '), shown: this.tipShown } : null,
      help: r.help ? {
        kind: r.help.kind, lost: r.help.lost, line: r.help.line, hint: r.help.hint, done: this.helpDone,
        button: this.helpBtn ? { ...btn(this.helpBtn), label: this.helpBtn.labelText } : null,
      } : null,
      party: this.partyBtn ? { ...btn(this.partyBtn), label: this.partyBtn.labelText, lit: this.partyBtn.selected } : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
