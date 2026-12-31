// Event — the season event hub (spec 2026-12-23-season-events §2.5, D5-D7). Started with
// `{ eventId?, tab? }` (eventRoute.ts EventData): the chosen event, else the lobby banner's (the open
// event closing first, else the latest in its reward days), else the empty state.
//   art       the event's picture fills the left of the screen and fades into the night on the
//             right: its art, else a character's standing over the lounge (its limited characters
//             tried first, core/eventViews.ts eventFaces), else the lounge with the first of them
//             drawn as the stand-in (ui/eventArt.ts). At its foot the season's characters, each
//             with "기간 한정" while he can still only join through the season.
//   info      on the right: the phase chip with the time left (core/events.ts timeLeftText), the
//             title (two lines at most, broken inside a long word when it must, else cut), the
//             event's line and its period in Korean time (with the year when it is not this one).
//   tabs      이야기 (its nodes: kind, title, 완료 / 아직 보지 않았어요 or what a hunt is made of /
//             the first condition it waits on, "기간 한정" on those not seen yet while the event is
//             open, and 보기 / 다시 보기 / 출격 / 다시 토벌 or a lock; the button of a node to play
//             next is lit) and 보상 (each reward: its text, what it gives, the condition it waits on,
//             and 받기 / 받음 / 잠김 / 기간 종료; 모두 받기 while one can still be claimed). Each tab
//             counts what is finished and carries a dot while something waits in it. Rows that do
//             not fit page by drag or wheel (ui/RowPager.ts).
//   cta       the next node to play ("다음 — <title>"), 보상 받기 (the 보상 tab; on it, every
//             reward ready, as 모두 받기) when only rewards wait, or off with the reason.
//   claim     a reward claimed adds its currency and title (core/events.ts claimReward), is saved,
//             counts the wallet up and shows a toast over the CTA ("+1,200", "칭호 「…」을
//             얻었어요"). A player who showed no title gets the first one on his name plate
//             (core/titles.ts titleAfterClaim), and its line says so ("칭호 「…」을 얻어 이름판에 달았어요").
//   top band  the back plate (the lobby), the title, 지난 이벤트 (a list of the other open events and
//             the past ones, each with its period and how much of its story is done: opening one
//             shows the hub for it; off while there is none), the wallet and the menu plate.
//   time      every phase is worked out with ctx.clock.now(), again every config eventRefreshMs and
//             whenever the app comes back to the front; a phase that changed, the shown event's or
//             another's (core/eventHub.ts hubSignature), rebuilds the hub in place, otherwise only
//             the time left (the shown event's, or the coming card's) is written again. The event
//             list, while it is up, is worked out again each time.
// A story opened here and a hunt started here come back here (eventRoute.ts).
import * as Phaser from 'phaser';
import {
  HUB_EMPTY_TEXT, HUB_TABS, HUB_TAB_NAMES, PHASE_NAMES, REWARD_BUTTONS, claimToasts, hubCall, hubEvent, hubEventList, hubListRows, hubSignature, isNextNode,
  nodeButton, nodeLine, rewardGives, rewardLine, tabCounts, type HubCall, type HubTab, type ListRow,
} from '../core/eventHub';
import { EVENT_LIMITED_TEXT, claimAll, claimReward, eventList, eventNodes, eventPhase, rewardViews, timeLeftText, type EventNodeView, type EventPhase, type RewardView } from '../core/events';
import { eventAttention, eventFaces, eventPeriodText, limitedCharacters } from '../core/eventViews';
import { SCENE_KIND_NAMES, characterName } from '../core/labels';
import { shownTitle, titleAfterClaim } from '../core/titles';
import type { EventDef } from '../core/types';
import { isImplemented } from '../startup';
import { addCoverArt } from '../ui/artImage';
import { addFigure } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { SAFE, centerCamera, slots, viewArea, type Rect } from '../ui/layout';
import { drawCheck, drawCoin, drawDot, drawLock, drawMedal } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { ResourceBar } from '../ui/ResourceBar';
import { RowPager } from '../ui/RowPager';
import { HAIRLINE } from '../ui/shapes';
import { addStage } from '../ui/stage';
import { addText, ellipsize, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { showToast, toastBounds, toastLines } from '../ui/Toast';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, getCtx, statsOf, type GameCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { EVENT_PLACE, addPill, eventPick, phaseColor, pillWidth } from './eventLook';
import type { EventData } from './eventRoute';
import { GameMenu } from './GameMenu';
import { publishState } from './hookState';
import { uiBounds } from './uiBounds';

// Layout (world px).
const BACK = { x: 72, y: 16 } as const;
const TITLE = { x: 184, cy: 48 } as const;
/** 지난 이벤트 in the top band, left of the wallet. */
const PAST = { w: 184, h: 64, gap: 16 } as const;
/** The picture covers the view up to `right`; the night rises over it from `fade` on. */
const ART = { fade: 700, right: 1220, top: 150, foot: 760 } as const;
/** A character's standing (no art): its width and where its top and middle stand. */
const STANDING = { w: 1000, top: 60, cx: 560 } as const;
/** The drawn stand-in when there is no picture at all. */
const FIGURE = { x: 90, y: 60, w: 940, h: 1020 } as const;
/** The right column every line and the list stand in. */
const COL = { x: 1168, w: 680 } as const;
/** The info block's top, the gap after it, and how many lines the title may take. */
const INFO = { y: 124, gap: 28, titleLines: 2 } as const;
/** The tabs and 모두 받기, on one row. */
const TAB = { w: 200, h: 64, gap: 12, claimW: 196 } as const;
/** The list's foot (the CTA stands below it) and its rows. */
const LIST = { bottom: 908, gap: 16 } as const;
const ROW = { h: 88, kindW: 100, kindH: 32, textX: 132, btnW: 148, btnH: 60, pad: 20, lock: 28, medal: 14, coin: 16 } as const;
/** A reward row is taller: its text, what it gives and (while locked) the condition it waits on, each on its own line. */
const REWARD_ROW = { h: 112 } as const;
/** A row's lines: the gap under the title, and each caption line's height (caption size x line height). */
const LINES = { gap: 4 } as const;
/** The season's characters at the art's foot. */
const CHARS = { x: 72, y: 972, h: 64, gap: 12 } as const;
/** The empty state's coming-event card height; its words and card stand centred between INFO.y and LIST.bottom. */
const EMPTY = { cardH: 168 } as const;
/** The empty state's line under its heading: with past events to look back on, and without. */
const EMPTY_SUB = { past: '끝난 이벤트의 이야기는 지난 이벤트에서 다시 볼 수 있어요', none: '새 이벤트가 열리면 여기서 알려 드려요' } as const;
/** The event list popup: its left edge and width, its row height and the most rows it shows at once. */
const LIST_MODAL = { x: 400, w: 1120, rowH: 112, rows: 5, btnW: 148, btnH: 64 } as const;
/** The dot's radius, and its inset from a tab's top-right corner. */
const DOT = { r: 9, inset: 10 } as const;
/** Draw order: the picture under the hub's content. */
const DEPTH = { art: -1 } as const;

/** A Phaser rectangle as the checks' plain rect. */
const rectOf = (r: Phaser.Geom.Rectangle): Rect => ({ x: r.x, y: r.y, w: r.width, h: r.height });

/** What an event list row says under its title: the period, then its story done of all ("이야기 1/4"). */
const listSub = (e: ListRow): string => `${e.period} · ${HUB_TAB_NAMES.story} ${e.story.done}/${e.story.total}`;

/** The event hub. */
export class EventScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  /** The event asked for (a past one chosen, or the way back from a story or a hunt). */
  private eventId: string | undefined;
  private tab: HubTab = 'story';
  /** The event shown now, or null (the empty state). */
  private ev: EventDef | null = null;
  private phase: EventPhase = 'closed';
  /** What the hub was built for (core/eventHub.ts hubSignature): a change rebuilds it. */
  private sig = '';
  private art!: Phaser.GameObjects.Container;
  private artKind: 'art' | 'char' | 'none' = 'none';
  /** The character the picture shows (his standing, or his drawn stand-in), or null (the event's art, or no one). */
  private artChar: string | null = null;
  private body!: Phaser.GameObjects.Container;
  private back!: Button;
  private menu!: Button;
  private past!: Button;
  private wallet!: ResourceBar;
  private gameMenu: GameMenu | null = null;
  private listModal: Modal | null = null;
  private listPager: RowPager | null = null;
  private pager: RowPager | null = null;
  /** The list's panel and its height, where the pager is built again for each tab's row height. */
  private list: { panel: Panel; y: number; h: number } | null = null;
  private tabs = new Map<HubTab, Button>();
  private tabDots = new Map<HubTab, Phaser.GameObjects.Graphics>();
  private claimAllButton: Button | null = null;
  private cta: Button | null = null;
  private call: HubCall | null = null;
  private left: Phaser.GameObjects.Text | null = null;
  /** The info block (phase chip, time left, title, line, period), for the checks; null in the empty state. */
  private info: Phaser.GameObjects.Container | null = null;
  /** The coming event the empty state shows on its card, or null. */
  private coming: EventDef | null = null;
  /** The coming card's time left ("시작 D-2", "곧 시작"), written again with the hub's; null without the card. */
  private comingLeft: Phaser.GameObjects.Text | null = null;
  /** The shown event's period in Korean time; null in the empty state. */
  private period: Phaser.GameObjects.Text | null = null;
  /** The rows of the event list while it is up (hubListRows), worked out again with the hub. */
  private listRows: ListRow[] = [];

  constructor() { super('Event'); }

  create(data?: EventData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors;
    screenMusic(this, 'event');
    this.ready = false;
    this.leaving = false;
    this.gameMenu = null;
    this.listModal = null;
    this.listPager = null;
    this.pager = null;
    this.eventId = typeof data?.eventId === 'string' ? data.eventId : undefined;
    this.tab = data?.tab === 'rewards' ? 'rewards' : 'story';
    this.input.enabled = true;
    centerCamera(this);

    // The place behind everything, then the event's picture over it (paintArt), then the night on the right.
    addStage(this, EVENT_PLACE);
    this.art = this.add.container(0, 0).setDepth(DEPTH.art);
    this.body = this.add.container(0, 0);

    // Top band: back plate, title, 지난 이벤트, wallet, menu plate.
    this.back = new Button(this, BACK.x, BACK.y, { label: '뒤로', variant: 'plate', icon: 'back', theme: t, onTap: () => this.go('Lobby') }).setName('back');
    addText(this, t, 'subheading', '이벤트', col.text).setOrigin(0, 0.5).setPosition(TITLE.x, TITLE.cy).setShadow(1, 2, col.ink, 4);
    this.wallet = new ResourceBar(this, { currency: ctx.progress.currency, theme: t });
    const m = slots(t).menu, res = slots(t).resource;
    this.past = new Button(this, res.x - PAST.gap - PAST.w, m.y, {
      label: '지난 이벤트', variant: 'plate', width: PAST.w, height: PAST.h, theme: t, onTap: () => this.openList(),
    }).setName('past');
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, theme: t, onTap: () => this.openMenu(),
    }).setName('menu');

    this.build(true);
    this.watchTime();
    const paint = (): void => this.paintArt();
    this.scale.on('resize', paint);
    this.events.once('shutdown', () => this.scale.off('resize', paint));
    wipeIn(this, t);
  }

  // --- building ------------------------------------------------------------------------------

  /** Builds the hub for the event shown now (or the empty state); `enter` plays the entrance. */
  private build(enter = false): void {
    const ctx = getCtx(this), now = ctx.clock.now();
    this.ev = hubEvent(ctx.pack, now, this.eventId);
    this.phase = this.ev ? eventPhase(this.ev, now) : 'closed';
    this.sig = hubSignature(ctx.pack, now, this.eventId);
    this.body.removeAll(true);
    this.pager = null;
    this.list = null;
    this.tabs = new Map();
    this.tabDots = new Map();
    this.claimAllButton = null;
    this.cta = null;
    this.left = null;
    this.info = null;
    this.coming = null;
    this.comingLeft = null;
    this.period = null;
    this.paintArt();
    const parts = this.ev ? this.buildEvent(ctx, this.ev) : this.buildEmpty(ctx);
    this.past.setDisabled(hubEventList(ctx.pack, now, this.ev?.id ?? null).length === 0);
    if (!enter) {
      this.ready = true;
      this.publish();
      return;
    }
    // Rhythm: the picture fades up, the right column comes in top to bottom, the CTA last.
    const mo = this.theme.motion, sp = this.theme.space;
    this.art.setAlpha(0);
    this.tweens.add({ targets: this.art, alpha: 1, duration: mo.panelIn.ms * 2, ease: mo.panelIn.ease });
    parts.forEach((c, i) => {
      const y = c.y;
      c.setAlpha(0).setY(y + sp[5]);
      this.tweens.add({
        targets: c, alpha: 1, y, duration: mo.panelIn.ms, ease: mo.panelIn.ease, delay: (i + 1) * mo.stagger.ms,
        onComplete: i === parts.length - 1 ? () => { this.ready = true; this.publish(); } : undefined,
      });
    });
    this.publish();
  }

  /** The event's picture over the left of the view, and the night over its right side and its edges. */
  private paintArt(): void {
    const ctx = getCtx(this), t = this.theme, night = hexToInt(t.colors.bg), v = viewArea(this);
    this.art.removeAll(true);
    const ev = this.ev, pick = ev ? eventPick(this, ctx.pack, ev) : { kind: 'none' as const };
    this.artKind = pick.kind;
    this.artChar = null;
    const region = { x: v.x, y: v.y, w: ART.right - v.x, h: v.h };
    if (pick.kind === 'art') this.art.add(addCoverArt(this, { key: pick.key, focusY: 0.35 }, region));
    else if (pick.kind === 'char') {
      const img = this.add.image(STANDING.cx, STANDING.top, pick.key).setOrigin(0.5, 0);
      this.art.add(img.setScale(STANDING.w / img.width));
      this.artChar = pick.char;
    } else {
      const char = ev ? eventFaces(ev, ctx.pack)[0] : undefined;
      if (char) this.art.add(addFigure(this, t, char, FIGURE.x, FIGURE.y, FIGURE.w, FIGURE.h));
      this.artChar = char ?? null;
    }
    const g = this.add.graphics();
    // The night: rising over the picture from ART.fade, whole from ART.right to the view's right edge.
    g.fillGradientStyle(night, night, night, night, 0, 1, 0, 1).fillRect(ART.fade, v.y, ART.right - ART.fade, v.h);
    g.fillStyle(night, 1).fillRect(ART.right, v.y, v.x + v.w - ART.right, v.h);
    // Over the top band and the characters' strip at the foot.
    g.fillGradientStyle(night, night, night, night, 0.82, 0.82, 0, 0).fillRect(v.x, v.y, ART.right - v.x, ART.top - v.y);
    g.fillGradientStyle(night, night, night, night, 0, 0, 0.9, 0.9).fillRect(v.x, ART.foot, ART.right - v.x, v.y + v.h - ART.foot);
    if (pick.kind !== 'art') g.fillStyle(night, 0.35).fillRect(v.x, v.y, ART.right - v.x, v.h);
    this.art.add(g);
  }

  /** The hub for `ev`: the characters' strip, the info block, the tabs and their list, the CTA. Returns the parts in entrance order. */
  private buildEvent(ctx: GameCtx, ev: EventDef): Phaser.GameObjects.Container[] {
    const t = this.theme, col = t.colors, sp = t.space, now = ctx.clock.now();
    const info = this.info = this.add.container(0, 0), parts: Phaser.GameObjects.Container[] = [info];
    this.body.add(info);

    // Phase chip and the time left.
    const chip = addPill(this, t, COL.x, INFO.y, PHASE_NAMES[this.phase], phaseColor(t, this.phase), 'solid', 'labelSmall');
    info.add(chip);
    const chipH = chip.getData('pillH') as number;
    this.left = addText(this, t, 'numberStat', '', this.phase === 'grace' ? col.gold : col.accent).setOrigin(0, 0.5)
      .setPosition(COL.x + pillWidth(chip) + sp[4], INFO.y + chipH / 2);
    info.add(this.left);
    this.writeTimeLeft(now);

    // Title (two lines at most, else cut), the event's line, its period.
    const titleY = INFO.y + chipH + sp[4];
    const line = Math.round(t.text.heading.size * t.text.heading.lineHeight);
    const title = addText(this, t, 'heading', '', col.text).setPosition(COL.x, titleY);
    fitText(title, ev.title, { w: COL.w, h: line * INFO.titleLines }, undefined, { breakWords: true });
    info.add(title);
    let y = titleY + title.displayHeight + sp[3];
    if (ev.text) {
      const text = addText(this, t, 'body', ellipsize(this, t, 'body', ev.text, COL.w), col.text).setPosition(COL.x, y).setAlpha(0.9);
      info.add(text);
      y += text.height + sp[1];
    }
    const period = this.period = addText(this, t, 'caption', eventPeriodText(ev, { now }), col.textDim).setPosition(COL.x, y);
    info.add(period);
    y += period.height + INFO.gap;

    // Tabs, 모두 받기, the list and the CTA.
    const tabs = this.add.container(0, 0);
    this.body.add(tabs);
    parts.push(tabs);
    HUB_TABS.forEach((tab, i) => {
      const b = new Button(this, COL.x + i * (TAB.w + TAB.gap), y, {
        label: HUB_TAB_NAMES[tab], variant: 'secondary', width: TAB.w, height: TAB.h, theme: t, onTap: () => this.setTab(tab),
      }).setName(`tab-${tab}`);
      const dot = this.add.graphics();
      drawDot(dot, t, b.x + TAB.w - DOT.inset, b.y + DOT.inset, DOT.r);
      tabs.add([b, dot]);
      this.tabs.set(tab, b);
      this.tabDots.set(tab, dot);
    });
    // 모두 받기 ends where the rows' buttons end.
    this.claimAllButton = new Button(this, COL.x + COL.w - ROW.pad - TAB.claimW, y, {
      label: '모두 받기', variant: 'secondary', width: TAB.claimW, height: TAB.h, theme: t, onTap: () => this.claim(null),
    }).setName('claim-all');
    tabs.add(this.claimAllButton);
    const listY = y + TAB.h + LIST.gap, listH = LIST.bottom - listY;
    const panel = new Panel(this, COL.x, listY, COL.w, listH, { variant: 'inset', theme: t });
    this.body.add(panel);
    parts.push(panel);
    this.list = { panel, y: listY, h: listH };
    this.makePager();

    const r = slots(t).cta;
    const cta = this.add.container(0, 0);
    this.cta = new Button(this, COL.x, r.y, { label: ' ', variant: 'primary', width: COL.w, height: r.h, theme: t, onTap: () => this.onCall() }).setName('cta');
    cta.add(this.cta);
    this.body.add(cta);
    parts.push(cta);

    const strip = this.charStrip(ctx, ev);
    if (strip) parts.unshift(strip);
    this.refresh();
    return parts;
  }

  /**
   * The list's pager for the tab shown (its rows are as tall as the tab's: REWARD_ROW for 보상),
   * built again in place of the one before. The hub's rows keep their full width when the bar
   * shows: ROW.pad already clears it, and so the buttons line up with 모두 받기.
   */
  private makePager(): void {
    if (!this.list) return;
    this.pager?.destroy();
    const { panel, y, h } = this.list;
    this.pager = new RowPager(this, panel, { x: 0, y: 0, w: COL.w, h }, this.tab === 'story' ? ROW.h : REWARD_ROW.h, {
      theme: this.theme,
      count: () => (this.tab === 'story' ? this.nodes().length : this.rewards().length),
      render: (i, ry) => (this.tab === 'story' ? this.nodeRow(this.nodes(), i, ry) : this.rewardRow(this.rewards(), i, ry)),
      blocked: () => this.listModal !== null || this.gameMenu !== null,
      onScroll: () => this.publish(),
    }, { x: COL.x, y });
  }

  /** The season's characters at the art's foot, each with "기간 한정" (still joining only through the season) or "합류" (joined). */
  private charStrip(ctx: GameCtx, ev: EventDef): Phaser.GameObjects.Container | null {
    const ids = (ev.chars ?? []).filter(c => c in ctx.pack.characters);
    if (ids.length === 0) return null;
    const t = this.theme, col = t.colors, sp = t.space, now = ctx.clock.now();
    const limited = new Set(limitedCharacters(ctx.pack, ctx.progress, now).filter(c => c.state === 'limited').map(c => c.id));
    const strip = this.add.container(0, 0);
    this.body.add(strip);
    let x = CHARS.x;
    for (const id of ids) {
      const joined = ctx.progress.roster.includes(id);
      const tag = limited.has(id) ? { text: EVENT_LIMITED_TEXT, color: col.accent } : joined ? { text: '합류', color: col.accent2 } : null;
      const name = addText(this, t, 'labelSmall', characterName(ctx.pack, id), col.text).setOrigin(0, 0.5);
      const pill = tag ? addPill(this, t, 0, 0, tag.text, tag.color, 'solid') : null;
      const inner = (pill ? pillWidth(pill) + sp[3] : 0) + name.width;
      const w = inner + 2 * sp[5];
      const bg = this.add.graphics().fillStyle(hexToInt(col.bg), 0.78).fillRoundedRect(0, 0, w, CHARS.h, t.radius)
        .lineStyle(t.shape.edge, hexToInt(col.paper), 0.16).strokeRoundedRect(0, 0, w, CHARS.h, t.radius);
      const box = this.add.container(x, CHARS.y, [bg]);
      if (pill) box.add(pill.setPosition(sp[5], (CHARS.h - (pill.getData('pillH') as number)) / 2));
      box.add(name.setPosition(sp[5] + (pill ? pillWidth(pill) + sp[3] : 0), CHARS.h / 2));
      strip.add(box);
      x += w + CHARS.gap;
      if (x > ART.fade) break;
    }
    return strip;
  }

  /** The empty state: no event open or in its reward days. A coming one is shown on a card; the CTA opens 지난 이벤트 when there are past events. */
  private buildEmpty(ctx: GameCtx): Phaser.GameObjects.Container[] {
    const t = this.theme, col = t.colors, sp = t.space, now = ctx.clock.now();
    const box = this.add.container(0, 0);
    this.body.add(box);
    const soon = this.coming = this.comingEvent(ctx);
    const any = hubEventList(ctx.pack, now, null).length > 0;
    const head = addText(this, t, 'subheading', HUB_EMPTY_TEXT, col.text);
    const sub = addText(this, t, 'body', any ? EMPTY_SUB.past : EMPTY_SUB.none, col.textDim, { wrapWidth: COL.w });
    const total = head.height + sp[4] + sub.height + (soon ? sp[7] + EMPTY.cardH : 0);
    head.setPosition(COL.x, Math.round((INFO.y + LIST.bottom - total) / 2));
    sub.setPosition(COL.x, head.y + head.height + sp[4]);
    box.add([head, sub]);
    const parts = [box];
    if (soon) {
      const card = this.add.container(COL.x, sub.y + sub.height + sp[7]);
      const panel = new Panel(this, 0, 0, COL.w, EMPTY.cardH, { variant: 'default', theme: t });
      const c = panel.content();
      const eyebrow = addPill(this, t, c.x, c.y, '다음 이벤트', col.accent2, 'line');
      const when = this.comingLeft = addText(this, t, 'numberStat', timeLeftText(soon, now), col.accent2).setOrigin(1, 0.5).setPosition(c.x + c.w, c.y + (eyebrow.getData('pillH') as number) / 2);
      const title = addText(this, t, 'labelSmall', '', col.text).setPosition(c.x, c.y + (eyebrow.getData('pillH') as number) + sp[4]);
      fitText(title, soon.title, { w: c.w, h: t.text.labelSmall.size * 1.2 }, 1);
      const period = addText(this, t, 'caption', eventPeriodText(soon, { now }), col.textDim).setPosition(c.x, title.y + title.displayHeight + sp[3]);
      panel.add([eyebrow, when, title, period]);
      card.add(panel);
      this.body.add(card);
      parts.push(card);
    }
    // The CTA opens the past events; with none yet there is nothing to offer, so there is none.
    this.call = null;
    if (!any) return parts;
    const r = slots(t).cta, cta = this.add.container(0, 0);
    this.cta = new Button(this, COL.x, r.y, {
      label: '지난 이벤트', variant: 'primary', width: COL.w, height: r.h, theme: t, onTap: () => this.openList(),
    }).setName('cta');
    this.call = { kind: 'none', label: '지난 이벤트' };
    cta.add(this.cta);
    this.body.add(cta);
    parts.push(cta);
    return parts;
  }

  /** The coming event that opens first, or null. */
  private comingEvent(ctx: GameCtx): EventDef | null {
    return eventList(ctx.pack, ctx.clock.now()).soon[0] ?? null;
  }

  // --- the list ------------------------------------------------------------------------------

  private nodes(): EventNodeView[] {
    const ctx = getCtx(this);
    return this.ev ? eventNodes(this.ev, ctx.pack, ctx.progress, ctx.clock.now(), statsOf(ctx)) : [];
  }

  private rewards(): RewardView[] {
    const ctx = getCtx(this);
    return this.ev ? rewardViews(this.ev, ctx.pack, ctx.progress, ctx.clock.now(), statsOf(ctx)) : [];
  }

  /**
   * The parts every row has, `h` high: the hairline under it (not the last), the title (cut to
   * `room`) and under it each line in `lines`, the block centred top to bottom. A line's pieces
   * stand one after another (each cut to what is left of the row's width before the button),
   * after a check mark when the line says something is done.
   */
  private rowBase(
    y: number, h: number, last: boolean, title: string, titleColor: string,
    lines: { parts: { text: string; color: string }[]; done?: boolean }[], room: number,
  ): { items: Phaser.GameObjects.GameObject[]; title: Phaser.GameObjects.Text } {
    const t = this.theme, col = t.colors, sp = t.space;
    const g = this.add.graphics();
    if (!last) g.fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha * 2).fillRect(ROW.pad, y + h - HAIRLINE, COL.w - 2 * ROW.pad, HAIRLINE);
    const titleH = t.text.labelSmall.size, lineH = Math.round(t.text.caption.size * t.text.caption.lineHeight);
    const shown = lines.filter(l => l.parts.some(p => p.text !== ''));
    const top = y + (h - (titleH + shown.length * (LINES.gap + lineH))) / 2;
    const name = addText(this, t, 'labelSmall', title, titleColor).setOrigin(0, 0.5).setPosition(ROW.textX, top + titleH / 2);
    fitText(name, title, { w: room, h: name.height }, 1);
    const items: Phaser.GameObjects.GameObject[] = [g, name];
    const right = COL.w - ROW.pad - ROW.btnW - sp[4];
    shown.forEach((l, k) => {
      const lineY = top + titleH + LINES.gap + k * (LINES.gap + lineH) + lineH / 2;
      let x = ROW.textX;
      if (l.done) {
        const w = sp[4] + sp[1];
        drawCheck(g, t, x, lineY - w * 0.35, w, col.accent2);
        x += w + sp[2];
      }
      for (const part of l.parts.filter(p => p.text !== '')) {
        if (right - x < t.text.caption.size) break;
        const text = addText(this, t, 'caption', part.text, part.color).setOrigin(0, 0.5).setPosition(x, lineY);
        fitText(text, part.text, { w: right - x, h: text.height }, 1);
        items.push(text);
        x += text.displayWidth + sp[3];
      }
    });
    return { items, title: name };
  }

  /**
   * A row `h` high's button at the right; `ready` lights it (a reward to claim, a node to play next).
   * `onTap` as Button's: false (the hub did not take the tap) sounds no tap.
   */
  private rowButton(y: number, h: number, label: string, enabled: boolean, ready: boolean, name: string, onTap: () => boolean): Button {
    const t = this.theme;
    const b = new Button(this, COL.w - ROW.pad - ROW.btnW, y + (h - ROW.btnH) / 2, {
      label, variant: 'secondary', width: ROW.btnW, height: ROW.btnH, theme: t, disabled: !enabled, onTap,
    }).setName(name);
    if (ready) b.setSelected(true);
    return b;
  }

  /**
   * Node row `i`: kind chip, title (+ 기간 한정 while the event is open), second line, and its
   * button (lit for a node to play next), a lock while it is locked, or nothing (a hunt done, once
   * its event is over: no replay then).
   */
  private nodeRow(nodes: EventNodeView[], i: number, y: number): Phaser.GameObjects.GameObject[] {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, n = nodes[i];
    const kindColor = n.type === 'run' ? col.accent : n.kind === SCENE_KIND_NAMES.adult ? col.gold : col.paper;
    const chip = this.add.graphics().lineStyle(t.shape.edge, hexToInt(kindColor), n.state === 'locked' ? 0.5 : 0.9)
      .strokeRoundedRect(ROW.pad, y + (ROW.h - ROW.kindH) / 2, ROW.kindW, ROW.kindH, ROW.kindH / 2);
    const kind = addText(this, t, 'caption', n.kind, kindColor).setOrigin(0.5).setPosition(ROW.pad + ROW.kindW / 2, y + ROW.h / 2)
      .setAlpha(n.state === 'locked' ? 0.6 : 1);
    const action = nodeButton(n);
    // "기간 한정" after the title on what only the open event lets the player play.
    const pill = n.limited && this.phase === 'open' ? addPill(this, t, 0, 0, EVENT_LIMITED_TEXT, col.accent, 'line') : null;
    const room = COL.w - ROW.pad - ROW.btnW - sp[4] - ROW.textX - (pill ? pillWidth(pill) + sp[3] : 0);
    const line = nodeLine(n, n.type === 'run' ? ctx.pack.runs[n.ref] : undefined);
    const tone = line.tone === 'done' ? col.accent2 : col.textDim;
    const base = this.rowBase(y, ROW.h, i === nodes.length - 1, n.title, n.state === 'locked' ? col.textDim : col.text,
      [{ parts: [{ text: line.text, color: tone }], done: line.tone === 'done' }], room);
    const items: Phaser.GameObjects.GameObject[] = [chip, kind, ...base.items];
    if (pill) {
      pill.setPosition(ROW.textX + base.title.displayWidth + sp[3], base.title.y - (pill.getData('pillH') as number) / 2);
      items.push(pill);
    }
    if (action) items.push(this.rowButton(y, ROW.h, action.label, this.canPlay(n), isNextNode(n), `node-${n.id}`, () => this.playNode(n)));
    else if (n.state === 'locked') {
      const g = this.add.graphics();
      drawLock(g, t, COL.w - ROW.pad - ROW.btnW / 2 - ROW.lock / 2, y + (ROW.h - ROW.lock) / 2, ROW.lock, col.textDim);
      items.push(g);
    }
    return items;
  }

  /**
   * Reward row `i`, REWARD_ROW high: its mark (the coin, or a medal for a title), its text, what it
   * gives (after a check once claimed; dim once claimed or past its days), the condition a locked
   * one waits on on a line of its own, and its button (받기 / 받음 / 잠김 / 기간 종료 say the rest).
   */
  private rewardRow(rewards: RewardView[], i: number, y: number): Phaser.GameObjects.GameObject[] {
    const t = this.theme, col = t.colors, sp = t.space, r = rewards[i], h = REWARD_ROW.h;
    const g = this.add.graphics(), cx = ROW.pad + ROW.kindW / 2, cy = y + h / 2, dim = r.state === 'claimed' || r.state === 'expired';
    const markColor = dim ? col.textDim : r.title !== undefined ? col.gold : col.flare;
    if (r.title !== undefined && !(r.currency && r.currency > 0)) drawMedal(g, t, cx, cy, ROW.medal, markColor);
    else drawCoin(g, t, cx, cy, ROW.coin, markColor);
    const b = REWARD_BUTTONS[r.state];
    const room = COL.w - ROW.pad - ROW.btnW - sp[4] - ROW.textX;
    const why = rewardLine(r, this.phase);
    const lines = [
      { parts: [{ text: rewardGives(r), color: dim ? col.textDim : r.state === 'ready' ? col.flare : col.gold }], done: r.state === 'claimed' },
      ...(why ? [{ parts: [{ text: why.text, color: col.textDim }] }] : []),
    ];
    const base = this.rowBase(y, h, i === rewards.length - 1, r.text, dim ? col.textDim : col.text, lines, room);
    const button = this.rowButton(y, h, b.label, b.enabled, r.state === 'ready', `reward-${r.id}`, () => this.claim(r.id));
    return [g, ...base.items, button];
  }

  // --- state ---------------------------------------------------------------------------------

  /** Writes the time left again: the shown event's (the phase chip's neighbour), or the empty state's coming card's. */
  private writeTimeLeft(now: number): void {
    if (this.ev && this.left) this.left.setText(this.phase === 'closed' ? '' : timeLeftText(this.ev, now));
    if (this.coming && this.comingLeft) this.comingLeft.setText(timeLeftText(this.coming, now));
  }

  /** Re-reads progress and time into the tabs, the list, 모두 받기, the dots and the CTA. */
  private refresh(): void {
    const ctx = getCtx(this), t = this.theme, ev = this.ev;
    if (!ev) return;
    const nodes = this.nodes(), rewards = this.rewards(), counts = tabCounts(nodes, rewards);
    const attention = eventAttention(ev, ctx.pack, ctx.progress, ctx.clock.now(), statsOf(ctx));
    for (const [tab, b] of this.tabs) {
      b.setLabel(`${HUB_TAB_NAMES[tab]} ${counts[tab].done}/${counts[tab].total}`).setSelected(tab === this.tab);
      this.tabDots.get(tab)?.setVisible(tab === 'story' ? attention.unseenOpen > 0 : attention.claimable > 0);
    }
    // 모두 받기 while a reward can still be claimed (ready, or waiting on its conditions); hidden once all are claimed or past their days.
    const ready = rewards.some(r => r.state === 'ready'), left = rewards.some(r => r.state === 'ready' || r.state === 'locked');
    this.claimAllButton?.setVisible(this.tab === 'rewards' && left).setDisabled(!ready).setSelected(ready);
    this.pager?.refresh();
    this.call = hubCall(this.phase, nodes, rewards);
    const label = this.call.kind === 'none' ? this.call.label : ellipsize(this, t, 'label', this.call.label, COL.w - 2 * t.space[6] - 3 * t.space[6]);
    this.cta?.setLabel(label).setDisabled(this.call.kind === 'none' || (this.call.kind === 'play' && !this.canPlay(this.call.node)));
    this.wallet.setCurrency(ctx.progress.currency);
  }

  /** Whether the screen a node opens exists in this build. */
  private canPlay(n: EventNodeView): boolean {
    return isImplemented(n.type === 'scene' ? 'Story' : 'Party');
  }

  /**
   * Works out the phases again: a change hubSignature sees (the event shown, any event's phase, the
   * year in Korean time) rebuilds the hub, else the time left is written again and the rows
   * re-read; the event list, while it is up, is worked out again either way.
   */
  private tick(): void {
    if (this.leaving) return;
    const ctx = getCtx(this), now = ctx.clock.now();
    if (hubSignature(ctx.pack, now, this.eventId) !== this.sig) this.build();
    else {
      this.writeTimeLeft(now);
      this.refresh();
    }
    if (this.listPager) {
      this.listRows = hubListRows(ctx.pack, ctx.progress, now, this.ev?.id ?? null);
      this.listPager.refresh();
    }
    this.publish();
  }

  /** The refresh every config eventRefreshMs, and at once when the app comes back to the front. */
  private watchTime(): void {
    const ctx = getCtx(this);
    const timer = this.time.addEvent({ delay: ctx.tuning.eventRefreshMs, loop: true, callback: () => this.tick() });
    const back = (): void => { if (document.visibilityState !== 'hidden') this.tick(); };
    document.addEventListener('visibilitychange', back);
    document.addEventListener('resume', back);
    this.events.once('shutdown', () => {
      timer.remove();
      document.removeEventListener('visibilitychange', back);
      document.removeEventListener('resume', back);
    });
  }

  // --- actions -------------------------------------------------------------------------------

  private busy(): boolean {
    return this.leaving || this.listModal !== null || this.gameMenu !== null;
  }

  /**
   * A tab: shows its list. False (nothing happens, no tap sound) for the tab shown already, or while
   * the hub is leaving or has the list or the menu up (still closing, too: busy()).
   */
  private setTab(tab: HubTab): boolean {
    if (this.busy() || tab === this.tab) return false;
    this.tab = tab;
    this.makePager();
    this.refresh();
    this.publish();
    return true;
  }

  /**
   * The CTA: plays the next node; 보상 받기 shows the rewards, or, on the 보상 tab, takes every reward
   * ready there (as 모두 받기 does). False (nothing happens, no tap sound) when that does nothing
   * (busy(), nothing claimed) or there is no call.
   */
  private onCall(): boolean {
    if (this.busy() || !this.call) return false;
    if (this.call.kind === 'play') return this.playNode(this.call.node);
    if (this.call.kind === 'rewards') return this.tab === 'rewards' ? this.claim(null) : this.setTab('rewards');
    return false;
  }

  /**
   * A node's button: a scene plays in Story, a run opens its party screen; both come back here.
   * False (nothing happens, no tap sound) while the hub is busy() or the node cannot be played.
   */
  private playNode(n: EventNodeView): boolean {
    if (this.busy() || !this.ev || !n.playable || !this.canPlay(n)) return false;
    const back = { from: 'Event' as const, eventId: this.ev.id };
    if (n.type === 'scene') return this.go('Story', { sceneId: n.ref, ...back });
    return this.go('Party', { runId: n.ref, ...back });
  }

  /**
   * Claims reward `id` (null: every ready one), saves, counts the wallet up and shows the toast. A
   * reward that stopped being ready meanwhile (the phase changed) is warned about and the hub
   * refreshed. True when something was claimed; false (no tap sound) when nothing was (busy(), no
   * event, or no reward ready any more).
   */
  private claim(id: string | null): boolean {
    if (this.busy() || !this.ev) return false;
    const ctx = getCtx(this), ev = this.ev, now = ctx.clock.now(), had = ctx.progress.titles ?? [];
    let next = ctx.progress, claimed: string[] = [];
    try {
      if (id === null) ({ progress: next, claimed } = claimAll(ctx.progress, ev, ctx.pack, now, statsOf(ctx)));
      else {
        next = claimReward(ctx.progress, ev, id, ctx.pack, now, statsOf(ctx));
        claimed = [id];
      }
    } catch (e) {
      console.warn('event: the reward could not be claimed', e);
    }
    if (claimed.length > 0) {
      // A first title goes on the player's name plate by itself (titleAfterClaim), and the toast says so.
      next = titleAfterClaim(ctx.progress, next);
      const shown = shownTitle(next) !== shownTitle(ctx.progress) ? shownTitle(next) : null;
      void commitProgress(this, next);
      const lines = claimToasts(ev, claimed, had, shown).map(text => ({ text, coin: /^\+\d/.test(text) }));
      // Over the right column's foot, just above the CTA: clear of the phase chip and the title the player reads.
      const sp = this.theme.space, place = { cx: COL.x + COL.w / 2, within: { x: SAFE.x, w: COL.x + COL.w - SAFE.x }, bottom: slots(this.theme).cta.y - sp[5] };
      if (lines.length > 0) showToast(this, this.theme, lines, ctx.tuning.eventToastMs, place);
      this.time.delayedCall(this.theme.motion.panelIn.ms + ctx.tuning.eventToastMs + this.theme.motion.panelOut.ms, () => this.publish());
    }
    this.tick();
    return claimed.length > 0;
  }

  /**
   * The list of the other open events and the past ones (not the one shown); a row opens the hub for
   * that event. False (nothing happens, no tap sound) while the hub is busy(): leaving, or the list or
   * the menu up or still closing (their fields are cleared only once the exit motion ends).
   */
  private openList(): boolean {
    if (this.busy()) return false;
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, now = ctx.clock.now();
    const list = this.listRows = hubListRows(ctx.pack, ctx.progress, now, this.ev?.id ?? null);
    const line = (k: 'caption' | 'subheading'): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    const head = 2 * sp[6] + line('caption') + sp[2] + line('subheading') + sp[5];
    const shown = Math.max(1, Math.min(LIST_MODAL.rows, list.length));
    const h = head + shown * LIST_MODAL.rowH;
    const rect = { x: LIST_MODAL.x, y: Math.round((SAFE.h - h) / 2), w: LIST_MODAL.w, h };
    const modal = this.listModal = new Modal(this, rect, {
      title: '지난 이벤트', eyebrow: '이벤트 목록', theme: t,
      onClose: () => { this.listModal = null; this.listPager = null; this.listRows = []; this.publish(); },
    });
    modal.closeButton?.setName('list-close');
    const c = modal.contentRect();
    if (list.length === 0) {
      modal.panel.add(addText(this, t, 'body', '지난 이벤트가 아직 없어요', col.textDim).setPosition(c.x, c.y + sp[4]));
    } else {
      const area = { x: c.x, y: c.y, w: c.w, h: shown * LIST_MODAL.rowH };
      this.listPager = new RowPager(this, modal.panel, area, LIST_MODAL.rowH, {
        theme: t, count: () => this.listRows.length,
        render: (i, ry, w) => this.listRow(this.listRows[i], w, ry, i === this.listRows.length - 1),
        onScroll: () => this.publish(),
      }, { x: rect.x + area.x, y: rect.y + area.y });
    }
    this.time.delayedCall(t.motion.panelIn.ms, () => this.publish());
    this.publish();
    return true;
  }

  /**
   * One row of the event list, `w` wide (less the scroll bar's gutter while the list pages): phase
   * pill, title, the period and its story done of all (as the hub's 이야기 tab counts), and a 보기 button.
   */
  private listRow(e: ListRow, w: number, y: number, last: boolean): Phaser.GameObjects.GameObject[] {
    const t = this.theme, col = t.colors, sp = t.space, h = LIST_MODAL.rowH;
    const g = this.add.graphics();
    if (!last) g.fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha * 2).fillRect(0, y + h - HAIRLINE, w, HAIRLINE);
    const pill = addPill(this, t, 0, 0, PHASE_NAMES[e.phase], phaseColor(t, e.phase), e.phase === 'closed' ? 'line' : 'solid');
    pill.setY(y + h * 0.32 - (pill.getData('pillH') as number) / 2);
    const { btnW, btnH } = LIST_MODAL, x0 = pillWidth(pill) + sp[4];
    const title = addText(this, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(x0, y + h * 0.32);
    fitText(title, e.event.title, { w: w - x0 - btnW - sp[5], h: t.text.labelSmall.size * 1.2 }, 1);
    const sub = addText(this, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(0, y + h * 0.7);
    fitText(sub, listSub(e), { w: w - btnW - sp[5], h: sub.height }, 1);
    const b = new Button(this, w - btnW, y + (h - btnH) / 2, {
      label: '보기', variant: 'secondary', width: btnW, height: btnH, theme: t, onTap: () => this.showEvent(e.event.id),
    }).setName(`list-${e.event.id}`);
    return [g, pill, title, sub, b];
  }

  /** Shows the hub for event `id` (from the list). False (nothing happens, no tap sound) while the hub is leaving. */
  private showEvent(id: string): boolean {
    if (this.leaving) return false;
    this.listModal?.close();
    return this.go('Event', { eventId: id, tab: 'story' });
  }

  /**
   * The menu popup (settings, help). False (nothing happens, the plate sounds no tap) while the hub is
   * busy(): leaving, or the list or the menu up or still closing.
   */
  private openMenu(): boolean {
    if (this.busy()) return false;
    this.gameMenu = new GameMenu(this, this.theme, { onChange: () => this.publish(), onClose: () => { this.gameMenu = null; this.publish(); } });
    this.publish();
    return true;
  }

  /** Wipes to `key` (closing the list and the menu); false (nothing happens) when the hub is leaving already. */
  private go(key: 'Lobby' | 'Story' | 'Party' | 'Event', data?: object): boolean {
    if (this.leaving) return false;
    this.leaving = true;
    this.listModal?.close();
    this.gameMenu?.close();
    this.publish();
    wipeTo(this, this.theme, key, data);
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const ctx = getCtx(this), now = ctx.clock.now(), ev = this.ev;
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    const buttons = new Map<string, Button>();
    const walk = (list: readonly Phaser.GameObjects.GameObject[]): void => {
      for (const o of list) {
        if (o instanceof Button) buttons.set(o.name, o);
        else if (o instanceof Phaser.GameObjects.Container) walk(o.list);
      }
    };
    walk(this.body.list);
    if (this.listModal) walk(this.listModal.list);
    const rowBtn = (name: string): { rect: Rect; enabled: boolean; label: string; lit: boolean } | null => {
      const b = buttons.get(name);
      return b ? { ...btn(b), label: b.labelText, lit: b.selected } : null;
    };
    const nodes = ev ? this.nodes() : [], rewards = ev ? this.rewards() : [];
    const attention = ev ? eventAttention(ev, ctx.pack, ctx.progress, now, statsOf(ctx)) : { unseenOpen: 0, claimable: 0 };
    publishState(this, 'event', {
      ready: this.ready && !this.leaving,
      eventId: ev?.id ?? null,
      phase: ev ? this.phase : null,
      title: ev?.title ?? null,
      period: this.period?.text ?? null,
      left: this.left?.text ?? null,
      empty: ev === null,
      emptyText: ev === null ? HUB_EMPTY_TEXT : null,
      coming: this.coming ? { id: this.coming.id, title: this.coming.title, left: this.comingLeft?.text ?? '' } : null,
      art: this.artKind,
      artChar: this.artChar,
      tab: this.tab,
      tabs: Object.fromEntries([...this.tabs].map(([k, b]) => [k, { ...btn(b), label: rowBtn(`tab-${k}`)?.label ?? '', dot: this.tabDots.get(k)?.visible ?? false }])),
      attention,
      nodes: nodes.map(n => ({
        id: n.id, type: n.type, ref: n.ref, kind: n.kind, title: n.title, state: n.state, limited: n.limited, playable: n.playable,
        line: nodeLine(n).text, button: rowBtn(`node-${n.id}`),
      })),
      rewards: rewards.map(r => ({
        id: r.id, text: r.text, state: r.state, currency: r.currency ?? null, title: r.title ?? null,
        gives: rewardGives(r), line: rewardLine(r, this.phase)?.text ?? null, button: rowBtn(`reward-${r.id}`),
      })),
      claimAll: this.claimAllButton?.visible ? btn(this.claimAllButton) : null,
      scroll: this.pager ? { first: this.pager.first, fit: this.pager.fit, total: this.tab === 'story' ? nodes.length : rewards.length } : null,
      cta: this.cta ? { ...btn(this.cta), label: this.call?.label ?? '', kind: this.call?.kind ?? 'none' } : null,
      toast: toastLines(this),
      toastRect: toastBounds(this),
      info: this.info ? rectOf(this.info.getBounds()) : null,
      list: this.listModal ? {
        rows: (this.listPager ? this.listRows.slice(this.listPager.first, this.listPager.first + this.listPager.fit) : [])
          .map(e => ({ id: e.event.id, title: e.event.title, phase: e.phase, sub: listSub(e), open: rowBtn(`list-${e.event.id}`) })),
        total: this.listRows.length,
        close: this.listModal.closeButton ? btn(this.listModal.closeButton) : null,
      } : null,
      targets: { back: this.back.bounds(), past: btn(this.past), menu: btn(this.menu), wallet: this.wallet.bounds() },
      modal: this.listModal ? 'list' : this.gameMenu ? 'menu' : null,
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
