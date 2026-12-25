// The lobby's 이야기 popup: every node of the current chapter, one row each — its number, a kind
// chip, its title, a status line (what it does, 완료, or the first missing condition) and, when
// it can be played, an action button on the right (a lock mark when it cannot). The row of the
// next node on the main path carries the ember marker. The lobby decides what each action does
// (some lead to scenes later tasks build: those come disabled as "준비 중").
import type * as Phaser from 'phaser';
import type { NodeView } from '../core/chapter';
import { formatCondition } from '../core/labels';
import { doneStandInText } from '../core/standIn';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { SAFE, type Rect } from '../ui/layout';
import { drawLock } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { HAIRLINE } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** Height of one node row (world px); a long chapter's rows shrink to ROW_MIN so the popup stays on the screen. */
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

/** What a row's button does. */
export type NodeAction = { label: string; enabled: boolean; run: () => void };

/** What the list shows and does. */
export type ChapterListOptions = {
  theme: Theme;
  /** e.g. "CHAPTER 01". */
  eyebrow: string;
  /** The chapter title, e.g. "제1장". */
  title: string;
  /** The nodes now; called again on refresh(). */
  nodes: () => NodeView[];
  /** The id of the next main-path node (the ember marker), or null. */
  nextId: () => string | null;
  /** A row's button, or null for a locked node (it gets a lock mark). */
  actionFor: (n: NodeView) => NodeAction | null;
  /** The status line of an open node (what it does), e.g. "호감도 +5". */
  openText: (n: NodeView) => string;
  onClose: () => void;
};

/** The chapter node list popup. */
export class ChapterList {
  readonly modal: Modal;
  /** Each row's action button by node id (for the checks). */
  readonly actions = new Map<string, Button>();

  private readonly scene: Phaser.Scene;
  private readonly opts: ChapterListOptions;
  private readonly rows: Phaser.GameObjects.Container;
  /** This chapter's row height. */
  private readonly rowH: number;

  /** Opens the popup, sized to the chapter's node count and centred on the screen, `space[6]` clear of its top and bottom. */
  constructor(scene: Phaser.Scene, opts: ChapterListOptions) {
    this.scene = scene;
    this.opts = opts;
    const t = opts.theme, sp = t.space;
    const line = (k: 'numberSmall' | 'subheading'): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    const head = 2 * sp[6] + line('numberSmall') + sp[2] + line('subheading') + sp[5];
    const n = Math.max(1, opts.nodes().length);
    this.rowH = Math.max(ROW_MIN, Math.min(ROW_H, Math.floor((SAFE.h - 2 * sp[6] - head) / n)));
    const h = head + n * this.rowH;
    const rect: Rect = { x: LIST_X, y: Math.round((SAFE.h - h) / 2), w: LIST_W, h };
    this.modal = new Modal(scene, rect, { title: opts.title, eyebrow: opts.eyebrow, theme: t, onClose: opts.onClose });
    this.modal.closeButton?.setName('chapter-close');
    this.rows = scene.add.container(0, 0);
    this.modal.panel.add(this.rows);
    this.refresh();
  }

  /** Rebuilds every row from `nodes()` (after a care tap, states can change). */
  refresh(): void {
    const t = this.opts.theme, col = t.colors, sp = t.space, s = this.scene, rowH = this.rowH;
    this.rows.removeAll(true);
    this.actions.clear();
    const b = this.modal.contentRect();
    const next = this.opts.nextId();
    this.opts.nodes().forEach((n, i) => {
      const y = b.y + i * rowH, cy = y + rowH / 2;
      const g = s.add.graphics();
      if (i > 0) g.lineStyle(HAIRLINE, hexToInt(col.panelEdge)).lineBetween(b.x, y + HAIRLINE / 2, b.x + b.w, y + HAIRLINE / 2);
      const isNext = n.id === next;
      if (isNext) g.fillStyle(hexToInt(col.accent)).fillRect(b.x - sp[5], y + sp[5], sp[1], rowH - 2 * sp[5]);
      const no = addText(s, t, 'numberStat', String(i + 1).padStart(2, '0'), isNext ? col.accent : n.state === 'done' ? col.textDim : col.text)
        .setOrigin(0, 0.5).setPosition(b.x, cy);
      // Kind chip: a 2px-edged box with the kind in caption type.
      g.lineStyle(t.shape.edge, hexToInt(col.panelEdge)).strokeRect(b.x + COL_KIND, cy - sp[6] / 2 - sp[1], KIND_W, sp[6] + 2 * sp[1]);
      const kind = addText(s, t, 'caption', n.kind, col.textDim).setOrigin(0.5).setPosition(b.x + COL_KIND + KIND_W / 2, cy);
      const title = addText(s, t, 'labelSmall', n.title, n.state === 'locked' ? col.textDim : col.text)
        .setPosition(b.x + COL_TITLE, cy - t.text.labelSmall.size + sp[1]);
      const status = this.status(n);
      const st = addText(s, t, 'caption', status.text, status.color).setPosition(b.x + COL_TITLE + (status.dot ? sp[5] : 0), cy + sp[2]);
      if (status.dot) g.fillStyle(hexToInt(status.dot)).fillRect(b.x + COL_TITLE, st.y + (st.height - sp[3]) / 2, sp[3], sp[3]);
      this.rows.add([g, no, kind, title, st]);

      const action = this.opts.actionFor(n);
      if (action) {
        const btn = new Button(s, b.x + b.w - ACTION.w, cy - ACTION.h / 2, {
          label: action.label, variant: 'secondary', width: ACTION.w, height: ACTION.h, disabled: !action.enabled, theme: t, onTap: action.run,
        });
        btn.setName(`node-${n.id}`);
        this.rows.add(btn);
        this.actions.set(n.id, btn);
      } else {
        const lock = s.add.graphics();
        drawLock(lock, t, b.x + b.w - sp[7], cy - sp[5], sp[7] - sp[2], col.textDim);
        this.rows.add(lock);
      }
    });
  }

  private status(n: NodeView): { text: string; color: string; dot?: string } {
    const col = this.opts.theme.colors;
    // A done scene that stands in this boot keeps 완료 and says when its replay opens (standIn.ts).
    if (n.state === 'done') return { text: doneStandInText(n.conditions) ?? '완료', color: col.accent2 };
    if (n.state === 'open') return { text: this.opts.openText(n), color: col.textDim };
    const missing = n.conditions.filter(c => !c.met);
    // State and lines share conditionMet, so a locked node lists at least one; never index an empty list.
    if (missing.length === 0) return { text: '잠김', color: col.textDim, dot: col.danger };
    const more = missing.length > 1 ? ` 외 ${missing.length - 1}개` : '';
    return { text: `${formatCondition(missing[0])}${more}`, color: col.text, dot: col.danger };
  }
}
