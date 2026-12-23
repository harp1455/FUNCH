// RowPager: a list that shows as many fixed-height rows as fit in its rect and pages through the
// rest a whole row at a time, by drag and by wheel. Only the rows in view exist (each step builds
// them again), so nothing needs a mask (a render pass each on a phone) and a row out of view can
// never take a tap. A thin bar at the right edge shows where the view is when the rows overflow.
import type * as Phaser from 'phaser';
import { hexToInt } from './color';
import type { Rect } from './layout';
import type { Theme } from './theme';

/** What a RowPager lists and how. */
export type RowPagerOptions = {
  theme: Theme;
  /** How many rows there are now (asked again on every refresh). */
  count: () => number;
  /** Builds row `i` with its top at `y` in the pager's coordinates (rect-relative); returns what it made. */
  render: (i: number, y: number) => Phaser.GameObjects.GameObject[];
  /** True while something over the list (a popup) should keep it from scrolling. */
  blocked?: () => boolean;
  /** Called after the view moved. */
  onScroll?: () => void;
};

/** The scroll bar's width and its gap from the rect's right edge (world px). */
const BAR = { w: 4, inset: 6 } as const;

/**
 * A paged list in `rect` (world px, or in the coordinates of the container it is added to, given
 * as `origin`), rows `rowH` high.
 * @example
 * const pager = new RowPager(this, list, { x: 1168, y: 464, w: 680, h: 448 }, 88, { theme, count: () => rows.length, render: (i, y) => this.row(rows[i], y) });
 */
export class RowPager {
  /** The container the rows are built in (its position is the rect's top-left). */
  readonly root: Phaser.GameObjects.Container;
  /** The first row in view. */
  first = 0;

  private readonly scene: Phaser.Scene;
  private readonly rect: Rect;
  private readonly rowH: number;
  private readonly opts: RowPagerOptions;
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly rows: Phaser.GameObjects.Container;
  private drag: { y: number; first: number } | null = null;

  /** Makes the pager in `parent` (or the scene) and builds the first rows. `world` is the rect's world top-left, for the pointer. */
  constructor(scene: Phaser.Scene, parent: Phaser.GameObjects.Container | null, rect: Rect, rowH: number, opts: RowPagerOptions, world: { x: number; y: number } = rect) {
    this.scene = scene;
    this.rect = rect;
    this.rowH = rowH;
    this.opts = opts;
    this.root = scene.add.container(rect.x, rect.y);
    this.rows = scene.add.container(0, 0);
    this.bar = scene.add.graphics();
    this.root.add([this.rows, this.bar]);
    parent?.add(this.root);
    const inside = (p: Phaser.Input.Pointer): boolean =>
      p.worldX >= world.x && p.worldX < world.x + rect.w && p.worldY >= world.y && p.worldY < world.y + rect.h;
    const down = (p: Phaser.Input.Pointer): void => { this.drag = inside(p) && !this.isBlocked() ? { y: p.worldY, first: this.first } : null; };
    const move = (p: Phaser.Input.Pointer): void => {
      if (!this.drag || !p.isDown) return;
      this.scrollTo(this.drag.first + Math.round((this.drag.y - p.worldY) / this.rowH));
    };
    const up = (): void => { this.drag = null; };
    const wheel = (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number): void => {
      if (inside(p) && !this.isBlocked() && dy !== 0) this.scrollTo(this.first + Math.sign(dy));
    };
    scene.input.on('pointerdown', down);
    scene.input.on('pointermove', move);
    scene.input.on('pointerup', up);
    scene.input.on('wheel', wheel);
    this.root.once('destroy', () => {
      scene.input.off('pointerdown', down);
      scene.input.off('pointermove', move);
      scene.input.off('pointerup', up);
      scene.input.off('wheel', wheel);
    });
    this.refresh();
  }

  /** How many rows fit in the rect (at least one). */
  get fit(): number {
    return Math.max(1, Math.floor(this.rect.h / this.rowH));
  }

  /** The furthest the first row in view can be. */
  get last(): number {
    return Math.max(0, this.opts.count() - this.fit);
  }

  /** Builds the rows in view again (the data changed); keeps the view where it is when it can. */
  refresh(): void {
    this.first = Math.max(0, Math.min(this.first, this.last));
    this.rows.removeAll(true);
    const n = this.opts.count(), t = this.opts.theme;
    for (let i = this.first; i < Math.min(n, this.first + this.fit); i++) this.rows.add(this.opts.render(i, (i - this.first) * this.rowH));
    this.bar.clear();
    if (n > this.fit) {
      const x = this.rect.w - BAR.inset - BAR.w, h = this.rect.h, k = h / n;
      this.bar.fillStyle(hexToInt(t.colors.paper), t.shape.frameLineAlpha).fillRoundedRect(x, 0, BAR.w, h, BAR.w / 2);
      this.bar.fillStyle(hexToInt(t.colors.accent2)).fillRoundedRect(x, this.first * k, BAR.w, this.fit * k, BAR.w / 2);
    }
  }

  /** Shows row `first` at the top (clamped), and builds the rows in view. */
  scrollTo(first: number): void {
    const to = Math.max(0, Math.min(this.last, first));
    if (to === this.first) return;
    this.first = to;
    this.refresh();
    this.opts.onScroll?.();
  }

  /** Takes the pager and its rows away. */
  destroy(): void {
    this.root.destroy();
  }

  private isBlocked(): boolean {
    return this.opts.blocked?.() ?? false;
  }
}
