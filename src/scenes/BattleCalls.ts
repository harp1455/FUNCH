import type * as Phaser from 'phaser';
import type { WordView } from '../core/battleView';
import type { BattleTuning } from '../core/tuning';
import { bake } from '../ui/bake';
import { rgba } from '../ui/color';
import { SAFE } from '../ui/layout';
import { fill, light, line } from '../ui/paint';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

type Call = Pick<WordView, 'word' | 'tone' | 'big'>;
type Slot = { box: Phaser.GameObjects.Container; busy: boolean };

/** Reusable callouts. Prepare every phrase before the first action, including trait names. */
export class BattleCalls {
  private readonly slots = new Map<string, Slot[]>();

  constructor(private readonly scene: Phaser.Scene, private readonly t: Theme, private readonly layer: Phaser.GameObjects.Container,
    private readonly knobs: BattleTuning, private readonly pace: (ms: number) => number) {}

  /** Repeated calls for one target share a slot. Simultaneous targets need their own. */
  prepare(w: Call, count = 1): void {
    const pool = this.slots.get(w.word) ?? [];
    while (pool.length < count) pool.push(this.make(w));
    this.slots.set(w.word, pool);
  }

  /** How a word lands (a lock closing, a break dropping, the others sliding in), and when it starts to leave. */
  private times(w: Call, delayMs: number): { land: { ms: number; ease: string }; hold: number } {
    const m = this.t.motion, land = w.word === '자세 붕괴!' ? m.strike : w.word === '완벽한 막기!' ? m.slash : m.aimIn;
    return { land, hold: this.pace(delayMs + land.ms + m.wordHold.ms * (w.big ? 1.15 : 0.75)) };
  }

  /** How long a word shows from its call, its way out included. */
  lasts(w: Call, delayMs: number): number {
    return this.times(w, delayMs).hold + this.pace(this.t.motion.panelOut.ms);
  }

  /** A lock holds still, a break drops in two pieces, rage surges up, ordinary traits slide in. */
  show(x: number, y: number, w: Call, delayMs: number): void {
    const pool = this.slots.get(w.word);
    const slot = pool?.find(s => !s.busy);
    if (!slot) return;
    const { box } = slot, m = this.t.motion, tw = this.scene.tweens;
    const broken = w.word === '자세 붕괴!', perfect = w.word === '완벽한 막기!', rise = this.knobs.wordRise;
    const { land, hold } = this.times(w, delayMs), delay = this.pace(delayMs), duration = this.pace(land.ms);
    const cx = Math.max(210, Math.min(SAFE.w - 210, x)), cy = y;
    slot.busy = true;
    box.setVisible(true).setAlpha(0).setPosition(cx, cy).setScale(1);
    if (broken) box.y -= rise;
    else if (perfect) box.scaleX = 0.58;
    else if (w.word === '광폭화') box.y += rise;
    else if (w.word === '버티기') box.scaleY = 1 / this.knobs.wordPunch;
    else box.x -= rise;
    tw.add({ targets: box, x: cx, y: cy, scaleX: 1, scaleY: 1, alpha: 1, duration, ease: land.ease, delay });
    if (broken || perfect) {
      const effect = box.list[0] as Phaser.GameObjects.Image;
      effect.setAlpha(1).setScale(perfect ? 0.4 : 0.72);
      tw.add({ targets: effect, scale: perfect ? 1.55 : 1, alpha: perfect ? 0 : 1,
        duration: this.pace(m.breakSlam.ms), ease: m.recover.ease, delay: broken ? delay + duration : delay });
    }
    if (broken) {
      for (const [i, side] of [-1, 1].entries()) {
        const half = box.list[i + 1] as Phaser.GameObjects.Text;
        half.setPosition(side * 22, 0).setAngle(0);
        tw.add({ targets: half, x: side * 34, y: i ? 5 : -6, angle: side * 4, duration: this.pace(m.knockback.ms), delay: delay + duration });
      }
    }
    tw.add({ targets: box, alpha: 0, y: cy + (broken ? rise * 1.5 : 0), duration: this.pace(m.panelOut.ms), ease: m.panelOut.ease, delay: hold,
      onComplete: () => { box.setVisible(false); slot.busy = false; } });
  }

  private make(w: Call): Slot {
    const t = this.t, col = t.colors, scene = this.scene, box = scene.add.container(0, 0).setVisible(false);
    const label = (s: string, color: string, big: boolean) => addText(scene, t, big ? 'impact' : 'cue', s, color).setOrigin(0.5);
    const image = (key: string) => scene.add.image(0, 0, key);
    if (w.word === '자세 붕괴!') {
      const crack = bake(scene, 'call-fracture', 500, 212, c => {
        c.translate(250, 106);
        c.save();
        c.scale(1, 0.41);
        light(c, 0, 0, 250, [[0, col.ink], [0.62, rgba(col.ink, 0.88)], [1, rgba(col.ink, 0)]]);
        c.restore();
        for (const side of [-1, 1]) {
          c.save();
          c.scale(side, 1);
          fill(c, [{x: 12, y: 62}, {x: 67, y: 59}, {x: 55, y: 68}, {x: 20, y: 74}], col.shock);
          fill(c, [{x: 69, y: 58}, {x: 192, y: 42}, {x: 168, y: 54}, {x: 60, y: 66}], col.shock);
          c.restore();
        }
        fill(c, [{x: 12, y: -58}, {x: -13, y: 14}, {x: 3, y: 5}, {x: -10, y: 64},
          {x: 16, y: -14}, {x: 2, y: -8}], col.shock);
      }, 1);
      box.add([image(crack), label('자세', col.paper, true).setOrigin(1, 0.5), label('붕괴', col.shock, true).setOrigin(0, 0.5)]);
    } else if (w.word === '완벽한 막기!') {
      const wave = bake(scene, 'call-wave', 420, 212, c => {
        c.beginPath();
        c.ellipse(210, 106, 205, 94, 0, 0, Math.PI * 2);
        c.strokeStyle = col.ice;
        c.lineWidth = 6;
        c.stroke();
      }, 1);
      const lock = bake(scene, 'call-lock', 560, 128, c => {
        const fade = c.createLinearGradient(0, 0, 560, 0);
        for (const k of [0, 0.24, 0.76, 1]) fade.addColorStop(k, rgba(col.ink, k === 0 || k === 1 ? 0 : 0.96));
        c.fillStyle = fade;
        c.fillRect(0, 20, 560, 88);
        c.translate(127, 64);
        light(c, 0, 0, 60, [[0, col.ice], [1, rgba(col.ice, 0)]]);
        c.beginPath();
        c.moveTo(0, -35);
        c.lineTo(30, -25);
        c.quadraticCurveTo(27, 21, 0, 36);
        c.quadraticCurveTo(-27, 21, -30, -25);
        c.closePath();
        c.fillStyle = col.ink;
        c.fill();
        c.strokeStyle = col.ice;
        c.lineWidth = 5;
        c.stroke();
        fill(c, [{x: -17, y: -17}, {x: 11, y: -22}, {x: -10, y: 8}], col.paper);
        line(c, [{x: -5, y: 15}, {x: 14, y: -9}], col.ice, 6);
      }, 1);
      box.add([image(wave), image(lock), addText(scene, t, 'call', '완벽한', col.ice).setOrigin(1, 0.5).setPosition(32, 3),
        label('막기', col.paper, true).setOrigin(0, 0.5).setX(45)]);
    } else {
      const shield = w.word === '막기', bad = w.tone === 'bad', accent = bad ? col.shock : col.ice;
      const text = label(w.word, bad && w.big ? col.ink : accent, w.big);
      text.setScale(Math.min(1, (w.big ? 300 : 206) / text.width));
      const plate = bake(scene, `call-tag-${bad && w.big}-${shield}`, 280, 68, c => {
        c.fillStyle = bad && w.big ? col.shock : col.ink;
        c.beginPath();
        c.roundRect(0, 0, 280, 68, 14);
        c.fill();
        if (shield) line(c, [{x: 32, y: 14}, {x: 91, y: 14}, {x: 86, y: 38}, {x: 61, y: 54}, {x: 37, y: 38}], col.ice, 6, true);
      }, 1);
      box.add([image(plate).setDisplaySize(text.displayWidth + (shield ? 90 : 36), text.displayHeight + 12), text.setX(shield ? 22 : 0)]);
    }
    this.layer.add(box);
    return { box, busy: false };
  }
}
