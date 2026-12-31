// Backlog: the scrolling list of lines already read (docs/ui/ui-direction.md §3.11), opened from
// the DialogueBox's 로그 control. The caller passes the lines it has shown; each entry is the
// speaker in gold `labelSmall` and the text in `body`, oldest first, opened scrolled to the
// newest. Wheel or drag scrolls. A dark scrim over the whole view blocks the screen beneath.
// close() plays panelOut and only then calls onClose; an open() during that motion cancels it
// (the reopened backlog stays up, and that close never reports), so a screen that pauses while
// the backlog is open resumes exactly once, when it has really gone. Its 닫기 tapped again during
// that motion does nothing and sounds no tap.
// Scrolling moves whole entries in and out of the list window (no masks), so it draws the same
// on the WebGL and Canvas renderers.
import * as Phaser from 'phaser';
import type { ScriptLine } from '../core/types';
import { Button } from './Button';
import { hexToInt } from './color';
import { slots, viewArea, type Rect } from './layout';
import { Panel } from './Panel';
import { HAIRLINE } from './shapes';
import { addText } from './text';
import type { Theme } from './theme';

/** The backlog's own labels, in one place for the localisation table to replace. */
export const BACKLOG_LABELS = { title: '로그', close: '닫기' } as const;

type Entry = { objs: Phaser.GameObjects.Text[]; top: number; height: number };

/**
 * The backlog overlay. Make one per story screen; open() it with the lines shown so far.
 *
 * @example
 * const log = new Backlog(this, theme);
 * box.onBacklog = () => log.open(this.seenLines);
 */
export class Backlog extends Phaser.GameObjects.Container {
  /**
   * Called once the backlog has closed: after its panelOut motion, and not at all when open()
   * comes again before that motion ends.
   */
  onClose?: () => void;

  private readonly theme: Theme;
  private readonly rect: Rect;
  private readonly scrim: Phaser.GameObjects.Graphics;
  private readonly blocker: Phaser.GameObjects.Zone;
  private readonly sheet: Phaser.GameObjects.Container;
  private readonly rows: Phaser.GameObjects.Container;
  private readonly closeButton: Button;
  private readonly win: Rect;
  private entries: Entry[] = [];
  private contentH = 0;
  private scroll = 0;
  private dragY: number | null = null;
  private openNow = false;

  /** Makes the (closed) backlog and adds it to the scene. */
  constructor(scene: Phaser.Scene, theme: Theme) {
    super(scene, 0, 0);
    this.theme = theme;
    this.rect = slots(theme).backlog;
    const r = this.rect, sp = theme.space, col = theme.colors;

    this.scrim = scene.add.graphics();
    this.blocker = scene.add.zone(0, 0, 1, 1).setOrigin(0).setInteractive();
    this.blocker.on('pointerdown', (p: Phaser.Input.Pointer) => { this.dragY = p.y; });
    this.blocker.on('pointerup', () => { this.dragY = null; });
    this.blocker.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.dragY === null || !p.isDown) return;
      this.scrollBy(this.dragY - p.y);
      this.dragY = p.y;
    });

    const panel = new Panel(scene, 0, 0, r.w, r.h, { variant: 'default', theme });
    const c = panel.content();
    const title = addText(scene, theme, 'subheading', BACKLOG_LABELS.title, col.text).setPosition(c.x, c.y);
    // 닫기 tapped again while the backlog slides out (closed already) does nothing: false, no tap sound.
    const close = this.closeButton = new Button(scene, r.w - c.x - theme.sizes.ghostW, c.y, {
      label: BACKLOG_LABELS.close, variant: 'ghost', theme, onTap: () => {
        if (!this.openNow) return false;
        this.close();
        return true;
      },
    }).setName('backlog-close');
    const headerBottom = c.y + theme.text.subheading.size * theme.text.subheading.lineHeight + sp[4];
    const rule = scene.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(c.x, headerBottom, c.w, HAIRLINE);
    this.win = { x: c.x, y: headerBottom + sp[5], w: c.w, h: r.h - c.y - (headerBottom + sp[5]) };
    this.rows = scene.add.container(0, 0);
    this.sheet = scene.add.container(r.x, r.y, [panel, title, rule, this.rows, close]);

    this.add([this.scrim, this.blocker, this.sheet]);
    this.setVisible(false);
    this.blocker.input!.enabled = false;
    scene.add.existing(this);
    const wheel = (_p: unknown, _over: unknown, _dx: number, dy: number): void => { if (this.openNow) this.scrollBy(dy); };
    scene.input.on('wheel', wheel);
    this.once('destroy', () => { scene.input.off('wheel', wheel); scene.tweens.killTweensOf([this.scrim, this.sheet]); });
  }

  /** True while the backlog is showing. */
  get isOpen(): boolean { return this.openNow; }

  /**
   * Shows `lines` (oldest first), scrolled to the newest, with a panelIn entrance. Opening
   * while a close is still playing cancels that close (it neither hides this nor calls onClose).
   */
  open(lines: readonly ScriptLine[]): this {
    this.scene.tweens.killTweensOf([this.scrim, this.sheet]);
    this.clearEntries();
    const t = this.theme, col = t.colors, sp = t.space;
    let y = 0;
    for (const line of lines) {
      const objs: Phaser.GameObjects.Text[] = [];
      const top = y;
      if (line.speaker) {
        const n = addText(this.scene, t, 'labelSmall', line.speaker, col.gold);
        objs.push(n.setData('dy', y - top));
        y += n.height + sp[2];
      }
      const body = addText(this.scene, t, 'body', line.text, line.speaker ? col.text : col.textDim, { wrapWidth: this.win.w });
      objs.push(body.setData('dy', y - top));
      y += body.height;
      this.entries.push({ objs, top, height: y - top });
      this.rows.add(objs);
      y += sp[5];
    }
    this.contentH = Math.max(0, y - sp[5]);
    this.scroll = Math.max(0, this.contentH - this.win.h);
    this.layout();

    const v = viewArea(this.scene);
    this.scrim.clear().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRect(v.x, v.y, v.w, v.h);
    this.blocker.setPosition(v.x, v.y).setSize(v.w, v.h); // resizes its hit area too
    this.blocker.input!.enabled = true;
    this.openNow = true;
    this.setVisible(true);
    const m = t.motion.panelIn;
    this.scrim.setAlpha(0);
    this.sheet.setAlpha(0).setY(this.rect.y + sp[5]);
    this.scene.tweens.add({ targets: this.scrim, alpha: 1, duration: m.ms, ease: m.ease });
    this.scene.tweens.add({ targets: this.sheet, alpha: 1, y: this.rect.y, duration: m.ms, ease: m.ease });
    return this;
  }

  /** Hides the backlog (panelOut), then calls onClose — unless open() comes first. */
  close(): this {
    if (!this.openNow) return this;
    this.openNow = false;
    this.blocker.input!.enabled = false;
    this.dragY = null;
    const m = this.theme.motion.panelOut;
    this.scene.tweens.killTweensOf([this.scrim, this.sheet]);
    this.scene.tweens.add({
      targets: [this.scrim, this.sheet], alpha: 0, duration: m.ms, ease: m.ease,
      onComplete: () => {
        if (this.openNow) return; // reopened meanwhile: open() owns the backlog now
        this.setVisible(false);
        this.clearEntries();
        this.onClose?.();
      },
    });
    return this;
  }

  /** Scrolls the list by `dy` world px (positive = toward newer lines), clamped to the content. */
  scrollBy(dy: number): this {
    this.scroll = Math.max(0, Math.min(Math.max(0, this.contentH - this.win.h), this.scroll + dy));
    this.layout();
    return this;
  }

  /** The world rect of the backlog panel (for checks). */
  bounds(): Rect {
    return { ...this.rect };
  }

  /** The 닫기 control's world touch rect with the panel at rest (for checks that tap it). */
  closeBounds(): Rect {
    const b = this.closeButton.bounds();
    return { ...b, y: b.y + this.rect.y - this.sheet.y };
  }

  /** How many lines the open backlog holds (0 when closed). */
  get lineCount(): number { return this.entries.length; }

  /** Places the entries for the current scroll; only entries wholly inside the window show. */
  private layout(): void {
    for (const e of this.entries) {
      const y = this.win.y + e.top - this.scroll;
      const inside = y >= this.win.y && y + e.height <= this.win.y + this.win.h;
      for (const o of e.objs) o.setPosition(this.win.x, y + (o.getData('dy') as number)).setVisible(inside);
    }
  }

  private clearEntries(): void {
    for (const e of this.entries) for (const o of e.objs) o.destroy();
    this.entries = [];
    this.contentH = 0;
  }
}
