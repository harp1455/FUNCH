// IntentBadge: the plate over an enemy's head with its next action (docs/ui/ui-direction.md §3.8):
// the element and the damage of an attack ("전체" when it reaches everyone), a shield, a cross, or
// "힘 모으기". The big attack it gathered for stands on a full `danger` plate that beats, the
// player's cue to break it or be ready to block.
import * as Phaser from 'phaser';
import type { IntentView } from '../core/battleView';
import { drawElement, drawFlame } from '../ui/battleMarks';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { drawIcon } from '../ui/marks';
import { insetPolygon, platePoints } from '../ui/shapes';
import { addText, setTextColor } from '../ui/text';
import type { Theme } from '../ui/theme';

/** One enemy's badge at `rect` (world px), hidden until show(). */
export class IntentBadge {
  readonly text: Phaser.GameObjects.Text;
  private readonly box: Phaser.GameObjects.Container;
  private readonly face: Phaser.GameObjects.Container;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly all: Phaser.GameObjects.Text;
  private drawn = '';
  private on = false;
  private beat: Phaser.Tweens.Tween | null = null;

  /** `inScale` is config fxBadgeInScale, `punch` fxNumberPunchScale; `ms` turns a motion time into the battle's speed. */
  constructor(
    private readonly scene: Phaser.Scene, private readonly theme: Theme, readonly rect: Rect, depth: number,
    private readonly inScale: number, private readonly punch: number, private readonly ms: (ms: number) => number,
  ) {
    const t = theme;
    this.g = scene.add.graphics();
    this.text = addText(scene, t, 'numberStat', '', t.colors.text).setOrigin(0.5);
    this.all = addText(scene, t, 'caption', '전체', t.colors.text).setOrigin(1, 0.5).setPosition(rect.w / 2 - t.space[4], 0).setVisible(false);
    this.face = scene.add.container(0, 0, [this.g, this.text, this.all]);
    this.box = scene.add.container(rect.x + rect.w / 2, rect.y + rect.h / 2, [this.face]).setDepth(depth).setVisible(false);
  }

  get visible(): boolean {
    return this.box.visible;
  }

  /** Shows the next action, or hides (null). With `moving` it comes, goes and changes in motion. */
  show(iv: IntentView | null, moving: boolean): void {
    this.toggle(iv !== null, moving);
    if (!iv) return;
    const t = this.theme, col = t.colors, sp = t.space, { w, h } = this.rect;
    const word = iv.kind === 'attack' ? String(iv.damage ?? '') : iv.kind === 'heal' ? '회복' : iv.kind === 'charge' ? '힘 모으기' : '방어';
    const key = `${iv.kind}|${iv.element ?? ''}|${iv.all}|${iv.big}`;
    if (key !== this.drawn) {
      this.drawn = key;
      const edge = iv.kind === 'attack' ? col.danger : iv.kind === 'charge' ? col.accent : iv.kind === 'heal' ? col.accent2 : col.panelEdge;
      const outer = platePoints(w, h, t.shape.plateCut).map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
      const g = this.g.clear(), ink = iv.big ? col.text : iv.kind === 'guard' ? col.text : edge;
      g.fillStyle(hexToInt(edge)).fillPoints(vecs(outer), true);
      g.fillStyle(hexToInt(iv.big ? col.danger : col.panel)).fillPoints(vecs(insetPolygon(outer, iv.big ? 3 : t.shape.edge)), true);
      if (iv.big) g.lineStyle(2, hexToInt(col.text), 0.7).strokePoints(vecs(insetPolygon(outer, 5)), true, true);
      const ix = -w / 2 + sp[4] + 14;
      if (iv.kind === 'attack' && iv.element) drawElement(g, iv.element, ix, 0, 30, ink);
      else if (iv.kind === 'charge') drawFlame(g, ix, 0, 30, ink);
      else drawIcon(g, t, iv.kind === 'attack' ? 'sword' : iv.kind === 'heal' ? 'cross' : 'shield', ix, 0, 28, ink);
      this.all.setVisible(iv.all && iv.kind === 'attack');
      setTextColor(this.text, ink);
      this.text.setX(iv.all && iv.kind === 'attack' ? 0 : sp[4]);
      this.beat?.remove();
      this.beat = null;
      this.face.setScale(1);
      if (iv.big) this.beat = this.scene.tweens.add({ targets: this.face, scale: 1.1, duration: t.motion.turnPulse.ms / 2, ease: t.motion.turnPulse.ease, yoyo: true, repeat: -1 });
    }
    if (this.text.text === word) return;
    const changed = moving && this.text.text !== '', m = t.motion.numberPunch;
    this.text.setText(word).setScale(1);
    const room = w - 2 * sp[4] - 34 - (this.all.visible ? 2 * this.all.width : 0);
    const fit = Math.min(1, room / this.text.width);
    this.scene.tweens.killTweensOf(this.text);
    this.text.setScale(changed ? fit * this.punch : fit);
    if (changed) this.scene.tweens.add({ targets: this.text, scale: fit, duration: this.ms(m.ms), ease: m.ease });
  }

  /** The badge comes (grows in over badgeIn) or goes (fades over panelOut); before the fight runs it just shows or hides. */
  private toggle(on: boolean, moving: boolean): void {
    if (on === this.on) return;
    this.on = on;
    const m = this.theme.motion, box = this.box;
    this.scene.tweens.killTweensOf(box);
    if (!moving) {
      box.setVisible(on).setAlpha(1).setScale(1);
    } else if (on) {
      box.setVisible(true).setAlpha(0).setScale(this.inScale);
      this.scene.tweens.add({ targets: box, alpha: 1, scale: 1, duration: this.ms(m.badgeIn.ms), ease: m.badgeIn.ease });
    } else {
      this.scene.tweens.add({ targets: box, alpha: 0, duration: this.ms(m.panelOut.ms), ease: m.panelOut.ease, onComplete: () => box.setVisible(false) });
    }
  }
}
