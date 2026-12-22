// BlockRing: 막기 (spec 2026-12-22-battle-break §2, §9). As the enemy's gathered attack comes, a
// diamond closes on each ally it will hit; a tap anywhere as it meets the fixed one turns the
// attack aside. The ring lights gold while a tap would count. One tap per attack: one too early is
// spent. The ring runs on the scene's tween clock at its own pace (2x does not hurry it), and the
// judgement reads the same clock, so what the eye sees is what counts.
import * as Phaser from 'phaser';
import type { Block } from '../core/battle';
import { bake, BAKE } from '../ui/bake';
import { hexToInt } from '../ui/color';
import { viewArea } from '../ui/layout';
import { line } from '../ui/paint';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The ring's timing (config block*): when it closes, and the taps that count, before and after that. */
export type BlockTiming = { windupMs: number; goodMs: number; perfectMs: number };

/** The fixed diamond's half width (world px). */
const R = 92;

/**
 * How a tap `at` ms after the ring started is judged.
 * @example judgeBlock(1000, { windupMs: 1050, goodMs: 220, perfectMs: 90 }) // 'perfect'
 */
export function judgeBlock(at: number, t: BlockTiming): Block {
  const off = Math.abs(at - t.windupMs);
  return off <= t.perfectMs ? 'perfect' : off <= t.goodMs ? 'good' : 'miss';
}

/** The rings and the tap that meets them, bound to one scene. */
export class BlockRing {
  /** The ring on screen: ms since it started, and when it closes (published for the checks). */
  now: { at: number; closes: number } | null = null;
  private readonly rings: { fixed: Phaser.GameObjects.Image; closing: Phaser.GameObjects.Image }[] = [];
  private readonly hint: Phaser.GameObjects.Text;
  private readonly zone: Phaser.GameObjects.Zone;
  private clock: Phaser.Tweens.Tween | null = null;
  private tap: (() => void) | null = null;

  /** Makes `count` rings at `depth`, hidden; `from` is config fxRingScale. */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, count: number, private readonly depth: number, private readonly from: number) {
    const diamond = (width: number): string => bake(scene, `block-ring-${width}`, 2 * R + 40, 2 * R + 40, c => {
      const m = R + 20;
      line(c, [{ x: m, y: m - R }, { x: m + R, y: m }, { x: m, y: m + R }, { x: m - R, y: m }], '#FFFFFF', width, true);
    });
    const img = (w: number): Phaser.GameObjects.Image => scene.add.image(0, 0, diamond(w)).setScale(1 / BAKE).setDepth(depth).setVisible(false);
    for (let i = 0; i < count; i++) this.rings.push({ fixed: img(6), closing: img(10) });
    this.hint = addText(scene, theme, 'labelSmall', '고리가 겹칠 때 누르기', theme.colors.text).setOrigin(0.5).setDepth(depth + 1).setVisible(false);
    this.hint.setStroke(theme.colors.bg, 8);
    const v = viewArea(scene);
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(depth + 2).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerdown', () => this.tap?.());
  }

  /**
   * Closes the rings on `at` (world px). `done` gets how the tap met it: on the tap once it counts,
   * else when the last moment has passed. `itself` (the assist setting 자동) meets it well enough
   * without a tap.
   */
  play(at: readonly { x: number; y: number }[], timing: BlockTiming, itself: boolean, done: (block: Block) => void): void {
    const col = this.theme.colors, total = timing.windupMs + timing.goodMs, spare = this.theme.motion.skipGuard.ms;
    const shown = this.rings.slice(0, at.length);
    shown.forEach((r, i) => {
      r.fixed.setPosition(at[i].x, at[i].y).setVisible(true).setTint(hexToInt(col.gold)).setAlpha(0.9);
      r.closing.setPosition(at[i].x, at[i].y).setVisible(true).setTint(hexToInt(col.text)).setAlpha(0);
    });
    const mid = at.reduce((s, p) => ({ x: s.x + p.x / at.length, y: Math.max(s.y, p.y) }), { x: 0, y: 0 });
    this.hint.setVisible(!itself).setPosition(mid.x, mid.y + R + 44);
    this.now = { at: 0, closes: timing.windupMs };
    let spent = false;
    const end = (block: Block): void => {
      this.clock?.remove();
      this.clock = null;
      this.tap = null;
      this.now = null;
      this.zone.input!.enabled = false;
      this.hint.setVisible(false);
      for (const r of shown) {
        r.fixed.setVisible(false);
        this.scene.tweens.add({
          targets: r.closing, alpha: 0, scale: (block === 'miss' ? 0.8 : 1.7) / BAKE, duration: this.theme.motion.slash.ms, ease: this.theme.motion.slash.ease,
          onComplete: () => r.closing.setVisible(false),
        });
      }
      done(block);
    };
    this.tap = () => {
      if (spent || itself || !this.now || this.now.at < spare) return;
      const block = judgeBlock(this.now.at, timing);
      if (block !== 'miss') return end(block);
      spent = true; // too early: this attack lands
      for (const r of shown) r.closing.setTint(hexToInt(col.panelEdge));
      this.hint.setVisible(false);
    };
    this.zone.input!.enabled = !itself;
    this.clock = this.scene.tweens.addCounter({
      from: 0, to: total, duration: total,
      onUpdate: tw => {
        const ms = tw.getValue() ?? 0, k = Math.min(1, ms / timing.windupMs);
        if (this.now) this.now.at = ms;
        const scale = (1 + (this.from - 1) * (1 - k)) / BAKE, near = !spent && judgeBlock(ms, timing) !== 'miss';
        for (const r of shown) {
          r.closing.setScale(scale).setAlpha(Math.min(1, k * 3));
          if (!spent) r.closing.setTint(hexToInt(near ? col.gold : col.text));
          r.fixed.setAlpha(near ? 1 : 0.75);
        }
        if (itself && ms >= timing.windupMs) end('good');
      },
      onComplete: () => end('miss'),
    });
  }

  /** Holds the ring (the pause plate) or lets it go on. */
  hold(on: boolean): void {
    if (on) this.clock?.pause();
    else this.clock?.resume();
  }
}
