// UltButton: the ultimate button right over the battle's skill board (spec 2026-12-20-battle-
// ultimate §2, docs/ui/ui-direction.md §3.8): the board's width, 56 tall, a `gold` blade (the 12°
// parallelogram, shape slantDeg) with dark lettering — "필살기", the ultimate's name, and its effect
// at the right ("적 1명 · 피해"). Its own look: no other control is a gold blade. It is there while the
// shown ally's gauge is full: it rises in over panelIn (from BoardMotion inPx below) and drops out
// over panelOut. Pressed, the ultimate arms like a skill: a `text` edge round the blade. It takes
// taps only on the player's turn (the battle disables it while others act, while paused, and so
// on: the board's rules); disabled it dims like a skill cell; while the turn waits it pulses with
// the usable cells (turnPulse). Made once; each ultimate's two texts (its name and effect) are
// built after the battle opens, a step a frame (prepare / update, BuildQueue), so the button first
// showing — or showing another ally's ultimate — renders no text (battle feel findings P3).
import * as Phaser from 'phaser';
import { skillEffect } from '../core/labels';
import type { SkillDef } from '../core/types';
import { brighten, hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { bladePoints, insetPolygon, slantOffset } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import type { BoardMotion } from './SkillBoard';

/** What the button shows: the ultimate, whether it takes taps, whether it is armed; null hides it. */
export type UltButtonView = { skill: SkillDef; enabled: boolean; armed: boolean } | null;

/** The ultimate button at `rect` (world px). */
export class UltButton {
  private readonly box: Phaser.GameObjects.Container;
  private readonly face: Phaser.GameObjects.Container;
  private readonly g: Phaser.GameObjects.Graphics;
  /** Where an ultimate's name starts (after "필살기"). */
  private readonly nameX: number;
  /** Each ultimate's name and effect texts (hidden but the shown one's), by skill id. */
  private readonly labels = new Map<string, Phaser.GameObjects.Text[]>();
  private readonly queue = new BuildQueue<string>(() => performance.now());
  private readonly hit: Phaser.GameObjects.Zone;
  private view: UltButtonView = null;
  /** What the face was last drawn for (skill id and armed), so an unchanged face is not redrawn. */
  private drawn = '';
  private shown = false;
  private pulse: Phaser.Tweens.Tween | null = null;
  /** The face's rise, drop or dim under way. */
  private move: Phaser.Tweens.Tween | null = null;

  /** Makes the button (hidden) at `depth`; `onTap` gets the ultimate's skill id when it takes the tap. */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly rect: Rect,
    depth: number,
    onTap: (id: string) => void,
    private readonly motion: BoardMotion,
  ) {
    const t = theme, sp = t.space, ink = t.colors.bg, w = rect.w, h = rect.h;
    const lean = slantOffset(h, t.shape.slantDeg);
    this.box = scene.add.container(rect.x + w / 2, rect.y + h / 2).setDepth(depth).setVisible(false);
    this.g = scene.add.graphics();
    const title = addText(scene, t, 'labelSmall', '필살기', ink).setOrigin(0, 0.5).setPosition(-w / 2 + lean + sp[4], 0);
    this.nameX = title.x + title.width + sp[5];
    this.face = scene.add.container(0, 0, [this.g, title]);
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
      if (this.view?.enabled) onTap(this.view.skill.id);
    });
    this.box.add([this.face, this.hit]);
  }

  /** Queues the texts of these ultimates, to be built a step at a time (update()). */
  prepare(skills: readonly SkillDef[]): void {
    for (const k of skills) {
      if (this.labels.has(k.id)) continue;
      const texts: Phaser.GameObjects.Text[] = [];
      this.labels.set(k.id, texts);
      this.queue.add(() => this.addLabel(texts, k), k.id);
    }
  }

  /** Builds the next texts within `budgetMs` (call once a frame, not in the frame the battle opens in). */
  update(budgetMs: number): void {
    if (this.queue.left > 0) this.queue.run(budgetMs);
  }

  /** The button's touch rect, its skill and state (and whether it pulses the "your turn" cue) while it is there; null while hidden. */
  target(): { id: string; rect: Rect; enabled: boolean; armed: boolean; pulsing: boolean } | null {
    const v = this.view;
    return v && { id: v.skill.id, rect: { ...this.rect }, enabled: v.enabled, armed: v.armed, pulsing: this.pulse !== null };
  }

  /**
   * Shows the ultimate `v` (null hides it). With `animate` the button rises in or drops out; what
   * it takes changes at once (a hidden or disabled button takes no tap). With `waiting` (the
   * player's turn waits and nothing is armed, as the skill board is told) an enabled button pulses.
   */
  show(v: UltButtonView, animate: boolean, waiting = false): void {
    const m = this.theme.motion, mo = this.motion, on = v !== null;
    this.view = v;
    this.hit.input!.enabled = on;
    this.setPulse(waiting && v !== null && v.enabled && !v.armed);
    if (v) this.draw(v);
    if (on !== this.shown) {
      this.shown = on;
      if (!animate) {
        this.move?.remove();
        this.move = null;
        this.box.setVisible(on);
        this.face.setY(0).setAlpha(on ? this.alphaOf(v) : 0);
        return;
      }
      if (on) {
        this.box.setVisible(true);
        this.face.setY(mo.inPx).setAlpha(0);
        this.moveTo({ y: 0, alpha: this.alphaOf(v) }, mo.pace(m.panelIn.ms), m.panelIn.ease);
      } else {
        this.moveTo({ y: mo.outPx, alpha: 0 }, mo.pace(m.panelOut.ms), m.panelOut.ease, () => this.box.setVisible(false));
      }
      return;
    }
    // Shown and staying: a dim or a brighten (taking the face the rest of the way up if it cuts the entrance short).
    const alpha = this.alphaOf(v);
    if (on && (this.move || this.face.alpha !== alpha || this.face.y !== 0)) {
      if (animate) this.moveTo({ y: 0, alpha }, mo.pace(m.dim.ms), m.dim.ease);
      else this.face.setY(0).setAlpha(alpha);
    }
  }

  /** One y / alpha move of the face (the last one wins); `rested` is told when it ends. */
  private moveTo(to: { y: number; alpha: number }, ms: number, ease: string, done?: () => void): void {
    this.move?.remove();
    this.move = this.scene.tweens.add({
      targets: this.face, ...to, duration: Math.max(1, ms), ease,
      onComplete: () => {
        this.move = null;
        done?.();
        this.motion.rested?.();
      },
    });
  }

  private alphaOf(v: UltButtonView): number {
    return !v || v.enabled || v.armed ? 1 : this.theme.shape.disabledAlpha;
  }

  /** The blade: gold face with an engraved inner line; armed, a `text` edge round it and a brighter face. */
  private draw(v: NonNullable<UltButtonView>): void {
    const key = `${v.skill.id}|${v.armed}`;
    if (key === this.drawn) return;
    const first = this.drawn.split('|')[0] !== v.skill.id;
    this.drawn = key;
    const t = this.theme, col = t.colors, sh = t.shape, w = this.rect.w, h = this.rect.h;
    const outer = bladePoints(w, h, slantOffset(h, sh.slantDeg)).map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
    const g = this.g;
    g.clear();
    g.fillStyle(hexToInt(v.armed ? brighten(col.gold, sh.pressBrighten) : col.gold)).fillPoints(vecs(outer), true);
    g.lineStyle(sh.edge, hexToInt(col.bg), sh.disabledAlpha).strokePoints(vecs(insetPolygon(outer, 2 * sh.edge)), true);
    if (v.armed) g.lineStyle(2 * sh.edge, hexToInt(col.text)).strokePoints(vecs(outer), true);
    if (first) {
      if (!this.labels.has(v.skill.id)) this.prepare([v.skill]);
      this.queue.finish(v.skill.id); // normally built long before
      this.labels.forEach((texts, id) => texts.forEach(x => x.setVisible(id === v.skill.id)));
    }
  }

  /** One ultimate's texts: its name after "필살기", its effect at the right end (hidden). */
  private addLabel(texts: Phaser.GameObjects.Text[], k: SkillDef): void {
    const t = this.theme, ink = t.colors.bg, edge = this.rect.w / 2 - slantOffset(this.rect.h, t.shape.slantDeg) - t.space[4];
    texts.push(
      addText(this.scene, t, 'labelSmall', k.name, ink).setOrigin(0, 0.5).setPosition(this.nameX, 0).setVisible(false),
      addText(this.scene, t, 'caption', skillEffect(k), ink).setOrigin(1, 0.5).setPosition(edge, 0).setVisible(false),
    );
    this.face.add(texts);
  }

  /** The "your turn" cue, in step with the usable skill cells: the face breathes to BoardMotion pulseScale. */
  private setPulse(on: boolean): void {
    if (on === (this.pulse !== null)) return;
    this.pulse?.remove();
    this.pulse = null;
    this.face.setScale(1);
    if (!on) return;
    const m = this.theme.motion.turnPulse;
    this.pulse = this.scene.tweens.add({ targets: this.face, scale: this.motion.pulseScale, duration: m.ms, ease: m.ease, yoyo: true, repeat: -1 });
  }
}
