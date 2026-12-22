import * as Phaser from 'phaser';
import type { SkillDef } from '../core/types';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import type { BoardMotion } from './SkillBoard';

/** Whose ultimate it is, and the picture behind it (art keys: his cut-in, else his bust, or null). */
export type UltFace = { uid: string; char: string; skill: SkillDef; art: string | null; focusY: number };

/** What the button shows: whose, how full the gauge is (0..1), whether it takes taps, whether it is armed. */
export type UltButtonView = { uid: string; ratio: number; enabled: boolean; armed: boolean } | null;

type Face = { box: Phaser.GameObjects.Container; full: Phaser.GameObjects.Container; info: UltFace };

/** The ultimate button at `rect` (world px). */
export class UltButton {
  private readonly box: Phaser.GameObjects.Container;
  private readonly holder: Phaser.GameObjects.Container;
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly percent: Phaser.GameObjects.Text;
  private readonly faces = new Map<string, Face>();
  private readonly queue = new BuildQueue<string>(() => performance.now());
  private readonly hit: Phaser.GameObjects.Zone;
  private view: UltButtonView = null;
  private drawn = '';
  private pulse: Phaser.Tweens.Tween | null = null;

  /** Makes the button at `depth`; `onTap` gets the ultimate's skill id when it takes the tap. */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly rect: Rect,
    depth: number,
    onTap: (id: string) => void,
    private readonly motion: BoardMotion,
  ) {
    const t = theme, w = rect.w, h = rect.h;
    this.box = scene.add.container(rect.x + w / 2, rect.y + h / 2).setDepth(depth);
    this.holder = scene.add.container(0, 0);
    this.frame = scene.add.graphics();
    this.percent = addText(scene, t, 'cue', '', t.colors.paper).setOrigin(0.5).setY(-20);
    this.hit = scene.add.zone(0, 0, w, h).setInteractive({ useHandCursor: true });
    this.hit.input!.enabled = false;
    const press = (scale: number, m: { ms: number; ease: string }): void => {
      scene.tweens.killTweensOf(this.box);
      scene.tweens.add({ targets: this.box, scale, duration: m.ms, ease: m.ease });
    };
    this.hit.on('pointerdown', () => { if (this.view?.enabled) press(t.shape.pressScale, t.motion.tapDown); });
    this.hit.on('pointerout', () => press(1, t.motion.tapUp));
    this.hit.on('pointerup', () => {
      press(1, t.motion.tapUp);
      const f = this.view && this.faces.get(this.view.uid);
      if (this.view?.enabled && f) onTap(f.info.skill.id);
    });
    this.box.add([this.holder, this.frame, this.percent, this.hit]);
  }

  /** Queues the faces of these allies' ultimates, to be built a step at a time (update()). */
  prepare(faces: readonly UltFace[]): void {
    for (const f of faces) this.queue.add(() => this.build(f), f.uid);
  }

  /** Builds the next faces within `budgetMs` (call once a frame, not in the frame the battle opens in). */
  update(budgetMs: number): void {
    if (this.queue.left > 0) this.queue.run(budgetMs);
  }

  /** The button's touch rect, its skill and state while the shown gauge is full; null while it is not (it takes no tap then). */
  target(): { id: string; rect: Rect; enabled: boolean; armed: boolean; pulsing: boolean } | null {
    const v = this.view, f = v && this.faces.get(v.uid);
    return v && f && v.ratio >= 1 ? { id: f.info.skill.id, rect: { ...this.rect }, enabled: v.enabled, armed: v.armed, pulsing: this.pulse !== null } : null;
  }

  /**
   * Shows the ultimate `v` (null: nobody's). With `waiting` (the player's turn waits, as the skill
   * board is told) a full, enabled button that is not armed pulses.
   */
  show(v: UltButtonView, animate: boolean, waiting = false): void {
    const t = this.theme, m = t.motion, col = t.colors, mo = this.motion;
    const before = this.view;
    this.view = v && { ...v };
    const full = v !== null && v.ratio >= 1;
    this.hit.input!.enabled = full;
    this.setPulse(waiting && full && v.enabled && !v.armed);
    if (!v) {
      this.box.setVisible(false);
      return;
    }
    this.box.setVisible(true);
    this.queue.finish(v.uid); // normally built long before
    const face = this.faces.get(v.uid);
    if (!face) return;
    this.faces.forEach(f => f.box.setVisible(f === face));
    if (animate && before && before.uid !== v.uid) {
      this.holder.setAlpha(0);
      this.scene.tweens.add({ targets: this.holder, alpha: 1, duration: mo.pace(m.panelIn.ms), ease: m.panelIn.ease });
    }
    const k = Math.max(0, Math.min(1, v.ratio));
    face.full.setVisible(full);
    this.percent.setVisible(!full).setText(`${Math.floor(k * 100)}%`);
    const key = `${full}|${v.armed}|${v.enabled}|${Math.round(k * 40)}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.frame.clear();
    g.lineStyle(7, hexToInt(col.paper), 0.22).strokeCircle(0, -20, 65);
    if (k > 0) g.lineStyle(v.armed ? 12 : 8, hexToInt(full ? col.surge : col.ice))
      .beginPath().arc(0, -20, 65, -Math.PI / 2, Math.PI * (2 * k - 0.5)).strokePath();
    this.holder.setAlpha(full && !v.enabled && !v.armed ? 0.75 : 1);
  }

  /** Prepare the name once and the ready label inside the ring. */
  private build(f: UltFace): void {
    const t = this.theme, col = t.colors;
    const title = addText(this.scene, t, 'labelSmall', '필살기', col.surge).setOrigin(0.5).setY(-20);
    const name = addText(this.scene, t, 'labelSmall', '', col.paper).setOrigin(0.5).setY(73);
    fitText(name, f.skill.name, { w: this.rect.w - 10, h: 36 });
    const full = this.scene.add.container(0, 0, [title]).setVisible(false);
    const box = this.scene.add.container(0, 0, [name, full]).setVisible(false);
    this.holder.add(box);
    this.faces.set(f.uid, { box, full, info: f });
  }

  /** The "it is ready" cue: the button breathes to BoardMotion pulseScale. */
  private setPulse(on: boolean): void {
    if (on === (this.pulse !== null)) return;
    this.pulse?.remove();
    this.pulse = null;
    this.holder.setScale(1);
    this.frame.setScale(1);
    if (!on) return;
    const m = this.theme.motion.turnPulse;
    this.pulse = this.scene.tweens.add({ targets: [this.holder, this.frame], scale: this.motion.pulseScale, duration: m.ms / 2, ease: m.ease, yoyo: true, repeat: -1 });
  }
}
