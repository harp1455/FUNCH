import * as Phaser from 'phaser';
import type { Block } from '../core/battle';
import { bake, BAKE } from '../ui/bake';
import { hexToInt, rgba } from '../ui/color';
import { viewArea, type Point } from '../ui/layout';
import { line } from '../ui/paint';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { judgeBlock, type BlockTiming } from './battleRhythm';

const R = 94, D = 252;

/** One tap covers all marked allies. Only this clock ignores the battle speed. */
export class BlockRing {
  /** Time elapsed and target time, published for input checks. */
  now: { at: number; closes: number } | null = null;
  private readonly target: Phaser.GameObjects.Container;
  private readonly closing: Phaser.GameObjects.Image;
  private readonly pins: Phaser.GameObjects.Image[];
  private readonly zone: Phaser.GameObjects.Zone;
  private clock: Phaser.Tweens.Tween | null = null;
  private tap: (() => void) | null = null;
  /** The player is to tap (not a ring that closes by itself). */
  private takes = false;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, count: number, depth: number, private readonly from: number) {
    const col = theme.colors;
    const dial = bake(scene, 'block-dial', D, D, c => {
      c.translate(D / 2, D / 2);
      c.beginPath();
      c.arc(0, 0, R, 0, 2 * Math.PI);
      c.fillStyle = rgba(col.ink, 0.89);
      c.fill();
      c.strokeStyle = col.ice;
      c.lineWidth = 5;
      c.stroke();
      for (let i = 0; i < 32; i++) {
        c.rotate(Math.PI / 16);
        c.fillStyle = i % 8 ? rgba(col.ice, 0.5) : col.paper;
        c.fillRect(-2, -R + 9, 4, i % 8 ? 5 : 13);
      }
    });
    const wheel = bake(scene, 'block-wheel', D, D, c => {
      c.translate(D / 2, D / 2);
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2);
        c.beginPath();
        c.arc(0, 0, R, -0.71, 0.71);
        c.lineWidth = 12;
        c.strokeStyle = col.ink;
        c.stroke();
        c.lineWidth = 8;
        c.strokeStyle = col.paper;
        c.stroke();
        line(c, [{x: R + 19, y: -10}, {x: R + 9, y: 0}, {x: R + 19, y: 10}], col.paper, 5);
      }
    });
    const shield = bake(scene, 'block-shield', 56, 60, c => {
      c.beginPath();
      c.moveTo(28, 6);
      c.lineTo(49, 13);
      c.quadraticCurveTo(49, 44, 28, 54);
      c.quadraticCurveTo(7, 44, 7, 13);
      c.closePath();
      c.fillStyle = col.ink;
      c.fill();
      c.strokeStyle = col.ice;
      c.lineWidth = 5;
      c.stroke();
      line(c, [{x: 19, y: 30}, {x: 30, y: 16}], col.paper, 6);
      line(c, [{x: 24, y: 38}, {x: 38, y: 20}], col.ice, 4);
    });
    const img = (key: string) => scene.add.image(0, 0, key).setScale(1 / BAKE).setDepth(depth);
    this.pins = Array.from({ length: count }, () => img(shield).setVisible(false));
    this.target = scene.add.container(0, 0, [img(dial), img(shield).setY(-20), addText(scene, theme, 'cue', '막기', col.paper).setOrigin(0.5).setY(32)]).setDepth(depth).setVisible(false);
    this.closing = img(wheel).setVisible(false);
    const v = viewArea(scene);
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(depth + 2).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerdown', () => this.tap?.());
  }

  /** Marks the targets and closes one dial on their centre. An early tap spends the attempt. */
  play(at: readonly Point[], timing: BlockTiming, itself: boolean, done: (block: Block) => void): void {
    const col = this.theme.colors, total = timing.windupMs + timing.goodMs, spare = this.theme.motion.skipGuard.ms;
    const x = at.reduce((sum, p) => sum + p.x, 0) / at.length;
    const y = Math.min(610, Math.max(...at.map(p => p.y)) + 44);
    const wheel = this.closing;
    this.scene.tweens.killTweensOf(wheel);
    at.forEach((p, i) => {
      // Keep each shield outside the moving rim, in the lower half of its card.
      const dx = Math.sign(p.x - x) * 72;
      this.pins[i].setPosition(p.x + dx, p.y + 38).setVisible(at.length > 1);
    });
    this.target.setPosition(x, y).setVisible(true).setAlpha(1);
    wheel.setPosition(x, y).setVisible(true).setScale(this.from / BAKE).setAlpha(0).clearTint();
    this.now = { at: 0, closes: timing.windupMs };
    let spent = false;
    const end = (block: Block): void => {
      if (!this.now) return;
      this.clock?.remove();
      this.clock = null;
      this.tap = this.now = null;
      this.takes = this.zone.input!.enabled = false;
      this.target.setVisible(false);
      this.pins.forEach(p => p.setVisible(false));
      const m = this.theme.motion.slash;
      this.scene.tweens.add({
        targets: wheel, alpha: 0, delay: block === 'perfect' ? this.theme.motion.hitStop.ms : 0, scale: (block === 'perfect' ? 2.4 : block === 'good' ? 1.3 : 0.6) / BAKE,
        duration: m.ms, ease: m.ease, onComplete: () => wheel.setVisible(false),
      });
      done(block);
    };
    this.tap = () => {
      if (spent || itself || !this.now || this.now.at < spare) return;
      const block = judgeBlock(this.now.at, timing);
      if (block !== 'miss') return end(block);
      spent = true;
      wheel.setTint(hexToInt(col.shock));
      this.target.setAlpha(0.35);
    };
    this.takes = this.zone.input!.enabled = !itself;
    this.clock = this.scene.tweens.addCounter({
      from: 0, to: total, duration: total,
      onUpdate: tw => {
        const ms = tw.getValue() ?? 0, k = ms / timing.windupMs;
        if (this.now) this.now.at = ms;
        const grade = judgeBlock(ms, timing);
        wheel.setScale(Math.max(0.5, 1 + (this.from - 1) * (1 - k)) / BAKE).setAlpha(Math.min(1, k * 6));
        if (!spent) wheel.setTint(hexToInt(grade === 'perfect' ? col.surge : grade === 'good' ? col.ice : col.paper));
        if (itself && ms >= timing.windupMs) end('good');
      },
      onComplete: () => end('miss'),
    });
  }

  /** Pause with the fight: the ring stops where it is, and a tap on the pause veil is no block. */
  hold(on: boolean): void {
    this.zone.input!.enabled = this.takes && !on;
    if (on) this.clock?.pause();
    else this.clock?.resume();
  }
}
