// HpMeter: an hp bar and its "hp / max" number, for the battle's two-beat HUD (docs/ui/ui-direction.md
// §3.8; battle feel findings C2). The bar is three rectangles — the track, a ghost (`text` at shape
// disabledAlpha) and the fill — so a change moves them by scale, with no redraw. On a hit (`set` with a
// pace) the fill snaps to the new hp, the ghost holds config fxHpGhostHoldMs and drains over motion
// hpDrain, and the number counts to the new hp over hpCount in at most config fxHpCountSteps steps
// (battleRhythm countValue). A heal grows the fill over hpDrain. Without a pace (the run hub, the
// first draw) everything snaps. The look matches ui/marks drawBar.
import * as Phaser from 'phaser';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { countValue } from './battleRhythm';

/** How a change plays: `pace` turns a motion time into the battle's speed; the ghost's hold and the count's steps are config knobs. */
export type MeterPace = { pace: (ms: number) => number; holdMs: number; steps: number };

/** An hp bar at `rect` with its number in `text` (optional), in `parent` (or the scene at `depth`). */
export class HpMeter {
  private readonly track: Phaser.GameObjects.Rectangle;
  private readonly ghost: Phaser.GameObjects.Rectangle;
  private readonly fill: Phaser.GameObjects.Rectangle;
  /** The hp and max shown now (null before the first set). */
  private hp: number | null = null;
  private max = 0;
  private color = '';
  private counting: Phaser.Tweens.Tween | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    rect: Rect,
    private readonly text: Phaser.GameObjects.Text | null,
    parent: Phaser.GameObjects.Container | null,
    depth = 0,
    /** Whether the number says "hp / max" or only the hp. */
    private readonly ofMax = true,
  ) {
    const col = theme.colors;
    const bar = (color: string, alpha: number): Phaser.GameObjects.Rectangle =>
      scene.add.rectangle(rect.x, rect.y, rect.w, rect.h, hexToInt(color), alpha).setOrigin(0, 0);
    this.track = bar(col.text, theme.shape.frameLineAlpha / 2);
    this.ghost = bar(col.text, theme.shape.disabledAlpha).setScale(0, 1);
    this.fill = bar(col.text, 1).setScale(0, 1);
    const parts = [this.track, this.ghost, this.fill];
    if (parent) parent.add(parts);
    else parts.forEach(p => p.setDepth(depth));
  }

  /** Every object of the meter (the caller orders them in its container). */
  get parts(): Phaser.GameObjects.Rectangle[] {
    return [this.track, this.ghost, this.fill];
  }

  /**
   * Shows `hp` of `max` with the fill in `color`. With `how` and a change from what is shown, the
   * change plays (a drop: the fill snaps and the ghost drains; a rise: the fill grows; the number
   * counts); otherwise it snaps.
   */
  set(hp: number, max: number, color: string, how: MeterPace | null = null): void {
    if (color !== this.color) {
      this.color = color;
      this.fill.setFillStyle(hexToInt(color), 1);
    }
    const from = this.hp, k = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0, newMax = max !== this.max;
    if (from === hp && !newMax) return;
    this.hp = hp;
    this.max = max;
    const tw = this.scene.tweens, m = this.theme.motion;
    tw.killTweensOf([this.ghost, this.fill]);
    this.counting?.remove();
    this.counting = null;
    if (!how || from === null || newMax) {
      this.fill.setScale(k, 1);
      this.ghost.setScale(0, 1);
      this.write(hp);
      return;
    }
    if (hp < from) {
      // The ghost starts where the fill was (or further, if a drain was still running).
      this.ghost.setScale(Math.max(this.ghost.scaleX, this.fill.scaleX), 1);
      this.fill.setScale(k, 1);
      tw.add({ targets: this.ghost, scaleX: k, duration: how.pace(m.hpDrain.ms), ease: m.hpDrain.ease, delay: how.pace(how.holdMs) });
    } else {
      this.ghost.setScale(0, 1);
      tw.add({ targets: this.fill, scaleX: k, duration: how.pace(m.hpDrain.ms), ease: m.hpDrain.ease });
    }
    if (!this.text) return;
    this.counting = tw.addCounter({
      from: 0, to: 1, duration: how.pace(m.hpCount.ms), ease: m.hpCount.ease,
      onUpdate: c => this.write(countValue(from, hp, c.getValue() ?? 1, how.steps)),
      onComplete: () => { this.write(hp); this.counting = null; },
    });
  }

  private write(hp: number): void {
    this.text?.setText(this.ofMax ? `${formatNumber(hp)} / ${formatNumber(this.max)}` : formatNumber(hp));
  }
}
