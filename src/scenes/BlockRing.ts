import * as Phaser from 'phaser';
import type { Block } from '../core/battle';
import { bake, BAKE } from '../ui/bake';
import { hexToInt, rgba } from '../ui/color';
import { viewArea, type Point } from '../ui/layout';
import { line } from '../ui/paint';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { judgeBlock, ringEnds, tapBlock, type BlockTiming } from './battleRhythm';
import { ringEndCue, type BattleCue } from './battleSound';

const R = 94, D = 252;

/**
 * How a ring is played (spec 2026-12-26-battle-teaching §3): it always takes a tap.
 * - `floor`: what it gives when it closes untapped, and the least a tap gives (battleRhythm ringFloor).
 * - `pace`: its clock's speed (1 as configured; the first 막기 practice closes it slower, and so its
 *   windows are wider in real time by the same factor).
 * - `caption`: a line over the dial while it closes ('' for none), `again` the one over it when a
 *   missed ring closes once more, which it does `retries` times (the practice's).
 */
export type RingWay = { floor: Block; pace: number; caption: string; again: string; retries: number };

/** A ring played as configured: an untapped one misses. */
export const PLAIN_RING: RingWay = { floor: 'miss', pace: 1, caption: '', again: '', retries: 0 };

/**
 * One tap covers all marked allies. Only this clock ignores the battle speed. It sounds battle.ring
 * each time it starts to close (a practice's 「한 번 더」 too) and battle.ring.miss when it ends as a
 * miss (spec 2026-12-30-sound-design rule 12); its tap sounds nothing of its own.
 */
export class BlockRing {
  /** Time elapsed and target time, published for input checks. */
  now: { at: number; closes: number } | null = null;
  /** The ring under way when it is a practice (a caption or retries): its pace, and the closes it has left after this one. */
  practice: { pace: number; left: number } | null = null;
  private readonly target: Phaser.GameObjects.Container;
  private readonly caption: Phaser.GameObjects.Text;
  private readonly closing: Phaser.GameObjects.Image;
  private readonly pins: Phaser.GameObjects.Image[];
  private readonly zone: Phaser.GameObjects.Zone;
  private clock: Phaser.Tweens.Tween | null = null;
  private tap: (() => void) | null = null;
  /** The player is to tap (not a ring that closes by itself). */
  private takes = false;

  /** @param cue asks for a moment's effect (BattleScene: none once the battle is leaving) */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, count: number, depth: number, private readonly from: number,
    private readonly cue: BattleCue) {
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
    this.caption = addText(scene, theme, 'cue', '', col.surge).setOrigin(0.5, 1).setShadow(1, 2, col.ink).setDepth(depth + 1).setVisible(false);
    const v = viewArea(scene);
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(depth + 2).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerdown', () => this.tap?.());
  }

  /**
   * Marks the targets and closes one dial on their centre, the way `way` says (RingWay). A tap is
   * judged at once (never below `way.floor`); one that misses spends the attempt, and the ring then
   * closes as if untapped: with `way.floor`, or once more while it has retries.
   */
  play(at: readonly Point[], timing: BlockTiming, way: RingWay, done: (block: Block) => void): void {
    const col = this.theme.colors, total = ringEnds(timing, way.floor), spare = this.theme.motion.skipGuard.ms;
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
    this.caption.setPosition(x, y - D / 2 - 6).setText(way.caption).setVisible(way.caption !== '');
    let spent = false, left = way.retries;
    this.practice = way.caption !== '' || way.retries > 0 ? { pace: way.pace, left } : null;
    const end = (block: Block): void => {
      if (!this.now) return;
      this.clock?.remove();
      this.clock = null;
      this.tap = this.now = null;
      this.practice = null;
      this.takes = this.zone.input!.enabled = false;
      this.target.setVisible(false);
      this.caption.setVisible(false);
      this.pins.forEach(p => p.setVisible(false));
      const m = this.theme.motion.slash;
      this.scene.tweens.add({
        targets: wheel, alpha: 0, delay: block === 'perfect' ? this.theme.motion.hitStop.ms : 0, scale: (block === 'perfect' ? 2.4 : block === 'good' ? 1.3 : 0.6) / BAKE,
        duration: m.ms, ease: m.ease, onComplete: () => wheel.setVisible(false),
      });
      // How it ended, not how a tap was judged: under 자동 a mistimed tap still ends 'good'.
      const miss = ringEndCue(block);
      if (miss) this.cue(miss);
      done(block);
    };
    this.tap = () => {
      if (spent || !this.now || this.now.at < spare) return;
      const block = tapBlock(this.now.at, timing, way.floor);
      if (judgeBlock(this.now.at, timing) !== 'miss') return end(block);
      spent = true;
      wheel.setTint(hexToInt(col.shock));
      this.target.setAlpha(0.35);
    };
    /** Closes the dial from the start: the first time, and again after a miss while retries are left. */
    const close = (): void => {
      this.clock?.remove();
      wheel.setPosition(x, y).setVisible(true).setScale(this.from / BAKE).setAlpha(0).clearTint();
      this.now = { at: 0, closes: timing.windupMs };
      this.cue('battle.ring');
      this.clock = this.scene.tweens.addCounter({
        from: 0, to: total, duration: total,
        onUpdate: tw => {
          const ms = tw.getValue() ?? 0, k = ms / timing.windupMs;
          if (this.now) this.now.at = ms;
          const grade = judgeBlock(ms, timing);
          wheel.setScale(Math.max(0.5, 1 + (this.from - 1) * (1 - k)) / BAKE).setAlpha(Math.min(1, k * 6));
          if (!spent) wheel.setTint(hexToInt(grade === 'perfect' ? col.surge : grade === 'good' ? col.ice : col.paper));
        },
        onComplete: () => {
          if (way.floor !== 'miss' || left === 0) return end(way.floor);
          left -= 1;
          spent = false;
          this.practice = { pace: way.pace, left };
          this.target.setAlpha(1);
          this.caption.setText(way.again).setVisible(way.again !== '');
          close();
        },
      });
      this.clock.setTimeScale(way.pace);
    };
    this.takes = this.zone.input!.enabled = true;
    close();
  }

  /** Pause with the fight: the ring stops where it is, and a tap on the pause veil is no block. */
  hold(on: boolean): void {
    this.zone.input!.enabled = this.takes && !on;
    if (on) this.clock?.pause();
    else this.clock?.resume();
  }
}
