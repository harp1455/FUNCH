// The card Boot shows when it has something to ask or to say before the first screen: the 19+
// question (adultGate.ts) and the first launch's content download (firstDownload.ts). One centred
// panel on the navy page: a title, a paragraph, optionally a dimmer second paragraph and a progress
// bar with its line, and up to two buttons at the foot (the main one on the right). It is rebuilt
// for every state, since its height follows its words. A rebuilt card takes no taps for the theme's
// panelIn time, so the second tap of a double tap never lands on the next state's button (받기 and
// 그만 받기, 처음으로 and 예 sit in the same place); such a tap does nothing and sounds no tap.
import type * as Phaser from 'phaser';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { SAFE, type Rect } from '../ui/layout';
import { Panel } from '../ui/Panel';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** One button of the card. `name` is what the checks find it by. */
export type CardButton = { name: string; label: string; primary?: boolean; disabled?: boolean; onTap: () => void };

/** What the card shows. Buttons are given left to right. */
export type CardContent = {
  title: string;
  body: string;
  /** A second, dimmer paragraph. */
  note?: string;
  /** A progress bar (0..100) with a line under it. */
  progress?: { pct: number; line: string };
  buttons: readonly CardButton[];
};

/** What Boot publishes about the card (window.game.state.boot.card). */
export type CardView = {
  title: string;
  body: string;
  note: string;
  progress: { pct: number; line: string } | null;
  buttons: { name: string; label: string; rect: Rect; enabled: boolean }[];
  /** False just after the card was rebuilt, while it takes no taps. */
  ready: boolean;
};

/** The card's width, its bar's height, and its buttons' widths (popups' sizes, docs/ui/ui-direction.md §3.2). */
const CARD_W = 1080;
const BAR_H = 12;
const BUTTON_W = { primary: 360, secondary: 280 } as const;

/** Boot's card. Nothing is drawn until show(). */
export class BootCard {
  private panel: Panel | null = null;
  private content: CardContent | null = null;
  private buttons: Button[] = [];
  private bar: Phaser.GameObjects.Graphics | null = null;
  private line: Phaser.GameObjects.Text | null = null;
  private barRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** Whether the card shown last takes taps yet (set by the guard's timer, the one authority). */
  private settled = false;

  /**
   * @param marks told when the card appears and when it goes, so the page's boot mark is hidden
   *   under it and shown again while Boot waits with no card (src/platform/bootMark.ts), and
   *   (`settled`) when a card just shown starts to take taps, so its view can be published again
   * @example const card = new BootCard(this, theme, { shown: hideBootMark, cleared: showBootMark, settled: republish });
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly marks: { shown: () => void; cleared: () => void; settled?: () => void } = { shown: () => undefined, cleared: () => undefined },
  ) {}

  /** Shows `content`, replacing what the card showed before. */
  show(content: CardContent): void {
    this.destroyParts();
    const { scene } = this;
    const t = this.theme, sp = t.space, col = t.colors;
    const inner = CARD_W - 2 * sp[6];
    const title = addText(scene, t, 'subheading', content.title, col.paper);
    const body = addText(scene, t, 'body', content.body, col.text, { wrapWidth: inner });
    const note = content.note ? addText(scene, t, 'body', content.note, col.textDim, { wrapWidth: inner }) : null;
    const line = content.progress ? addText(scene, t, 'body', content.progress.line, col.textDim) : null;
    const foot = content.buttons.length > 0 ? sp[6] + t.sizes.buttonH : 0;
    const h = 2 * sp[6] + title.height + sp[5] + body.height + (note ? sp[4] + note.height : 0)
      + (line ? sp[5] + BAR_H + sp[3] + line.height : 0) + foot;
    const panel = new Panel(scene, Math.round((SAFE.w - CARD_W) / 2), Math.round((SAFE.h - h) / 2), CARD_W, h, { variant: 'default', theme: t });
    const c = panel.content();
    let y = c.y;
    title.setPosition(c.x, y);
    y += title.height + sp[5];
    body.setPosition(c.x, y);
    y += body.height;
    const parts: Phaser.GameObjects.GameObject[] = [title, body];
    if (note) {
      note.setPosition(c.x, y + sp[4]);
      y += sp[4] + note.height;
      parts.push(note);
    }
    if (line && content.progress) {
      this.barRect = { x: c.x, y: y + sp[5], w: c.w, h: BAR_H };
      this.bar = scene.add.graphics();
      line.setPosition(c.x, this.barRect.y + BAR_H + sp[3]);
      this.line = line;
      parts.push(this.bar, line);
      this.drawBar(content.progress.pct);
    }
    // The buttons at the foot, right-aligned, the last one outermost.
    let right = c.x + c.w;
    const by = c.y + c.h - t.sizes.buttonH;
    for (const b of [...content.buttons].reverse()) {
      const w = b.primary ? BUTTON_W.primary : BUTTON_W.secondary;
      const button = new Button(scene, right - w, by, {
        label: b.label, variant: b.primary ? 'primary' : 'secondary', width: w, height: t.sizes.buttonH,
        disabled: b.disabled ?? false, theme: t, onTap: () => { if (!this.ready()) return false; b.onTap(); return true; },
      }).setName(b.name);
      right -= w + sp[5];
      this.buttons.unshift(button);
      parts.push(button);
    }
    panel.add(parts);
    this.panel = panel;
    this.content = content;
    this.settled = false;
    scene.time.delayedCall(t.motion.panelIn.ms, () => {
      if (this.panel !== panel) return;
      this.settled = true;
      this.marks.settled?.();
    });
    this.marks.shown();
  }

  /** Whether the card takes taps (not in the first moment after it was rebuilt). */
  private ready(): boolean {
    return this.settled;
  }

  /** Moves the bar and rewrites its line without rebuilding the card (a download's progress). */
  setProgress(pct: number, line: string): void {
    if (!this.content?.progress || !this.line) return;
    this.content = { ...this.content, progress: { pct, line } };
    this.line.setText(line);
    this.drawBar(pct);
  }

  /** What Boot publishes, or null while no card is up. */
  view(): CardView | null {
    const c = this.content;
    if (!c) return null;
    return {
      title: c.title, body: c.body, note: c.note ?? '', progress: c.progress ?? null,
      buttons: this.buttons.map((b, i) => ({ name: b.name, label: c.buttons[i].label, rect: b.bounds(), enabled: !b.disabled && this.ready() })),
      ready: this.ready(),
    };
  }

  /** Takes the card away (the boot mark shows again). */
  clear(): void {
    if (!this.panel) return;
    this.destroyParts();
    this.marks.cleared();
  }

  private drawBar(pct: number): void {
    const r = this.barRect, col = this.theme.colors;
    this.bar?.clear().fillStyle(hexToInt(col.panelEdge)).fillRect(r.x, r.y, r.w, r.h)
      .fillStyle(hexToInt(col.gold)).fillRect(r.x, r.y, Math.round((r.w * Math.max(0, Math.min(100, pct))) / 100), r.h);
  }

  private destroyParts(): void {
    this.panel?.destroy();
    this.panel = null;
    this.content = null;
    this.buttons = [];
    this.bar = null;
    this.line = null;
  }
}
