// Result — 결과 (docs/ui/ui-direction.md §3.10; spec 2026-12-22-battle-break §5, §7, §9), in the place
// the hunt was in. Eye path: the banner → the reward board top to bottom → what was learned → the
// unlock card (largest, last) → 로비로.
//   settle    on arrival the finished run is settled once by core finishRun — a won run pays the
//             run's exp to every member, its currency (more with medals), and records its quest
//             (completesQuest); a lost run (a lost battle or 토벌 포기) pays floor(exp × loseExpRatio)
//             only, a run given up before its first battle nothing ("전투 전 포기 · 보상 없음" on the
//             board) — and the new progress is committed (saved) at once; the run in progress is
//             cleared, so nothing is paid twice. What it paid is read off the two progresses.
//   banner    "토벌 완료" (ember slash) or "토벌 실패" (blood slash).
//   party     the members side by side in leaning panels, the one who dealt the most damage in the
//             middle, larger, under an MVP slab with his damage; the others a shade darker.
//   medals    under the party, the run's three medals (core/grade.ts): lit with the currency each
//             added, or unlit with what it asks.
//   board     ① a row per member: face, level (→ the new one), the exp bar filling, "+60 EXP", the
//             피로도 the run left on him ("피로 64 (+36)", blood "과열" once it reached overheatAt; spec
//             2026-12-21-lobby-care-overheat §2) and what the new level taught him; LearnCall then
//             says so across the screen for the first of them, ② what the battles counted up (with
//             room for it), ③ currency, ④ 다음 결속 (won runs, 통합 할 일 5): the member whose next
//             결속 장면 the run took furthest (core/bondChange.ts bondRise; not one the unlock card
//             names): its title, a bar filling from where he was to where he is, "조건 n/m" and his
//             first unmet condition; dropped like the tally when the rows leave no room, ⑤ the unlock
//             card when the rewards just unlocked a scene (NEW, "새 결속 장면이 열렸어요" and the title,
//             "외 n개" for more) with 지금 보기, which plays the first of them; no unlock step for a lost run.
//   buttons   다시 토벌 (Secondary: the same run again with the saved party) and 로비로 (Primary).
//             When nobody in the saved party can go (every one overheated) the secondary is
//             편성으로 (the party screen for this run) while another member can, else 케어로 (the
//             care room); a note at the board's foot names who the overheat keeps out (review G-05).
//             A hunt started from the event hub (its run session's `back`, eventRoute.ts) has
//             이벤트로 instead of 로비로, and 다시 토벌 / 편성으로 and a story it leads on to keep that way back.
//             A season hunt whose events are all past their open days (core/events.ts seasonShut, at
//             ctx.clock.now()) cannot be started again: 다시 토벌 stays off with a note saying so.
//   rhythm    bannerSlash → exp rows (stagger + countUp) → LearnCall → medals and currency countUp →
//             다음 결속 (panelIn, its bar countUp) → unlock card rewardReveal → the buttons wake. A
//             tap after skipGuard jumps to the end of the part playing.
// Opened with no finished run (a dev address) it goes to the lobby.
import * as Phaser from 'phaser';
import { bondRise, type BondRise } from '../core/bondChange';
import { fatigueOf, isOverheated, sortieParty } from '../core/care';
import { seasonShut } from '../core/events';
import { galleryVisible } from '../core/eventViews';
import { galleryEntries, newlyUnlocked } from '../core/gallery';
import type { RunTally, Medal } from '../core/grade';
import { medalsOf } from '../core/grade';
import { levelView, newlyLearned, type LearnView } from '../core/growth';
import { characterName, runTitle } from '../core/labels';
import type { Progress } from '../core/progress';
import { finishRun } from '../core/run';
import { playable } from '../core/standIn';
import { effectiveStats } from '../core/stats';
import { faceArt, portraitKey, textureResolver } from '../ui/art';
import { BAKE, portraitTexture } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, slots, type Rect } from '../ui/layout';
import { addNewTag, drawBar, drawDiamond } from '../ui/marks';
import { Panel } from '../ui/Panel';
import { HAIRLINE, insetPolygon, slantOffset, tagPoints, type Pt } from '../ui/shapes';
import { addEmbers, addVeiledStage } from '../ui/stage';
import { addText, fitText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, getCtx, type GameCtx } from './ctx';
import { publishState } from './hookState';
import { callLearned } from './LearnCall';
import { carry, hubData, type EventReturn } from './eventRoute';
import { getRun, setRun } from './runSession';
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
/** The board stands on `bottom` and grows up to `y` with what is on it: head, exp rows, tally, coin, unlock card, note. */
const BOARD = { x: 1128, y: 104, w: 720, bottom: 904, head: 68, foot: 24, gap: 16 } as const;
/** An exp row's height: as tall as the board allows, at most `max`; under `min` the tally makes way. */
const EXP_ROWS = { min: 92, max: 160 } as const;
/** What the battles counted up, when the rows leave the room. */
const TALLY_H = 96;
const COIN_H = 76;
const UNLOCK_H = 112;
/** The unlock card's 지금 보기 (secondary), on the card's right end: its width and its inset from the card's edge. */
const UNLOCK_PLAY = { w: 220, inset: 12 } as const;
/** The 다음 결속 block (won runs): its height, the middles of its head line and its condition line, the bar's top and height. */
const BOND = { h: 92, headY: 16, barY: 38, barH: 8, lineY: 72 } as const;
/** The overheat note's line at the board's foot. */
const HOT_NOTE_H = 36;
const NEW_TAG = { w: 88, h: 34 } as const;
/** How many learned things LearnCall says across the screen; the rows name them all. */
const CALLS = 2;
/** How dark the place behind the screen is. */
const VEIL = 0.46;

/** What the run paid, read off the progress before and after. */
type Rewards = {
  won: boolean; runId: string; exp: Record<string, number>; currency: number; unlocked: { id: string; title: string }[]; party: string[]; mvp: string;
  /** Per member: the 피로도 the run added, where it stands now, and whether he is overheated. */
  fatigue: Record<string, { gain: number; now: number; hot: boolean }>;
  /** The run's `next` story scene when the run was won and that scene is unseen: the CTA plays it. */
  story: string | null;
  /** True for a run given up before its first battle: it paid nothing (core finishRun). */
  forfeit: boolean;
  /** Each member's exp before the run, and what the new exp taught him. */
  expBefore: Record<string, number>;
  learned: Record<string, LearnView[]>;
  medals: Medal[];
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
};

/** The 다음 결속 block: its container, and `show(r)` draws its bar at ratio r. */
type BondBlock = { box: Phaser.GameObjects.Container; show: (ratio: number) => void; from: number; to: number };

/** A member's exp row: its parts fade in together, and `show(n)` draws it with n of the exp gone in. */
type ExpRow = { row: Phaser.GameObjects.Container; value: number; show: (gained: number) => void };

/** The secondary button: the same run again, or (nobody can go) the party screen or the care room; `to` null keeps it off. */
type RetryWay = { to: 'Run' | 'Party' | 'Care' | null; label: string; note: string | null; char: string | null };

/** True when run `runId` is a season hunt that no open event leads to at ctx.clock.now() (core/events.ts seasonShut). */
const huntShut = (ctx: GameCtx, runId: string): boolean => seasonShut(ctx.pack, ctx.clock.now()).runs.has(runId);

/** 다시 토벌 for a season hunt whose events have all closed: off, and the note says why. */
const SHUT_RETRY: RetryWay = { to: null, label: '다시 토벌', note: '이벤트 기간이 끝나 다시 토벌할 수 없어요', char: null };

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
  /** Each reveal step's end state, applied by a skip, and the reveal's own tweens and timer. */
  private finals: (() => void)[] = [];
  private revealTweens: Phaser.Tweens.Tween[] = [];
  private wakeTimer: Phaser.Time.TimerEvent | null = null;
  /** What follows the part of the reveal playing now, and whether LearnCall is up (it takes the taps then). */
  private after: (() => void) | null = null;
  private calling = false;

  constructor() { super('Result'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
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
    this.input.enabled = true;
    centerCamera(this);
    const rewards = this.settle(ctx);
    if (!rewards) {
      this.leaving = true;
      wipeTo(this, t, 'Lobby');
      return;
    }
    this.rewards = rewards;
    addVeiledStage(this, t, ctx.pack.runs[rewards.runId].stage ?? 'gym', VEIL);
    if (rewards.won) addEmbers(this, ctx.tuning.battle.embers, hexToInt(mix(col.accent, col.gold, 0.4)));

    // Banner and its slash.
    const title = rewards.won ? '토벌 완료' : '토벌 실패';
    const banner = addText(this, t, 'title', title, col.text).setOrigin(0, 0.5).setPosition(BANNER.x, BANNER.y + BANNER.h / 2);
    const lean = slantOffset(SLASH.h, t.shape.slantDeg);
    const slash = this.add.graphics().fillStyle(hexToInt(rewards.won ? col.accent : col.danger)).fillPoints(vecs([
      { x: SLASH.x, y: SLASH.y + SLASH.h }, { x: SLASH.x + lean, y: SLASH.y }, { x: SLASH.x + SLASH.w + lean, y: SLASH.y }, { x: SLASH.x + SLASH.w, y: SLASH.y + SLASH.h },
    ]), true);
    addText(this, t, 'caption', runTitle(ctx.pack, rewards.runId), col.textDim).setOrigin(0, 1).setPosition(SLASH.x + SLASH.w + lean + sp[5], SLASH.y + SLASH.h);
    this.paintParty(ctx);
    const medals = this.makeMedals();

    // The reward board.
    const members = rewards.party.length, unlocks = rewards.won && rewards.unlocked.length > 0, room = BOARD.bottom - BOARD.y - BOARD.head - BOARD.foot;
    const base = COIN_H + (unlocks ? UNLOCK_H + BOARD.gap : 0) + (rewards.retry.note ? HOT_NOTE_H + BOARD.gap : 0), tallyH = TALLY_H + BOARD.gap;
    // 다음 결속 goes before the tally; either is left out when the exp rows would grow too thin for it.
    const bondH = BOND.h + BOARD.gap, bond = rewards.bond && (room - base - bondH) / members >= EXP_ROWS.min ? rewards.bond : null;
    this.bondShown = bond;
    const fixed = base + (bond ? bondH : 0);
    const tally = rewards.tally && (room - fixed - tallyH) / members >= EXP_ROWS.min ? rewards.tally : null;
    const rowH = Math.min(EXP_ROWS.max, Math.floor((room - fixed - (tally ? tallyH : 0)) / members));
    const boardH = BOARD.head + members * rowH + (tally ? tallyH : 0) + fixed + BOARD.foot;
    const board = new Panel(this, BOARD.x, BOARD.bottom - boardH, BOARD.w, boardH, { variant: 'default', theme: t });
    const c = board.content();
    const capY = BOARD.head - t.text.caption.size - sp[3];
    board.add(addText(this, t, 'caption', '성장', col.textDim).setPosition(c.x, capY));
    if (rewards.forfeit) board.add(addText(this, t, 'caption', '전투 전 포기 · 보상 없음', col.textDim).setOrigin(1, 0).setPosition(c.x + c.w, capY));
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
      // run's story goes on (이야기 계속): that comes first, and the scene waits in 회상 and the care room.
      const playNow = rewards.story === null;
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

    const ctaR = slots(t).cta, sec = slots(t).ctaSecondary;
    this.retry = new Button(this, sec.x, sec.y, { label: rewards.retry.label, variant: 'secondary', disabled: true, theme: t, onTap: () => this.again() }).setName('retry');
    if (rewards.retry.note) board.add(addText(this, t, 'caption', rewards.retry.note, rewards.retry.to === null ? col.textDim : col.danger).setOrigin(0, 0.5).setPosition(c.x, y + HOT_NOTE_H / 2));
    // A won run with a `next` scene goes on to that story (e.g. 무진's join after his rampage); else the lobby (or the event hub).
    this.cta = new Button(this, ctaR.x, ctaR.y, {
      label: this.ctaLabel(), variant: 'primary', disabled: true, theme: t,
      onTap: () => this.onward(),
    }).setName('cta');

    this.reveal({ banner, slash, board, expRows, medals, coinRow, coinNum, bond: bondBlock, unlock });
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
    setRun(this, null);
    void commitProgress(this, after);
    const exp = Object.fromEntries(rs.party.map(id => [id, (after.exp[id] ?? 0) - (before.exp[id] ?? 0)]));
    const dealt = session.dealt;
    const mvp = rs.party.reduce((best, id) => ((dealt[id] ?? 0) > (dealt[best] ?? 0) ? id : best), rs.party[0]);
    const fatigue = Object.fromEntries(rs.party.map(id => [id, {
      gain: fatigueOf(after, id) - fatigueOf(before, id), now: fatigueOf(after, id), hot: isOverheated(after, id, ctx.tuning),
    }]));
    const next = ctx.pack.runs[rs.runId]?.next?.scene;
    // A scene that stands in for content this boot does not have is not offered (standIn.ts).
    const story = rs.status === 'won' && next && playable(ctx.pack, next) && !after.seenScenes.includes(next) ? next : null;
    // 다음 결속: who the run took furthest, past the scenes the unlock card names already.
    const bond = rs.status === 'won' ? bondRise(ctx.pack, before, after, rs.party, ctx.clock.now(), new Set(unlocked.map(e => e.id))) : null;
    return {
      won: rs.status === 'won', runId: rs.runId, exp, currency: after.currency - before.currency,
      unlocked: unlocked.map(e => ({ id: e.id, title: e.title })), party: [...rs.party], mvp, fatigue, story,
      forfeit: rs.status === 'lost' && (rs.fought ?? 0) === 0,
      expBefore: Object.fromEntries(rs.party.map(id => [id, before.exp[id] ?? 0])),
      learned: Object.fromEntries(rs.party.map(id => [id, newlyLearned(id, before, after, ctx.pack, ctx.tuning)])),
      medals: medalsOf(rs, ctx.pack, ctx.tuning), medalPay: Math.floor(ctx.pack.runs[rs.runId].rewards.currency * ctx.tuning.medalBonus),
      tally: rs.tally ?? null, dealt: { ...dealt },
      retry: this.retryWay(ctx, after, rs.runId),
      back: session.back ?? null,
      bond,
    };
  }

  /**
   * Review G-05: 다시 토벌 starts the run with the saved party minus the overheated (core
   * sortieParty). When that leaves nobody, the button goes where the player can fix it: the party
   * screen while another roster member can go, else the care room (his overheated first member).
   * A season hunt no open event leads to any more is not started again (SHUT_RETRY).
   */
  private retryWay(ctx: GameCtx, p: Progress, runId: string): RetryWay {
    if (huntShut(ctx, runId)) return SHUT_RETRY;
    const party = p.party.filter(id => id in ctx.pack.characters);
    const hot = party.filter(id => isOverheated(p, id, ctx.tuning));
    const names = hot.map(id => characterName(ctx.pack, id)).join(' · ');
    if (sortieParty(p, ctx.pack, ctx.tuning).length > 0) {
      return { to: 'Run', label: '다시 토벌', note: hot.length > 0 ? `${names} 과열 — 다음 토벌에서 빠집니다` : null, char: null };
    }
    const others = p.roster.some(id => id in ctx.pack.characters && !isOverheated(p, id, ctx.tuning));
    if (others) return { to: 'Party', label: '편성으로', note: '파티 전원 과열 — 다른 동료로 편성하세요', char: null };
    return { to: 'Care', label: '케어로', note: '전원 과열 — 케어에서 진정시키세요', char: hot[0] ?? null };
  }

  /** A member's row on the board in `r`: face, name, level, exp bar, "+0 EXP", 피로도, and what he learned. */
  private makeExpRow(ctx: GameCtx, board: Panel, id: string, r: Rect): ExpRow {
    const t = this.theme, col = t.colors, sp = t.space, w = this.rewards, row = this.add.container(0, 0), cy = r.y + r.h / 2;
    const f = Math.round(r.h - 24), pick = faceArt(textureResolver(this.textures), id);
    const face = this.add.image(r.x, cy - f / 2, portraitTexture(this, t, 'result-face', f, f, { shape: (fw, fh) => tagPoints(fw, fh, 12), char: id, art: pick?.key ?? null, focusY: pick?.focusY ?? 0 })).setOrigin(0).setScale(1 / BAKE);
    const x = r.x + f + sp[5], right = r.x + r.w, top = cy - r.h * 0.27, low = cy + r.h * 0.3, barW = right - x;
    const name = addText(this, t, 'labelSmall', characterName(ctx.pack, id), col.text).setOrigin(0, 0.5).setPosition(x, top);
    const level = addText(this, t, 'numberSmall', '', col.gold).setOrigin(0, 0.5).setPosition(x + name.width + sp[4], top);
    const num = addText(this, t, 'numberStat', '+0 EXP', col.accent2).setOrigin(1, 0.5).setPosition(right, top);
    const g = this.add.graphics();
    const tired = w.fatigue[id], text = tired ? (tired.hot ? `과열 · 피로 ${tired.now} (+${tired.gain})` : `피로 ${tired.now} (+${tired.gain})`) : '';
    const fatigue = addText(this, t, 'caption', text, tired?.hot ? col.danger : col.textDim).setOrigin(1, 0.5).setPosition(right, low);
    const names = (w.learned[id] ?? []).map(l => l.name).join(' · ');
    const learned = addText(this, t, 'caption', '', col.gold).setOrigin(0, 0.5).setPosition(x, low).setAlpha(0);
    if (names) fitText(learned, `배움 · ${names}`, { w: barW - fatigue.width - sp[4], h: 34 });
    const rule = this.add.graphics().fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha * 2).fillRect(r.x, r.y + r.h - HAIRLINE, r.w, HAIRLINE);
    row.add([face, name, level, num, g, fatigue, learned, rule]);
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
    return { row, value: w.exp[id] ?? 0, show };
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

  /** The run's medals under the party, lit when earned (none for a lost run). */
  private makeMedals(): Phaser.GameObjects.Container[] {
    const t = this.theme, col = t.colors, sp = t.space, w = this.rewards;
    if (!w.won) return [];
    return w.medals.map((m, i) => {
      const g = this.add.graphics(), cy = MEDALS.h / 2, pts = tagPoints(MEDALS.w, MEDALS.h, t.shape.tagCut);
      g.fillStyle(hexToInt(m.earned ? col.gold : col.panelEdge), m.earned ? 1 : 0.6).fillPoints(vecs(pts), true)
        .fillStyle(hexToInt(m.earned ? mix(col.bg, col.gold, 0.16) : col.bg), 1).fillPoints(vecs(insetPolygon(pts, t.shape.edge)), true);
      drawDiamond(g, t, 52, cy, 28, m.earned ? col.gold : col.panelEdge, m.earned);
      drawDiamond(g, t, 52, cy, 14, m.earned ? col.bg : col.panelEdge, m.earned);
      const x = 96, name = addText(this, t, 'labelSmall', m.name, m.earned ? col.text : col.textDim).setOrigin(0, 0.5).setPosition(x, cy - 20);
      const parts: Phaser.GameObjects.GameObject[] = [g, name];
      const note = addText(this, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(x, cy + 20);
      fitText(note, m.text, { w: MEDALS.w - x - sp[3], h: 34 }, 0.8);
      parts.push(note);
      if (m.earned && w.medalPay > 0) parts.push(addText(this, t, 'numberSmall', `+${w.medalPay}`, col.gold).setOrigin(1, 0.5).setPosition(MEDALS.w - sp[4], cy - 20));
      return this.add.container(MEDALS.x + i * (MEDALS.w + MEDALS.gap), MEDALS.y, parts);
    });
  }

  /** The party's panels, leaning like the blade: the MVP in the middle at full height, the others smaller either side. */
  private paintParty(ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, { party, mvp, dealt, won } = this.rewards;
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
        if (won) {
          // The MVP slab on his panel's top edge.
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
   * the currency and the unlock card. Each step also records its end state for a skip.
   */
  private reveal(o: {
    banner: Phaser.GameObjects.Text; slash: Phaser.GameObjects.Graphics; board: Panel; expRows: ExpRow[]; medals: Phaser.GameObjects.Container[];
    coinRow: Phaser.GameObjects.Container; coinNum: Phaser.GameObjects.Text; bond: BondBlock | null; unlock: Phaser.GameObjects.Container | null;
  }): void {
    const t = this.theme, mo = t.motion, sp = t.space;
    let at = 0;
    const step = (targets: Phaser.GameObjects.GameObject[], from: () => void, to: object, m: { ms: number; ease: string }, end: () => void): void => {
      from();
      this.revealTweens.push(this.tweens.add({ targets, ...to, duration: m.ms, ease: m.ease, delay: at }));
      this.finals.push(end);
    };
    const count = (value: number, show: (n: number) => void): void => {
      const c = { n: 0 };
      this.revealTweens.push(this.tweens.add({
        targets: c, n: value, duration: mo.countUp.ms, ease: mo.countUp.ease, delay: at, onUpdate: () => show(Math.round(c.n)), onComplete: () => show(value),
      }));
      this.finals.push(() => show(value));
    };
    // What the second part shows waits unseen.
    const late: Phaser.GameObjects.Container[] = [...o.medals, o.coinRow, ...(o.bond ? [o.bond.box] : []), ...(o.unlock ? [o.unlock] : [])];
    late.forEach(x => x.setAlpha(0));
    const bx = o.banner.x;
    step([o.banner, o.slash], () => { o.banner.setAlpha(0).setX(bx - sp[8]); o.slash.setAlpha(0); }, { alpha: 1 }, mo.bannerSlash,
      () => { o.banner.setAlpha(1).setX(bx); o.slash.setAlpha(1); });
    this.revealTweens.push(this.tweens.add({ targets: o.banner, x: bx, duration: mo.bannerSlash.ms, ease: mo.bannerSlash.ease }));
    at += mo.bannerSlash.ms;
    step([o.board], () => o.board.setAlpha(0), { alpha: 1 }, mo.panelIn, () => o.board.setAlpha(1));
    at += mo.panelIn.ms;
    o.expRows.forEach(r => {
      step([r.row], () => r.row.setAlpha(0), { alpha: 1 }, mo.panelIn, () => r.row.setAlpha(1));
      count(r.value, r.show);
      at += mo.stagger.ms;
    });
    at += mo.countUp.ms;

    this.play(at, () => this.callLearned(() => {
      at = 0;
      o.medals.forEach(m => {
        step([m], () => m.setAlpha(0), { alpha: 1 }, mo.rewardReveal, () => m.setAlpha(1));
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
      if (o.unlock) {
        const u = o.unlock;
        step([u], () => u.setAlpha(0).setScale(t.shape.pressScale), { alpha: 1, scale: 1 }, mo.rewardReveal, () => u.setAlpha(1).setScale(1));
        at += mo.rewardReveal.ms;
      }
      this.play(at, () => this.wake());
    }));
  }

  /** Runs `next` once the part of the reveal just queued has played (`ms`), or a skip has ended it. */
  private play(ms: number, next: () => void): void {
    this.after = next;
    this.wakeTimer = this.time.delayedCall(ms, () => this.endPart());
  }

  /** The part playing is over: every step at its end state, then what follows. */
  private endPart(): void {
    this.wakeTimer?.remove();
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
    this.publish();
  }

  /** True when the unlock card's first scene can be played (a stand-in never is; standIn.ts). */
  private unlockPlayable(): boolean {
    const first = this.rewards.unlocked[0];
    return first !== undefined && playable(getCtx(this).pack, first.id);
  }

  /** 지금 보기 on the unlock card: plays its first scene, which goes back to the lobby (or the event hub) at its end. */
  private playUnlocked(): void {
    const first = this.rewards.unlocked[0], back = this.rewards.back;
    if (!this.revealed || !first || !this.unlockPlayable()) return;
    this.go('Story', { sceneId: first.id, from: back ? 'Event' : 'Lobby', ...carry(back) });
  }

  /**
   * 다시 토벌: the same run again with the saved party; 편성으로 / 케어로 when nobody in it can go.
   * A season hunt whose event closed while this screen was up is not started: the button turns off.
   */
  private again(): void {
    if (this.rewards.retry.to !== null && huntShut(getCtx(this), this.rewards.runId)) {
      this.rewards.retry = SHUT_RETRY;
      this.retry.setDisabled(true);
      this.publish();
      return;
    }
    const { to, char } = this.rewards.retry, back = carry(this.rewards.back);
    if (to === 'Run') this.go('Run', { runId: this.rewards.runId, ...back });
    else if (to === 'Party') this.go('Party', { runId: this.rewards.runId, ...back });
    else if (to === 'Care') this.go('Care', char ? { char } : undefined);
  }

  /** The primary: on to the story the run leads to, else back to the event hub or the lobby. */
  private onward(): void {
    const { story, back } = this.rewards;
    if (story) this.go('Story', { sceneId: story, from: back ? 'Event' : 'Lobby', ...carry(back) });
    else if (back) this.go('Event', hubData(back));
    else this.go('Lobby');
  }

  private ctaLabel(): string {
    return this.rewards.story ? '이야기 계속' : this.rewards.back ? '이벤트로' : '로비로';
  }

  private go(key: 'Lobby' | 'Run' | 'Story' | 'Party' | 'Care' | 'Event', data?: object): void {
    if (this.leaving) return;
    this.leaving = true;
    this.publish();
    wipeTo(this, this.theme, key, data);
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const r = this.rewards;
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    publishState(this, 'result', {
      ready: this.ready && !this.leaving,
      outcome: r.won ? 'won' : 'lost',
      title: r.won ? '토벌 완료' : '토벌 실패',
      runId: r.runId,
      exp: { ...r.exp },
      currency: r.currency,
      levels: Object.fromEntries(r.party.map(id => { const at = (n: number): number => levelView(n, getCtx(this).tuning).level; return [id, [at(r.expBefore[id]), at(r.expBefore[id] + r.exp[id])]]; })),
      learned: Object.fromEntries(r.party.map(id => [id, r.learned[id].map(l => l.id)])),
      medals: r.medals.map(m => ({ id: m.id, earned: m.earned })),
      unlocked: r.unlocked.map(u => u.id),
      fatigue: structuredClone(r.fatigue),
      mvp: r.mvp,
      art: { ...this.partyArt },
      cta: { ...btn(this.cta), label: this.ctaLabel() },
      story: this.rewards.story,
      forfeit: r.forfeit,
      retry: { ...btn(this.retry), label: r.retry.label, to: r.retry.to, note: r.retry.note },
      unlockPlay: this.unlockPlay ? btn(this.unlockPlay) : null,
      bond: this.bondShown ? {
        char: this.bondShown.char, sceneId: this.bondShown.sceneId, title: this.bondShown.title,
        before: this.bondShown.before, after: this.bondShown.after, met: this.bondShown.met, total: this.bondShown.total,
      } : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
