// A single low-contrast surface, with a stronger edge for selection.
import * as Phaser from 'phaser';
import { hexToInt } from './color';
import type { Rect } from './layout';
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
  /**
   * Width (world px). Not `w`: Phaser's Transform owns a position axis named `w` that
   * setPosition, copyPosition and setW write.
   */
  readonly faceW: number;
  /** Height (world px). */
  readonly faceH: number;

  /** The frame drawing, always the bottom child. The art kit swaps it for a 9-slice image. */
  protected readonly frame: Phaser.GameObjects.Graphics;
  private readonly theme: Theme;
  private isSelected: boolean;

  /** Makes the panel and adds it to the scene. */
  constructor(scene: Phaser.Scene, x: number, y: number, w: number, h: number, opts: PanelOptions) {
    super(scene, x, y);
    this.theme = opts.theme ?? loadTheme();
    this.variant = opts.variant;
    this.faceW = w;
    this.faceH = h;
    this.isSelected = opts.selected ?? false;
    this.frame = scene.add.graphics();
    this.add(this.frame);
    this.drawFrame();
    scene.add.existing(this);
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
    return { x: pad, y: pad, w: this.faceW - 2 * pad, h: this.faceH - 2 * pad };
  }

  /** The world rect the panel covers. */
  bounds(): Rect {
    const m = this.getWorldTransformMatrix();
    return { x: m.tx, y: m.ty, w: this.faceW, h: this.faceH };
  }

  private drawFrame(): void {
    const g = this.frame;
    const t = this.theme, sh = t.shape, col = t.colors;
    const { faceW: w, faceH: h } = this;
    g.clear();
    const inset = this.variant === 'inset';
    g.fillStyle(hexToInt(inset ? col.bg : col.panel), inset ? 0.66 : 0.95);
    g.fillRoundedRect(0, 0, w, h, t.radius);
    if (!inset || this.isSelected) {
      g.lineStyle(this.isSelected ? 4 : sh.edge, hexToInt(this.isSelected ? col.surge : col.paper), this.isSelected ? 1 : 0.16);
      g.strokeRoundedRect(0, 0, w, h, t.radius);
    }
  }
}
