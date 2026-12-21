// Result — 결과 (docs/ui/ui-direction.md §3.10). Eye path: the banner → the reward board top to
// bottom → the unlock card (largest, last) → 로비로.
//   settle    on arrival the finished run is settled once by core finishRun — a won run pays the
//             run's exp to every member, its currency, and records its quest (completesQuest); a
//             lost run (a lost battle or 토벌 포기) pays floor(exp × loseExpRatio) only, a run given
//             up before its first battle nothing ("전투 전 포기 · 보상 없음" on the board) — and the
//             new progress is committed (saved) at once; the run in progress is cleared, so
//             nothing is paid twice. What it paid is read off the two progresses.
//   banner    "토벌 완료" (ember slash) or "토벌 실패" (blood slash).
//   party     the members side by side, the one who dealt the most damage in the run in the
//             middle and larger: each one's standing (head to knees) when it is loaded, the others
//             a shade darker than the MVP; else placeholder busts.
//   board     ① exp per member ("+60 EXP") with the 피로도 the run left on him ("피로 +36 · 64",
//             blood "과열" once it reached overheatAt; spec 2026-12-21-lobby-care-overheat §2),
//             ② currency, ③ the unlock card when the rewards just
//             unlocked a scene (NEW + "새 장면 해금 — 카이 · 1단계"); no unlock step for a lost run.
//   buttons   다시 토벌 (Secondary: the same run again with the saved party) and 로비로 (Primary).
//             When nobody in the saved party can go (every one overheated) the secondary is
//             편성으로 (the party screen for this run) while another member can, else 케어로 (the
//             care room); a note at the board's foot names who the overheat keeps out (review G-05).
//   rhythm    bannerSlash → exp rows (stagger + countUp) → currency countUp → unlock card
//             rewardReveal → the buttons wake. A tap after skipGuard jumps to the end state.
// Opened with no finished run (a dev address) it goes to the lobby.
import * as Phaser from 'phaser';
import { fatigueOf, isOverheated, sortieParty } from '../core/care';
import { galleryEntries, newlyUnlocked } from '../core/gallery';
import { characterName } from '../core/labels';
import type { Progress } from '../core/progress';
import { finishRun } from '../core/run';
import { effectiveStats } from '../core/stats';
import { portraitKey, textureResolver } from '../ui/art';
import { addCoverArt } from '../ui/artImage';
import { addBackdrop, drawBust } from '../ui/backdrop';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, slots, type Rect } from '../ui/layout';
import { addNewTag } from '../ui/marks';
import { Panel } from '../ui/Panel';
import { HAIRLINE, slantOffset } from '../ui/shapes';
import { addText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, getCtx, type GameCtx } from './ctx';
import { publishState } from './hookState';
import { getRun, setRun } from './runSession';
import { uiBounds } from './uiBounds';

// §3.10 layout (world px).
const BANNER = { x: 72, y: 72, w: 900, h: 120 } as const;
const SLASH = { x: 72, y: 196, w: 560, h: 8 } as const;
const ART = { x: 72, y: 240, w: 1000, h: 640 } as const;
/** The other members stand at this fraction of the centre figure's height. */
const SIDE_SCALE = 0.75;
/** The multiply tint on the members beside the MVP, so the MVP reads first. */
const SIDE_TINT = 0xa8a8a8;
const BOARD = { x: 1128, y: 144, w: 720, h: 752 } as const;
const EXP_ROWS = { y: 220, h: 64 } as const;
const COIN_ROW = { y: 572, h: 96 } as const;
const UNLOCK = { x: 1152, y: 700, w: 672, h: 120 } as const;
/** The overheat note's centre line, under the unlock card. */
const HOT_NOTE_Y = 858;
const NEW_TAG = { w: 88, h: 34 } as const;

/** What the run paid, read off the progress before and after. */
type Rewards = {
  won: boolean; runId: string; exp: Record<string, number>; currency: number; unlocked: { id: string; title: string }[]; party: string[]; mvp: string;
  /** Per member: the 피로도 the run added, where it stands now, and whether he is overheated. */
  fatigue: Record<string, { gain: number; now: number; hot: boolean }>;
  /** The run's `next` story scene when the run was won and that scene is unseen: the CTA plays it. */
  story: string | null;
  /** True for a run given up before its first battle: it paid nothing (core finishRun). */
  forfeit: boolean;
  /** Where the secondary button goes, its label, and the note on who the overheat keeps out. */
  retry: RetryWay;
};

/** The secondary button: the same run again, or (nobody can go) the party screen or the care room. */
type RetryWay = { to: 'Run' | 'Party' | 'Care'; label: string; note: string | null; char: string | null };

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
  /** Each reveal step's end state, applied by a skip, and the reveal's own tweens and timer. */
  private finals: (() => void)[] = [];
  private revealTweens: Phaser.Tweens.Tween[] = [];
  private wakeTimer: Phaser.Time.TimerEvent | null = null;

  constructor() { super('Result'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    this.ready = false;
    this.leaving = false;
    this.revealed = false;
    this.finals = [];
    this.revealTweens = [];
    this.wakeTimer = null;
    this.input.enabled = true;
    centerCamera(this);
    const rewards = this.settle(ctx);
    if (!rewards) {
      this.leaving = true;
      wipeTo(this, t, 'Lobby');
      return;
    }
    this.rewards = rewards;
    addBackdrop(this, t);

    // Banner and its slash.
    const title = rewards.won ? '토벌 완료' : '토벌 실패';
    const banner = addText(this, t, 'title', title, col.text).setOrigin(0, 0.5).setPosition(BANNER.x, BANNER.y + BANNER.h / 2);
    const lean = slantOffset(SLASH.h, t.shape.slantDeg);
    const slash = this.add.graphics().fillStyle(hexToInt(rewards.won ? col.accent : col.danger)).fillPoints(vecs([
      { x: SLASH.x, y: SLASH.y + SLASH.h }, { x: SLASH.x + lean, y: SLASH.y }, { x: SLASH.x + SLASH.w + lean, y: SLASH.y }, { x: SLASH.x + SLASH.w, y: SLASH.y + SLASH.h },
    ]), true);
    this.paintParty(ctx);

    // The reward board.
    const board = new Panel(this, BOARD.x, BOARD.y, BOARD.w, BOARD.h, { variant: 'default', theme: t });
    const c = board.content();
    board.add(addText(this, t, 'caption', '경험치', col.textDim).setPosition(c.x, EXP_ROWS.y - BOARD.y - t.text.caption.size - sp[2]));
    if (rewards.forfeit) {
      board.add(addText(this, t, 'caption', '전투 전 포기 · 보상 없음', col.textDim).setOrigin(1, 0).setPosition(c.x + c.w, EXP_ROWS.y - BOARD.y - t.text.caption.size - sp[2]));
    }
    const expRows = rewards.party.map((id, i) => {
      const y = EXP_ROWS.y - BOARD.y + i * EXP_ROWS.h + EXP_ROWS.h / 2;
      const row = this.add.container(0, 0);
      const name = addText(this, t, 'labelSmall', characterName(ctx.pack, id), col.text).setOrigin(0, 0.5).setPosition(c.x, y);
      const num = addText(this, t, 'numberStat', '+0 EXP', col.accent2).setOrigin(1, 0.5).setPosition(c.x + c.w, y);
      const rule = this.add.graphics().fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha * 2).fillRect(c.x, y + EXP_ROWS.h / 2, c.w, HAIRLINE);
      const f = rewards.fatigue[id];
      const tired = addText(this, t, 'caption', f ? (f.hot ? `과열 · 피로 +${f.gain}` : `피로 +${f.gain} · ${f.now}`) : '', f?.hot ? col.danger : col.textDim)
        .setOrigin(0, 0.5).setPosition(c.x + 200, y);
      row.add([name, tired, num, rule]);
      board.add(row);
      return { row, num, value: rewards.exp[id] ?? 0 };
    });
    const coinY = COIN_ROW.y - BOARD.y + COIN_ROW.h / 2;
    const coinRow = this.add.container(0, 0);
    const coinLabel = addText(this, t, 'caption', '재화', col.textDim).setOrigin(0, 0.5).setPosition(c.x, coinY);
    const r = sp[3], cx = c.x + c.w - r;
    const coin = this.add.graphics().fillStyle(hexToInt(col.gold)).fillPoints(vecs([
      { x: cx, y: coinY - r }, { x: cx + r, y: coinY }, { x: cx, y: coinY + r }, { x: cx - r, y: coinY },
    ]), true);
    const coinNum = addText(this, t, 'numberLarge', '+0', col.gold).setOrigin(1, 0.5).setPosition(cx - r - sp[3], coinY);
    coinRow.add([coinLabel, coin, coinNum]);
    board.add(coinRow);

    let unlock: Phaser.GameObjects.Container | null = null;
    if (rewards.won && rewards.unlocked.length > 0) {
      unlock = this.add.container(UNLOCK.x, UNLOCK.y);
      const ug = this.add.graphics();
      ug.fillStyle(hexToInt(col.gold)).fillRect(0, 0, UNLOCK.w, UNLOCK.h);
      ug.fillStyle(hexToInt(col.bg)).fillRect(t.shape.edge, t.shape.edge, UNLOCK.w - 2 * t.shape.edge, UNLOCK.h - 2 * t.shape.edge);
      const tag = addNewTag(this, t, { x: sp[5], y: sp[5], w: NEW_TAG.w, h: NEW_TAG.h });
      const more = rewards.unlocked.length > 1 ? ` 외 ${rewards.unlocked.length - 1}개` : '';
      const text = addText(this, t, 'labelSmall', `새 장면 해금 — ${rewards.unlocked[0].title}${more}`, col.text)
        .setOrigin(0, 0.5).setPosition(sp[5], UNLOCK.h - sp[5] - t.text.labelSmall.size / 2);
      unlock.add([ug, tag, text]);
    }

    const ctaR = slots(t).cta, sec = slots(t).ctaSecondary;
    this.retry = new Button(this, sec.x, sec.y, { label: rewards.retry.label, variant: 'secondary', disabled: true, theme: t, onTap: () => this.again() }).setName('retry');
    if (rewards.retry.note) board.add(addText(this, t, 'caption', rewards.retry.note, col.danger).setOrigin(0, 0.5).setPosition(c.x, HOT_NOTE_Y - BOARD.y));
    // A won run with a `next` scene goes on to that story (e.g. 무진's join after his rampage); else the lobby.
    const story = rewards.story;
    this.cta = new Button(this, ctaR.x, ctaR.y, {
      label: this.ctaLabel(), variant: 'primary', disabled: true, theme: t,
      onTap: () => (story ? this.go('Story', { sceneId: story, from: 'Lobby' }) : this.go('Lobby')),
    }).setName('cta');

    this.reveal({ banner, slash, board, expRows, coinRow, coinNum, unlock });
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
    const unlocked = newlyUnlocked(galleryEntries(ctx.pack, before, stats(before)), galleryEntries(ctx.pack, after, stats(after)));
    setRun(this, null);
    void commitProgress(this, after);
    const exp = Object.fromEntries(rs.party.map(id => [id, (after.exp[id] ?? 0) - (before.exp[id] ?? 0)]));
    const dealt = session.dealt;
    const mvp = rs.party.reduce((best, id) => ((dealt[id] ?? 0) > (dealt[best] ?? 0) ? id : best), rs.party[0]);
    const fatigue = Object.fromEntries(rs.party.map(id => [id, {
      gain: fatigueOf(after, id) - fatigueOf(before, id), now: fatigueOf(after, id), hot: isOverheated(after, id, ctx.tuning),
    }]));
    const next = ctx.pack.runs[rs.runId]?.next?.scene;
    const story = rs.status === 'won' && next && ctx.pack.scenes[next] && !after.seenScenes.includes(next) ? next : null;
    return {
      won: rs.status === 'won', runId: rs.runId, exp, currency: after.currency - before.currency,
      unlocked: unlocked.map(e => ({ id: e.id, title: e.title })), party: [...rs.party], mvp, fatigue, story,
      forfeit: rs.status === 'lost' && (rs.fought ?? 0) === 0,
      retry: this.retryWay(ctx, after),
    };
  }

  /**
   * Review G-05: 다시 토벌 starts the run with the saved party minus the overheated (core
   * sortieParty). When that leaves nobody, the button goes where the player can fix it: the party
   * screen while another roster member can go, else the care room (his overheated first member).
   */
  private retryWay(ctx: GameCtx, p: Progress): RetryWay {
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

  /** The party art slot: the MVP in the middle at full height, the others smaller either side. */
  private paintParty(ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, { party, mvp } = this.rewards;
    const others = party.filter(id => id !== mvp);
    // Alternate the others left and right of the centre figure, nearest first.
    const lineup: string[] = [mvp];
    others.forEach((id, i) => (i % 2 === 0 ? lineup.unshift(id) : lineup.push(id)));
    const fullW = ART.h * 0.56, sideW = fullW * SIDE_SCALE;
    const totalW = fullW + (lineup.length - 1) * sideW;
    const step = lineup.length > 1 ? Math.min(sideW, (ART.w - fullW) / (lineup.length - 1)) : 0;
    let x = ART.x + (ART.w - Math.min(ART.w, totalW)) / 2;
    const g = this.add.graphics();
    const labels: Phaser.GameObjects.Text[] = [];
    // Draw the side figures first, the MVP last (in front).
    const placed = lineup.map(id => {
      const big = id === mvp, w = big ? fullW : sideW, h = big ? ART.h : ART.h * SIDE_SCALE;
      const r = { x, y: ART.y + ART.h - h, w, h };
      x += big ? Math.min(fullW, step + (fullW - sideW)) : step;
      return { id, big, r };
    });
    const art = textureResolver(this.textures);
    this.partyArt = {};
    for (const p of [...placed.filter(q => !q.big), ...placed.filter(q => q.big)]) {
      const key = art(portraitKey(p.id));
      this.partyArt[p.id] = key;
      if (key) {
        const img = addCoverArt(this, { key, focusY: 0 }, p.r);
        if (!p.big) img.setTint(SIDE_TINT);
      } else drawBust(g, p.r, mix(col.bg, col.panelEdge, p.big ? 0.45 : 0.28));
    }
    // The names over every figure.
    for (const p of placed) {
      labels.push(addText(this, t, p.big ? 'label' : 'caption', characterName(ctx.pack, p.id), p.big ? col.text : col.textDim)
        .setOrigin(0.5, 1).setPosition(p.r.x + p.r.w / 2, ART.y + ART.h - sp[3]));
    }
  }

  /** The reveal sequence; each step also records its end state for a skip. */
  private reveal(o: {
    banner: Phaser.GameObjects.Text; slash: Phaser.GameObjects.Graphics; board: Panel;
    expRows: { row: Phaser.GameObjects.Container; num: Phaser.GameObjects.Text; value: number }[];
    coinRow: Phaser.GameObjects.Container; coinNum: Phaser.GameObjects.Text; unlock: Phaser.GameObjects.Container | null;
  }): void {
    const t = this.theme, mo = t.motion, sp = t.space;
    let at = 0;
    const step = (targets: Phaser.GameObjects.GameObject[], from: () => void, to: object, m: { ms: number; ease: string }, end: () => void): void => {
      from();
      this.revealTweens.push(this.tweens.add({ targets, ...to, duration: m.ms, ease: m.ease, delay: at }));
      this.finals.push(end);
    };
    const count = (text: Phaser.GameObjects.Text, value: number, fmt: (n: number) => string): void => {
      const c = { n: 0 };
      this.revealTweens.push(this.tweens.add({
        targets: c, n: value, duration: mo.countUp.ms, ease: mo.countUp.ease, delay: at,
        onUpdate: () => text.setText(fmt(Math.round(c.n))),
      }));
      this.finals.push(() => text.setText(fmt(value)));
    };
    const bx = o.banner.x;
    step([o.banner, o.slash], () => { o.banner.setAlpha(0).setX(bx - sp[8]); o.slash.setAlpha(0); }, { alpha: 1 }, mo.bannerSlash,
      () => { o.banner.setAlpha(1).setX(bx); o.slash.setAlpha(1); });
    this.revealTweens.push(this.tweens.add({ targets: o.banner, x: bx, duration: mo.bannerSlash.ms, ease: mo.bannerSlash.ease }));
    at += mo.bannerSlash.ms;
    step([o.board], () => o.board.setAlpha(0), { alpha: 1 }, mo.panelIn, () => o.board.setAlpha(1));
    at += mo.panelIn.ms;
    o.expRows.forEach(r => {
      step([r.row], () => r.row.setAlpha(0), { alpha: 1 }, mo.panelIn, () => r.row.setAlpha(1));
      count(r.num, r.value, n => `+${formatNumber(n)} EXP`);
      at += mo.stagger.ms;
    });
    at += mo.countUp.ms;
    step([o.coinRow], () => o.coinRow.setAlpha(0), { alpha: 1 }, mo.panelIn, () => o.coinRow.setAlpha(1));
    count(o.coinNum, this.rewards.currency, n => `+${formatNumber(n)}`);
    at += mo.countUp.ms;
    if (o.unlock) {
      const u = o.unlock;
      step([u], () => u.setAlpha(0).setScale(t.shape.pressScale), { alpha: 1, scale: 1 }, mo.rewardReveal, () => u.setAlpha(1).setScale(1));
      at += mo.rewardReveal.ms;
    }
    this.wakeTimer = this.time.delayedCall(at, () => this.wake());
  }

  /** Jumps every reveal step to its end and wakes the buttons. */
  private skip(): void {
    for (const tw of this.revealTweens) tw.stop();
    this.wakeTimer?.remove();
    for (const f of this.finals) f();
    this.wake();
  }

  private wake(): void {
    if (this.revealed) return;
    this.revealed = true;
    this.ready = true;
    this.cta.setDisabled(false);
    this.retry.setDisabled(false);
    this.publish();
  }

  /** 다시 토벌: the same run again with the saved party; 편성으로 / 케어로 when nobody in it can go. */
  private again(): void {
    const { to, char } = this.rewards.retry;
    if (to === 'Run') this.go('Run', { runId: this.rewards.runId });
    else if (to === 'Party') this.go('Party', { runId: this.rewards.runId });
    else this.go('Care', char ? { char } : undefined);
  }

  private ctaLabel(): string {
    return this.rewards.story ? '이야기 계속' : '로비로';
  }

  private go(key: 'Lobby' | 'Run' | 'Story' | 'Party' | 'Care', data?: object): void {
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
      unlocked: r.unlocked.map(u => u.id),
      fatigue: structuredClone(r.fatigue),
      mvp: r.mvp,
      art: { ...this.partyArt },
      cta: { ...btn(this.cta), label: this.ctaLabel() },
      story: this.rewards.story,
      forfeit: r.forfeit,
      retry: { ...btn(this.retry), label: r.retry.label, to: r.retry.to, note: r.retry.note },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
