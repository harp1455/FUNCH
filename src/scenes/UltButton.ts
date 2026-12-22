// UltButton: the acting ally's ultimate (spec 2026-12-20-battle-ultimate §2, docs/ui/ui-direction.md
// §3.8), the largest thing on the HUD: a slanted frame holding his cut-in picture. It is dark while
// the gauge fills — a gold light rises through it with the share filled — and at full it lights up
// with a gold frame and "필살기", and takes taps: pressed, the ultimate arms like a skill. It takes
// taps only on the player's turn (the battle disables it while others act, while paused, and so
// on: the board's rules). Each ally's face is baked and its texts are built after the battle opens,
// a step a frame (prepare / update, BuildQueue), so a turn passing on renders no text.
import * as Phaser from 'phaser';
import { skillEffect } from '../core/labels';
import type { SkillDef } from '../core/types';
import { BAKE, bake, paintFace, pictureOf } from '../ui/bake';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { bladePoints, insetPolygon, slantOffset, type Pt } from '../ui/shapes';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import type { BoardMotion } from './SkillBoard';

/** Whose ultimate it is, and the picture behind it (art keys: his cut-in, else his bust, or null). */
export type UltFace = { uid: string; char: string; skill: SkillDef; art: string | null; focusY: number };

/** What the button shows: whose, how full the gauge is (0..1), whether it takes taps, whether it is armed. */
export type UltButtonView = { uid: string; ratio: number; enabled: boolean; armed: boolean } | null;

type Face = { box: Phaser.GameObjects.Container; dark: Phaser.GameObjects.Image; lit: Phaser.GameObjects.Image; full: Phaser.GameObjects.Container; info: UltFace };

/** The ultimate button at `rect` (world px). */
export class UltButton {
  private readonly box: Phaser.GameObjects.Container;
  private readonly holder: Phaser.GameObjects.Container;
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly percent: Phaser.GameObjects.Text;
  private readonly outer: Pt[];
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
    this.outer = bladePoints(w, h, slantOffset(h, t.shape.slantDeg)).map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
    this.box = scene.add.container(rect.x + w / 2, rect.y + h / 2).setDepth(depth);
    this.holder = scene.add.container(0, 0);
    this.frame = scene.add.graphics();
    this.percent = addText(scene, t, 'numberStat', '', t.colors.gold).setOrigin(1, 1).setPosition(w / 2 - slantOffset(h, t.shape.slantDeg) - t.space[4], h / 2 - t.space[4]);
    this.percent.setStroke(t.colors.bg, 6);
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
    // The lit picture shows from the bottom up to the gauge's level.
    const k = Math.max(0, Math.min(1, v.ratio)), H = this.rect.h * BAKE;
    face.lit.setCrop(0, H * (1 - k), this.rect.w * BAKE, H * k).setAlpha(full ? 1 : 0.55);
    face.full.setVisible(full);
    this.percent.setVisible(!full).setText(`${Math.floor(k * 100)}%`);
    const key = `${full}|${v.armed}|${v.enabled}|${Math.round(k * 40)}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.frame.clear();
    if (v.armed) g.lineStyle(10, hexToInt(col.gold), 0.4).strokePoints(vecs(insetPolygon(this.outer, -5)), true, true);
    g.lineStyle(v.armed ? 6 : full ? 5 : 3, hexToInt(v.armed ? col.text : full ? col.gold : col.panelEdge)).strokePoints(vecs(this.outer), true, true);
    if (!full && k > 0) {
      // The gauge's level: a gold line across the frame.
      const y = this.rect.h / 2 - k * this.rect.h, lean = (y / this.rect.h - 0.5) * slantOffset(this.rect.h, t.shape.slantDeg);
      const half = this.rect.w / 2 - slantOffset(this.rect.h, t.shape.slantDeg) / 2;
      g.lineStyle(3, hexToInt(col.gold)).lineBetween(-half - lean - slantOffset(this.rect.h, t.shape.slantDeg) / 2, y, half - lean - slantOffset(this.rect.h, t.shape.slantDeg) / 2, y);
    }
    this.holder.setAlpha(full && !v.enabled && !v.armed ? 0.75 : 1);
  }

  /** One ally's face: his picture dark and lit, and the words a full gauge shows. */
  private build(f: UltFace): void {
    const t = this.theme, col = t.colors, sp = t.space, w = this.rect.w, h = this.rect.h, lean = slantOffset(h, t.shape.slantDeg);
    const pts = bladePoints(w, h, lean), pic = pictureOf(this.scene, f.art);
    const tex = (lit: boolean): string => bake(this.scene, `ult-${f.char}-${pic ? f.art : 'figure'}-${lit}`, w, h, c => {
      paintFace(c, t, pts, { x: 0, y: 0, w, h }, { char: f.char, pic, focusY: f.focusY });
      c.globalCompositeOperation = 'source-atop';
      if (!lit) {
        // Unlit: grey and dark.
        c.globalCompositeOperation = 'saturation';
        c.fillStyle = '#000';
        c.globalAlpha = 0.85;
        c.fillRect(0, 0, w, h);
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-atop';
        c.fillStyle = 'rgba(15,13,11,0.62)';
        c.fillRect(0, 0, w, h);
      }
      const band = c.createLinearGradient(0, h * 0.5, 0, h);
      band.addColorStop(0, 'rgba(15,13,11,0)');
      band.addColorStop(1, 'rgba(15,13,11,0.92)');
      c.fillStyle = band;
      c.fillRect(0, h * 0.5, w, h * 0.5);
      // Some browsers paint blends outside the clip: keep the blade's shape.
      c.globalCompositeOperation = 'destination-in';
      c.fillStyle = '#000';
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fill();
    });
    const img = (lit: boolean): Phaser.GameObjects.Image => this.scene.add.image(0, 0, tex(lit)).setScale(1 / BAKE);
    const dark = img(false), lit = img(true);
    const x = -w / 2 + sp[5];
    const title = addText(this.scene, t, 'label', '필살기', col.gold).setOrigin(0, 1).setPosition(x + 8, h / 2 - sp[4] - 62);
    const name = addText(this.scene, t, 'labelSmall', '', col.text).setOrigin(0, 1).setPosition(x, h / 2 - sp[4] - 28);
    fitText(name, f.skill.name, { w: w - lean - 2 * sp[5], h: 34 });
    const effect = addText(this.scene, t, 'caption', '', col.text).setOrigin(0, 1).setPosition(x - 4, h / 2 - sp[2]);
    fitText(effect, skillEffect(f.skill), { w: w - lean - sp[6], h: 32 }, 0.6);
    for (const s of [title, name, effect]) s.setStroke(col.bg, 5);
    const full = this.scene.add.container(0, 0, [title, name, effect]).setVisible(false);
    const box = this.scene.add.container(0, 0, [dark, lit, full]).setVisible(false);
    this.holder.add(box);
    this.faces.set(f.uid, { box, dark, lit, full, info: f });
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
