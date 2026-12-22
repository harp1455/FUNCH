import * as Phaser from 'phaser';
import { hexToInt, mix } from '../ui/color';
import type { Rect } from '../ui/layout';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The team's 열기 at `rect` (world px). */
export class HeatMeter {
  private readonly lit: Phaser.GameObjects.Graphics[] = [];
  private readonly out: Phaser.GameObjects.Graphics[] = [];
  private readonly box: Phaser.GameObjects.Container;
  private blink: Phaser.Tweens.Tween | null = null;
  private shown = -1;
  private key = '';

  /** Makes the row for `max` segments. */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, readonly rect: Rect, max: number, depth: number) {
    const t = theme, col = t.colors, sp = t.space;
    const word = addText(scene, t, 'labelSmall', '열기', col.text).setOrigin(0, 0.5).setPosition(0, rect.h / 2);
    this.box = scene.add.container(rect.x, rect.y, [word]).setDepth(depth);
    const x0 = word.x + word.width + sp[4] + 18, pitch = Math.min(46, (rect.w - sp[3] - x0) / Math.max(1, max));
    for (let i = 0; i < max; i++) {
      const flame = (color: string): Phaser.GameObjects.Graphics => {
        const g = scene.add.graphics().setPosition(x0 + i * pitch, rect.h / 2);
        g.fillStyle(hexToInt(color)).fillRoundedRect(-pitch / 2, -11, pitch - 4, 22, 3);
        this.box.add(g);
        return g;
      };
      this.out.push(flame(mix(col.ink, col.paper, 0.24)));
      const on = flame(col.surge);
      this.lit.push(on.setVisible(false));
    }
  }

  /** Shows `heat` segments; `change` is what the armed skill would do to them (blinking), 0 for none. */
  show(heat: number, change: number, animate: boolean): void {
    const key = `${heat}|${change}`;
    if (key === this.key) return;
    this.key = key;
    const m = this.theme.motion, tw = this.scene.tweens, was = this.shown;
    this.shown = heat;
    this.blink?.remove();
    this.blink = null;
    const to = Math.max(0, Math.min(this.lit.length, heat + change)), lo = Math.min(heat, to), hi = Math.max(heat, to);
    this.lit.forEach((g, i) => {
      g.setVisible(i < hi).setAlpha(1);
      if (animate && i >= was && i < heat && was >= 0) {
        g.setScale(1.7);
        tw.add({ targets: g, scale: 1, duration: m.badgeIn.ms, ease: m.badgeIn.ease });
      }
    });
    const some = this.lit.slice(lo, hi);
    if (some.length > 0) this.blink = tw.add({ targets: some, alpha: { from: 0.9, to: 0.15 }, duration: m.turnPulse.ms / 2, ease: m.turnPulse.ease, yoyo: true, repeat: -1 });
  }
}
