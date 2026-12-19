// Panel: the two frame variants (docs/ui/ui-direction.md §1.3, §7.1).
//   default  "frame": top-right and bottom-left corners cut, 2px panelEdge edge (gold when
//            selected), panel face, and a 1px brass line 8px inside at 22% — the double line.
//            Goal card, detail panel, reward board, backlog.
//   inset    "well": a recess inside a frame — the opposite diagonal cut, a dark bg face and a
//            1px panelEdge hairline, no brass line. Stat tables, condition lists, wells of text.
// The frame is a Graphics placeholder in `frame`, drawn to the panel's size. When the UI art kit
// arrives (Task 17: frame_panel / frame_panel_sel, 9-slice 32/32/32/32) replace drawFrame() with
//   this.frame = scene.add.nineslice(0, 0, 'ui', 'frame_panel', w, h, 32, 32, 32, 32).setOrigin(0);
// Content added with add() sits above the frame, from the panel's top-left; content() is the
// padded rect to lay it out in.
import * as Phaser from 'phaser';
import { vecs } from './draw';
import { hexToInt } from './color';
import type { Rect } from './layout';
import { HAIRLINE, framePoints, insetPolygon, wellPoints } from './shapes';
import { loadTheme, type Theme } from './theme';

/** The two frame variants. */
export type PanelVariant = 'default' | 'inset';

/** How a Panel is drawn. */
export type PanelOptions = {
  /** `default` frame or `inset` well. */
  variant: PanelVariant;
  /** Default variant only: the selected / acting look (gold edge). */
  selected?: boolean;
  /** The theme (injected for tests and re-skins). Defaults to data/theme.json. */
  theme?: Theme;
};

/**
 * A themed frame. `(x, y, w, h)` is its rect, top-left based, as in the doc's layout tables.
 *
 * @example
 * const goal = new Panel(this, 1272, 144, 576, 216, { variant: 'default' });
 * const c = goal.content(); // padded rect in the panel's own coordinates
 * goal.add(addText(this, theme, 'subheading', '잿빛 승강장', theme.colors.text).setPosition(c.x, c.y));
 */
export class Panel extends Phaser.GameObjects.Container {
  /** The variant this panel was made as. */
  readonly variant: PanelVariant;
  /** Width (world px). */
  readonly w: number;
  /** Height (world px). */
  readonly h: number;

  /** The frame drawing, always the bottom child. The art kit swaps it for a 9-slice image. */
  protected readonly frame: Phaser.GameObjects.Graphics;
  private readonly theme: Theme;
  private isSelected: boolean;

  /** Makes the panel and adds it to the scene. */
  constructor(scene: Phaser.Scene, x: number, y: number, w: number, h: number, opts: PanelOptions) {
    super(scene, x, y);
    this.theme = opts.theme ?? loadTheme();
    this.variant = opts.variant;
    this.w = w;
    this.h = h;
    this.isSelected = opts.selected ?? false;
    this.frame = scene.add.graphics();
    this.add(this.frame);
    this.drawFrame();
    scene.add.existing(this);
  }

  /**
   * Moves the panel. Phaser's Transform has a fourth position axis named `w` that its
   * setPosition() resets to 0; on a Panel `w` is the width, so it is kept.
   */
  override setPosition(x?: number, y?: number, z?: number): this {
    const w = this.w;
    super.setPosition(x, y, z);
    (this as { w: number }).w = w;
    return this;
  }

  /** True when drawn with the gold (selected / acting) edge. */
  get selected(): boolean { return this.isSelected; }

  /** Gold edge on or off (default variant; the inset well has no selected look). */
  setSelected(on: boolean): this {
    this.isSelected = on;
    this.drawFrame();
    return this;
  }

  /**
   * The rect to lay content out in, in the panel's own coordinates: inside the padding
   * (`space[6]` 32 for a frame, `space[5]` 24 for a well — §5.2).
   */
  content(): Rect {
    const pad = this.variant === 'default' ? this.theme.space[6] : this.theme.space[5];
    return { x: pad, y: pad, w: this.w - 2 * pad, h: this.h - 2 * pad };
  }

  /** The world rect the panel covers. */
  bounds(): Rect {
    const m = this.getWorldTransformMatrix();
    return { x: m.tx, y: m.ty, w: this.w, h: this.h };
  }

  private drawFrame(): void {
    const g = this.frame;
    const t = this.theme, sh = t.shape, col = t.colors;
    const { w, h } = this;
    g.clear();
    if (this.variant === 'default') {
      const outer = framePoints(w, h, sh.frameCut);
      g.fillStyle(hexToInt(this.isSelected ? col.gold : col.panelEdge));
      g.fillPoints(vecs(outer), true);
      g.fillStyle(hexToInt(col.panel));
      g.fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
      // The brass line, on the half pixel so a 1px rule stays sharp.
      const line = insetPolygon(outer, sh.frameInset + HAIRLINE / 2);
      g.lineStyle(HAIRLINE, hexToInt(col.gold), sh.frameLineAlpha);
      g.strokePoints(vecs(line), true, true);
    } else {
      // A dark face that lets a little of the frame beneath show, then a hairline rim.
      const outer = wellPoints(w, h, sh.notchCut);
      g.fillStyle(hexToInt(col.bg), sh.scrimAlpha);
      g.fillPoints(vecs(outer), true);
      g.lineStyle(HAIRLINE, hexToInt(col.panelEdge));
      g.strokePoints(vecs(insetPolygon(outer, HAIRLINE / 2)), true, true);
    }
  }
}
