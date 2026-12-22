// ResourceBar: the currency pill fixed in the top band's first resource slot, right side of the
// safe area (docs/ui/ui-direction.md §3.1, §3.5): a dark strip with a 2px panelEdge underline, a
// brass diamond (placeholder for the art kit's currency icon, §7.3) and the amount in the number
// font. setCurrency() counts the shown number to the new amount (motion countUp).
import * as Phaser from 'phaser';
import { hexToInt } from './color';
import { slots, type Rect } from './layout';
import { addText, formatNumber } from './text';
import { loadTheme, type Theme } from './theme';

/** What a ResourceBar starts with. */
export type ResourceBarOptions = {
  /** The amount shown at first. */
  currency: number;
  /** The theme (injected for tests and re-skins). Defaults to data/theme.json. */
  theme?: Theme;
};

/**
 * The currency counter, always in the resource slot (1544, 20, 232, 56).
 *
 * @example
 * const wallet = new ResourceBar(this, { currency: progress.currency });
 * wallet.setCurrency(progress.currency + reward); // counts up over theme.motion.countUp
 */
export class ResourceBar extends Phaser.GameObjects.Container {
  private readonly theme: Theme;
  private readonly slot: Rect;
  private readonly amount: Phaser.GameObjects.Text;
  private target: number;
  private shown: number;
  private counter?: Phaser.Tweens.Tween;

  /** Makes the bar in its fixed slot and adds it to the scene. */
  constructor(scene: Phaser.Scene, opts: ResourceBarOptions) {
    const theme = opts.theme ?? loadTheme();
    const slot = slots(theme).resource;
    super(scene, slot.x, slot.y);
    this.theme = theme;
    this.slot = slot;
    this.target = opts.currency;
    this.shown = opts.currency;

    const { w, h } = slot;
    const sh = theme.shape, col = theme.colors, pad = theme.space[4];
    const g = scene.add.graphics();
    g.fillStyle(hexToInt(col.bg), sh.scrimAlpha);
    g.fillRoundedRect(0, 0, w, h, theme.radius);
    const r = h / 4, cx = pad + r, cy = h / 2;
    g.lineStyle(sh.edge + 1, hexToInt(col.flare)).strokeCircle(cx, cy, r);
    g.fillStyle(hexToInt(col.flare)).fillRect(cx - 5, cy - 8, 4, 16).fillRect(cx - 5, cy - 8, 12, 4).fillRect(cx - 5, cy - 1, 9, 4);
    this.amount = addText(scene, theme, 'numberStat', formatNumber(opts.currency), col.text).setOrigin(1, 0.5).setPosition(w - pad, cy);
    this.add([g, this.amount]);
    scene.add.existing(this);
    this.once('destroy', () => this.counter?.stop());
  }

  /** The amount the bar is showing or counting toward. */
  get currency(): number { return this.target; }

  /** Counts the shown amount to `n` over theme.motion.countUp (immediately if it is already `n`). */
  setCurrency(n: number): this {
    this.target = n;
    this.counter?.stop();
    if (n === this.shown) return this;
    const m = this.theme.motion.countUp;
    this.counter = this.scene.tweens.addCounter({
      from: this.shown, to: n, duration: m.ms, ease: m.ease,
      onUpdate: tw => { this.shown = tw.getValue() ?? n; this.amount.setText(formatNumber(this.shown)); },
      onComplete: () => { this.shown = n; this.amount.setText(formatNumber(n)); },
    });
    return this;
  }

  /** The world rect the bar covers (its fixed slot). */
  bounds(): Rect {
    return { ...this.slot };
  }
}
