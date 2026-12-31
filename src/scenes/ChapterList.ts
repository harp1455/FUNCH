// The lobby's 이야기 popup: once a second chapter has opened, a tab for each chapter from the first
// to the lobby's (spec 2026-12-26-chapter-advance-design §4; secondary Buttons, the one shown
// selected), opening on the lobby's, under the title of the chapter shown (no number over it then:
// the tabs name the chapters); under them, how far the chapter shown has come (본편, and
// 결속 장면 when it has any, each done of all: §1); then every node of that chapter, one row each —
// its number, a kind chip, its title, a status line (what it does, 완료, or the first missing
// condition) and, when it can be played, an action button on the right (a lock mark when it
// cannot). A done hunt's status reads its record after 완료 ("완료 · 클리어 3회 · 최고 9라운드",
// 통합 할 일 15) with a small star per medal of the hunt after it, filled for one ever earned
// (ui/marks.ts drawStar, the medals' mark). The rows that do not fit page by drag or wheel (ui/RowPager.ts, as the event list
// does), and the list opens with the next node in view (with none, the first row that can still be
// played for the first time, so a 결속 장면 waiting on a later page shows); a chapter with no node
// yet says its story is still to come, in the middle of the room the rows would take. The row of
// the next node on the main path carries the ember marker. The lobby
// decides what each action does (some lead to scenes later tasks build: those come disabled as
// "준비 중"); an earlier chapter's rows play and replay as the lobby's own.
import type * as Phaser from 'phaser';
import type { ChapterCounts, NodeView } from '../core/chapter';
import { formatCondition } from '../core/labels';
import { doneStandInText } from '../core/standIn';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { SAFE, type Rect } from '../ui/layout';
import { drawLock, drawStar } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { RowPager } from '../ui/RowPager';
import { HAIRLINE } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** Height of one node row (world px); a long chapter's rows shrink to ROW_MIN so the popup stays on the screen, then page. */
const ROW_H = 100;
const ROW_MIN = 76;
/** Popup left edge and width (§3.1 grid: columns 1.5-10.5, centred). */
const LIST_X = 300;
const LIST_W = 1320;
/** Row columns, from the row's left edge: number, kind chip, title. */
const COL_KIND = 80;
const KIND_W = 104;
const COL_TITLE = 216;
/** The row action button. */
const ACTION = { w: 200, h: 72 } as const;
/** A done hunt's medal stars after its status: each star's radius, the gap between two, the gap after the status text. */
const STARS = { r: 10, gap: 8, lead: 16 } as const;
/** The counts line under the title: the gap between its two counts (world px). */
const COUNTS = { gap: 48 } as const;
/** The chapter tabs (as the event hub's): each tab's size and the gap between two. */
const TAB = { w: 200, h: 64, gap: 12 } as const;
/** What the list says for a chapter with no node yet. */
export const CHAPTER_SOON = '다음 이야기는 준비 중이에요';

/** What a row's button does. */
export type NodeAction = {
  label: string; enabled: boolean;
  /** The row's tap; false when it did nothing (the lobby is leaving already): the button then sounds no tap. */
  run: () => void | boolean;
  /** A done row's button that is still owed (a won 전담 의뢰's 뒤 이야기): the list opens on it like an open row (focus). */
  due?: boolean;
};

/**
 * A done hunt's record on its row (core/records.ts): its words after 완료 (null before a win this
 * build counted) and, per medal of the hunt in medal order, whether it was ever earned.
 */
export type NodeRecord = { text: string | null; stars: boolean[] };

/** One chapter the list can show: its id, its title ("제1장") and its eyebrow ("CHAPTER 01", shown over the title only while there are no tabs). */
export type ChapterTab = { id: string; title: string; eyebrow: string };

/** What the list shows and does. */
export type ChapterListOptions = {
  theme: Theme;
  /**
   * The chapters it can show, from the pack's first to the lobby's in pack order (core
   * chapterTabs); a tab each only when there are two or more.
   */
  chapters: readonly ChapterTab[];
  /** The id of the chapter it opens on (the lobby's). */
  current: string;
  /** A chapter's nodes now; called again on refresh() and on a tab change. */
  nodes: (chapterId: string) => NodeView[];
  /** The id of a chapter's next main-path node (the ember marker), or null. */
  nextId: (chapterId: string) => string | null;
  /** How far a chapter has come (core chapterCounts); called again on refresh(). */
  counts: (chapterId: string) => ChapterCounts;
  /** A row's button, or null for a locked node (it gets a lock mark). */
  actionFor: (n: NodeView) => NodeAction | null;
  /** The status line of an open node (what it does), e.g. "호감도 +5". */
  openText: (n: NodeView) => string;
  /** A done node's record (a hunt's), or null for none: its words go after 완료, its stars after them. */
  recordFor?: (n: NodeView) => NodeRecord | null;
  onClose: () => void;
  /** Called after the list changed by itself (a tab, a page) or came to rest after its entrance: the lobby publishes again. */
  onChange?: () => void;
};

/** What the lobby publishes of the list (window.game.state.lobby.chapterList). */
export type ChapterListView = {
  /** The counts under the title as shown now (none for a chapter with no node). */
  counts: string[];
  /** The chapter shown. */
  chapter: string;
  /** The tabs by chapter id ({} with one chapter): where each is, whether it takes a tap, whether it is the one shown. */
  tabs: Record<string, { rect: Rect; enabled: boolean; selected: boolean; label: string }>;
  /** The status line of each row in view by node id, and its medal stars (filled: ever earned; [] for none). */
  rows: Record<string, { status: string; stars: boolean[] }>;
  /** The rows in view: the first one's index, how many fit, and how many there are. */
  scroll: { first: number; fit: number; total: number };
  /** The line shown in place of rows for a chapter with no node, else null. */
  empty: string | null;
  /** The scroll bar while the rows page, in world px, else null. */
  bar: Rect | null;
  /** False while the panel slides in, true once it has come to rest (Modal.OPENED): from then on the rects are final. */
  settled: boolean;
};

/** The chapter node list popup. */
export class ChapterList {
  readonly modal: Modal;
  /** Whether the panel has come to rest after its entrance (view().settled). */
  private settled = false;

  private readonly scene: Phaser.Scene;
  private readonly opts: ChapterListOptions;
  /** The counts line (rebuilt on refresh). */
  private readonly head: Phaser.GameObjects.Container;
  /** This list's row height. */
  private readonly rowH: number;
  /** The counts line's height (one caption line and the gap under it): the rows start below it. */
  private readonly countsH: number;
  /** The popup's rect (world px). */
  private readonly rect: Rect;
  /** Where the rows stand, in the panel's coordinates. */
  private readonly area: Rect;
  private readonly pager: RowPager;
  private readonly tabs = new Map<string, Button>();
  /** The line in place of the rows for a chapter with no node. */
  private readonly emptyLine: Phaser.GameObjects.Text;
  /** Each built row's action button by node id; actions lists those in view. */
  private readonly built = new Map<string, Button>();
  /** Each built row's status line and stars by node id (view().rows lists those in view). */
  private readonly statuses = new Map<string, { status: string; stars: boolean[] }>();
  /** The chapter shown and its nodes as last read. */
  private chapter: string;
  private shown: NodeView[] = [];
  private nextId: string | null = null;
  /** The counts as last shown ('본편 3 / 7', then '결속 장면 1 / 2' when there are any). */
  private shownCounts: string[] = [];

  /**
   * Opens the popup on chapter `opts.current`, as tall as the longest chapter's rows need (a list
   * that would not fit pages instead) and centred on the screen, `space[6]` clear of its top and bottom.
   */
  constructor(scene: Phaser.Scene, opts: ChapterListOptions) {
    this.scene = scene;
    this.opts = opts;
    const t = opts.theme, sp = t.space;
    const tabbed = opts.chapters.length >= 2;
    this.chapter = opts.chapters.some((c) => c.id === opts.current) ? opts.current : opts.chapters.at(-1)?.id ?? opts.current;
    const line = (k: 'numberSmall' | 'subheading'): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    this.countsH = Math.round(t.text.caption.size * t.text.caption.lineHeight) + sp[4];
    const tabsH = tabbed ? TAB.h + sp[5] : 0;
    // The eyebrow (the chapter's number) over the title only with no tabs: with them, the tabs and the title name the chapter.
    const eyebrowH = tabbed ? 0 : line('numberSmall') + sp[2];
    const head = 2 * sp[6] + eyebrowH + line('subheading') + sp[5] + tabsH + this.countsH;
    const room = SAFE.h - 2 * sp[6] - head;
    const n = Math.max(1, ...opts.chapters.map((c) => opts.nodes(c.id).length), opts.nodes(this.chapter).length);
    // Every row on one page while they fit at ROW_MIN; past that, ROW_MIN rows that page.
    const pages = n * ROW_MIN > room;
    this.rowH = pages ? ROW_MIN : Math.max(ROW_MIN, Math.min(ROW_H, Math.floor(room / n)));
    const fit = pages ? Math.max(1, Math.floor(room / ROW_MIN)) : n;
    const h = head + fit * this.rowH;
    const rect: Rect = this.rect = { x: LIST_X, y: Math.round((SAFE.h - h) / 2), w: LIST_W, h };
    const tab = opts.chapters.find((c) => c.id === this.chapter);
    this.modal = new Modal(scene, rect, { title: tab?.title ?? this.chapter, eyebrow: tabbed ? '' : tab?.eyebrow ?? '', theme: t, onClose: opts.onClose });
    this.modal.closeButton?.setName('chapter-close');
    // Where the tabs and rows are is read once the panel has come to rest.
    this.modal.once(Modal.OPENED, () => { this.settled = true; opts.onChange?.(); });
    const top = this.modal.contentRect();
    if (tabbed) {
      opts.chapters.forEach((c, i) => {
        const b = new Button(scene, top.x + i * (TAB.w + TAB.gap), top.y, {
          label: c.title, variant: 'secondary', width: TAB.w, height: TAB.h, theme: t, onTap: () => this.show(c.id),
        }).setName(`chapter-tab-${c.id}`);
        this.modal.panel.add(b);
        this.tabs.set(c.id, b);
      });
    }
    this.head = scene.add.container(0, 0);
    this.modal.panel.add(this.head);
    const rowsTop = top.y + tabsH + this.countsH;
    this.area = { x: top.x, y: rowsTop, w: top.w, h: fit * this.rowH };
    // In the middle of the room the counts and rows take, as wide as the panel's content.
    const soonRoom: Rect = { x: top.x, y: top.y + tabsH, w: top.w, h: this.countsH + this.area.h };
    this.emptyLine = addText(scene, t, 'body', CHAPTER_SOON, t.colors.textDim).setOrigin(0.5).setPosition(soonRoom.x + soonRoom.w / 2, soonRoom.y + soonRoom.h / 2).setVisible(false);
    this.modal.panel.add(this.emptyLine);
    this.pager = new RowPager(scene, this.modal.panel, this.area, this.rowH, {
      theme: t, count: () => this.shown.length,
      render: (i, y, w) => this.row(i, y, w),
      blocked: () => this.modal.closing,
      onScroll: () => opts.onChange?.(),
    }, { x: rect.x + this.area.x, y: rect.y + this.area.y });
    this.refresh();
    this.pager.reveal(this.focus());
  }

  /** The counts under the title as shown now: 본편, then 결속 장면 when the chapter has any. */
  countTexts(): string[] {
    return [...this.shownCounts];
  }

  /** The action buttons of the rows in view, by node id (for the checks). */
  get actions(): Map<string, Button> {
    const inView = this.inView();
    return new Map([...this.built].filter(([id]) => inView.has(id)));
  }

  /** The ids of the nodes whose rows are in view. */
  private inView(): Set<string> {
    return new Set(this.shown.slice(this.pager.first, this.pager.first + this.pager.fit).map((n) => n.id));
  }

  /** What the lobby publishes of the list. */
  view(): ChapterListView {
    const bar = this.pager.barRect();
    return {
      counts: this.countTexts(),
      chapter: this.chapter,
      tabs: Object.fromEntries([...this.tabs].map(([id, b]) => [id, { rect: b.bounds(), enabled: !b.disabled, selected: id === this.chapter, label: b.labelText }])),
      rows: Object.fromEntries([...this.statuses].filter(([id]) => this.inView().has(id)).map(([id, s]) => [id, { status: s.status, stars: [...s.stars] }])),
      scroll: { first: this.pager.first, fit: this.pager.fit, total: this.shown.length },
      empty: this.emptyLine.visible ? this.emptyLine.text : null,
      bar: bar ? { x: this.rect.x + this.area.x + bar.x, y: this.rect.y + this.area.y + bar.y, w: bar.w, h: bar.h } : null,
      settled: this.settled,
    };
  }

  /** Rebuilds the counts and the rows in view from `counts()` and `nodes()` (after a care tap, states can change). */
  refresh(): void {
    const t = this.opts.theme, col = t.colors, s = this.scene, id = this.chapter;
    this.shown = this.opts.nodes(id);
    this.nextId = this.opts.nextId(id);
    this.head.removeAll(true);
    // 본편 d / n and 결속 장면 d / n: two captions side by side, not one joined line; none for a chapter with no node.
    const c = this.opts.counts(id);
    this.shownCounts = c.main.total + c.bond.total === 0 ? [] : [`본편 ${c.main.done} / ${c.main.total}`, ...(c.bond.total > 0 ? [`결속 장면 ${c.bond.done} / ${c.bond.total}`] : [])];
    let x = this.area.x;
    for (const text of this.shownCounts) {
      const label = addText(s, t, 'caption', text, col.textDim).setPosition(x, this.area.y - this.countsH);
      this.head.add(label);
      x += label.width + COUNTS.gap;
    }
    this.emptyLine.setVisible(this.shown.length === 0);
    for (const [tid, b] of this.tabs) b.setSelected(tid === id);
    this.built.clear();
    this.statuses.clear();
    this.pager.refresh();
  }

  /**
   * Shows chapter `id` (a tab): its title over the list, its counts and its rows from the next node
   * (focus()). False (nothing happens, the tab sounds no tap) for the chapter shown already or while
   * the list closes.
   */
  private show(id: string): boolean {
    if (id === this.chapter || this.modal.closing) return false;
    const tab = this.opts.chapters.find((c) => c.id === id);
    this.chapter = id;
    if (tab) this.modal.setTitle(tab.title);
    this.pager.first = 0;
    this.refresh();
    this.pager.reveal(this.focus());
    this.opts.onChange?.();
    return true;
  }

  /**
   * The row the list opens with in view: the next node's; with none (the main path done or waiting),
   * the first scene or run not done yet whose button takes a tap (a 결속 장면 not seen yet, say; a
   * care row stays open for good and is no such thing), or done with a button still owed
   * (NodeAction `due`: a won 전담 의뢰's 뒤 이야기); else -1 (the top).
   */
  private focus(): number {
    const next = this.shown.findIndex((n) => n.id === this.nextId);
    if (next >= 0) return next;
    return this.shown.findIndex((n) => {
      if (n.type !== 'scene' && n.type !== 'run') return false;
      const a = this.opts.actionFor(n);
      return a?.enabled === true && (n.state === 'open' || a.due === true);
    });
  }

  /** Row `i` of the chapter shown, its top at `y` in the pager, `w` wide (less the scroll bar's gutter while the rows page). */
  private row(i: number, y: number, w: number): Phaser.GameObjects.GameObject[] {
    const t = this.opts.theme, col = t.colors, sp = t.space, s = this.scene, rowH = this.rowH, n = this.shown[i];
    const cy = y + rowH / 2;
    const g = s.add.graphics();
    if (y > 0) g.lineStyle(HAIRLINE, hexToInt(col.panelEdge)).lineBetween(0, y + HAIRLINE / 2, w, y + HAIRLINE / 2);
    const isNext = n.id === this.nextId;
    if (isNext) g.fillStyle(hexToInt(col.accent)).fillRect(-sp[5], y + sp[5], sp[1], rowH - 2 * sp[5]);
    const no = addText(s, t, 'numberStat', String(i + 1).padStart(2, '0'), isNext ? col.accent : n.state === 'done' ? col.textDim : col.text)
      .setOrigin(0, 0.5).setPosition(0, cy);
    // Kind chip: a 2px-edged box with the kind in caption type.
    g.lineStyle(t.shape.edge, hexToInt(col.panelEdge)).strokeRect(COL_KIND, cy - sp[6] / 2 - sp[1], KIND_W, sp[6] + 2 * sp[1]);
    const kind = addText(s, t, 'caption', n.kind, col.textDim).setOrigin(0.5).setPosition(COL_KIND + KIND_W / 2, cy);
    const title = addText(s, t, 'labelSmall', n.title, n.state === 'locked' ? col.textDim : col.text)
      .setPosition(COL_TITLE, cy - t.text.labelSmall.size + sp[1]);
    const status = this.status(n);
    const st = addText(s, t, 'caption', status.text, status.color).setPosition(COL_TITLE + (status.dot ? sp[5] : 0), cy + sp[2]);
    if (status.dot) g.fillStyle(hexToInt(status.dot)).fillRect(COL_TITLE, st.y + (st.height - sp[3]) / 2, sp[3], sp[3]);
    // A done hunt's medals after its status: a filled gold star for one ever earned, an outline for the rest.
    const stars = status.stars ?? [];
    stars.forEach((lit, k) => {
      const sx = st.x + st.width + STARS.lead + STARS.r + k * (2 * STARS.r + STARS.gap);
      drawStar(g, t, sx, st.y + st.height / 2, STARS.r, lit ? col.gold : col.textDim, lit);
    });
    this.statuses.set(n.id, { status: status.text, stars });
    const out: Phaser.GameObjects.GameObject[] = [g, no, kind, title, st];
    const action = this.opts.actionFor(n);
    if (action) {
      const btn = new Button(s, w - ACTION.w, cy - ACTION.h / 2, {
        label: action.label, variant: 'secondary', width: ACTION.w, height: ACTION.h, disabled: !action.enabled, theme: t, onTap: action.run,
      });
      btn.setName(`node-${n.id}`);
      out.push(btn);
      this.built.set(n.id, btn);
    } else {
      const lock = s.add.graphics();
      drawLock(lock, t, w - sp[7], cy - sp[5], sp[7] - sp[2], col.textDim);
      out.push(lock);
    }
    return out;
  }

  private status(n: NodeView): { text: string; color: string; dot?: string; stars?: boolean[] } {
    const col = this.opts.theme.colors;
    // A done scene that stands in this boot keeps 완료 and says when its replay opens (standIn.ts).
    const standIn = n.state === 'done' ? doneStandInText(n.conditions) : null;
    if (standIn !== null) return { text: standIn, color: col.accent2 };
    // A done hunt says its record after 완료, and its medals' stars follow.
    if (n.state === 'done') {
      const rec = this.opts.recordFor?.(n) ?? null;
      return { text: rec?.text ? `완료 · ${rec.text}` : '완료', color: col.accent2, stars: rec?.stars };
    }
    if (n.state === 'open') return { text: this.opts.openText(n), color: col.textDim };
    const missing = n.conditions.filter(c => !c.met);
    // State and lines share conditionMet, so a locked node lists at least one; never index an empty list.
    if (missing.length === 0) return { text: '잠김', color: col.textDim, dot: col.danger };
    const more = missing.length > 1 ? ` 외 ${missing.length - 1}개` : '';
    return { text: `${formatCondition(missing[0])}${more}`, color: col.text, dot: col.danger };
  }
}
