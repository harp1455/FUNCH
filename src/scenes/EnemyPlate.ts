// EnemyPlate: what the player reads under an enemy (docs/ui/ui-direction.md §3.8, spec
// 2026-12-22-battle-break §9): its name, the attack types it is weak to, its hp, and its 자세 as a
// row of diamonds that weak hits put out one by one; broken, the row turns into a gold "무너짐" band.
// While a skill is armed the plate shows what it would do here (preview): the hp and the diamonds
// that would go blink, a weakness that matches lights up, and the damage stands beside the bar.
import * as Phaser from 'phaser';
import type { Unit } from '../core/battle';
import type { AttackType } from '../core/types';
import { drawTypeMark, typeColor } from '../ui/battleMarks';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { insetPolygon, platePoints, slantOffset } from '../ui/shapes';
import { addText, fitText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { HpMeter, type MeterPace } from './HpMeter';

/** What an armed skill would do to the enemy (core previewHit). */
export type PlatePreview = { damage: number; weak: boolean; pips: number; breaks: boolean; kills: boolean };

/** A weakness mark's box, and the hp bar's height and its row in the plate. */
const MARK = 34, BAR = { y: 42, h: 16 } as const;
/** The 자세 row: its middle line, and a diamond's half width and pitch at most. */
const PIP = { y: 78, r: 9, pitch: 28 } as const;

/** One enemy's plate at `rect` (world px). */
export class EnemyPlate {
  private readonly box: Phaser.GameObjects.Container;
  private readonly marks = new Map<AttackType, Phaser.GameObjects.Graphics>();
  private readonly meter: HpMeter;
  private readonly pips: Phaser.GameObjects.Graphics;
  /** The hp and 자세 that would go, blinking (and the predicted damage). */
  private readonly loss: Phaser.GameObjects.Graphics;
  private readonly lossText: Phaser.GameObjects.Text;
  private readonly hpText: Phaser.GameObjects.Text;
  private readonly downWord: Phaser.GameObjects.Text;
  private blink: Phaser.Tweens.Tween | null = null;
  private drawnPips = '';
  private drawnLoss = '';
  private unit: Unit | null = null;

  /** Makes the plate of an enemy called `name`, weak to `weak`. */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, readonly rect: Rect, name: string, weak: readonly AttackType[], depth: number) {
    const t = theme, col = t.colors, sp = t.space, w = rect.w;
    const back = scene.add.graphics();
    const lean = slantOffset(rect.h, t.shape.slantDeg);
    back.fillStyle(hexToInt(col.bg), 0.62).fillPoints(vecs([{ x: -sp[3], y: 0 }, { x: w + sp[3], y: 0 }, { x: w + sp[3] - lean / 2, y: rect.h }, { x: -sp[3] + lean / 2, y: rect.h }]), true);
    back.fillStyle(hexToInt(col.danger), 0.9).fillRect(-sp[3], 0, w + 2 * sp[3], t.shape.edge);
    const label = addText(scene, t, 'caption', '', col.text).setOrigin(0, 0.5).setPosition(0, 22);
    fitText(label, name, { w: w - weak.length * (MARK + sp[1]) - sp[2], h: 34 });
    this.hpText = addText(scene, t, 'numberSmall', '', col.text).setOrigin(1, 0.5).setPosition(w, PIP.y);
    this.meter = new HpMeter(scene, t, { x: 0, y: BAR.y, w, h: BAR.h }, this.hpText, null, 0, false);
    this.pips = scene.add.graphics();
    this.loss = scene.add.graphics();
    this.lossText = addText(scene, t, 'numberStat', '', col.gold).setOrigin(1, 0.5).setPosition(w, PIP.y).setVisible(false);
    this.lossText.setStroke(col.bg, 6);
    this.downWord = addText(scene, t, 'caption', '무너짐', col.bg).setOrigin(0, 0.5).setPosition(sp[3], PIP.y).setVisible(false);
    this.box = scene.add.container(rect.x, rect.y, [back, label, ...this.meter.parts, this.pips, this.loss, this.downWord, this.hpText, this.lossText]).setDepth(depth);
    weak.forEach((type, i) => {
      const g = scene.add.graphics().setPosition(w - (weak.length - i) * (MARK + sp[1]) + sp[1] + MARK / 2, 21);
      const pts = platePoints(MARK, MARK, 7).map(p => ({ x: p.x - MARK / 2, y: p.y - MARK / 2 }));
      g.fillStyle(hexToInt(typeColor(t, type))).fillPoints(vecs(pts), true);
      g.fillStyle(hexToInt(col.bg)).fillPoints(vecs(insetPolygon(pts, 2)), true);
      drawTypeMark(g, type, 0, 0, MARK * 0.62, typeColor(t, type));
      this.marks.set(type, g);
      this.box.add(g);
    });
  }

  /** Shows the enemy's hp (played with `how`) and 자세; a fallen one's plate fades. */
  show(u: Unit, how: MeterPace | null): void {
    const t = this.theme, col = t.colors;
    this.unit = u;
    this.meter.set(u.hp, u.stats.hp, col.danger, how);
    const gone = u.hp <= 0;
    if (gone !== (this.box.alpha < 1)) this.scene.tweens.add({ targets: this.box, alpha: gone ? t.shape.frameLineAlpha : 1, duration: t.motion.dim.ms, ease: t.motion.dim.ease });
    this.drawPips();
  }

  /** What the armed skill (of `type`) would do here, or null for none. */
  preview(p: PlatePreview | null, type: AttackType | null): void {
    const t = this.theme, col = t.colors, u = this.unit;
    const key = p && u ? `${p.damage}|${p.pips}|${p.kills}|${u.hp}|${u.posture}|${u.broken}|${type}` : '';
    if (key === this.drawnLoss) return;
    this.drawnLoss = key;
    this.blink?.remove();
    this.blink = null;
    this.loss.clear().setAlpha(1);
    this.lossText.setVisible(p !== null);
    this.hpText.setVisible(p === null);
    this.marks.forEach((g, k) => {
      this.scene.tweens.killTweensOf(g);
      g.setScale(1);
      if (p?.weak && k === type) this.scene.tweens.add({ targets: g, scale: 1.28, duration: t.motion.turnPulse.ms / 2, ease: t.motion.turnPulse.ease, yoyo: true, repeat: -1 });
    });
    if (!p || !u) return;
    this.lossText.setText(p.kills ? '처치' : `-${formatNumber(p.damage)}`);
    const w = this.rect.w, from = Math.max(0, u.hp - p.damage) / u.stats.hp, to = u.hp / u.stats.hp;
    this.loss.fillStyle(hexToInt(col.text)).fillRect(from * w, BAR.y, (to - from) * w, BAR.h);
    if (p.pips > 0) {
      const { r, x } = this.pipAt(u.postureMax);
      for (let i = u.posture - p.pips; i < u.posture; i++) this.loss.fillPoints(vecs(diamond(x(i), PIP.y, r)), true);
    }
    this.blink = this.scene.tweens.add({ targets: this.loss, alpha: { from: 0.95, to: 0.2 }, duration: t.motion.turnPulse.ms / 2, ease: t.motion.turnPulse.ease, yoyo: true, repeat: -1 });
  }

  /** The plate's 자세 as published for the checks. */
  get posture(): { now: number; max: number; broken: boolean } | null {
    return this.unit && { now: this.unit.posture, max: this.unit.postureMax, broken: this.unit.broken };
  }

  /** Where the `max` diamonds stand: closer together when there are many. */
  private pipAt(max: number): { r: number; x: (i: number) => number } {
    const room = this.rect.w - 96, pitch = Math.min(PIP.pitch, room / Math.max(1, max)), r = Math.min(PIP.r, pitch * 0.42);
    return { r, x: i => r + 2 + i * pitch };
  }

  private drawPips(): void {
    const u = this.unit!, t = this.theme, col = t.colors, g = this.pips;
    const key = `${u.posture}/${u.postureMax}/${u.broken}/${u.hp > 0}`;
    if (key === this.drawnPips) return;
    this.drawnPips = key;
    g.clear();
    const down = u.broken && u.hp > 0;
    this.downWord.setVisible(down);
    if (down) {
      const w = this.downWord.width + 2 * t.space[3] + 10, h = 30;
      g.fillStyle(hexToInt(col.gold)).fillPoints(vecs([{ x: 0, y: PIP.y - h / 2 }, { x: w, y: PIP.y - h / 2 }, { x: w - 8, y: PIP.y + h / 2 }, { x: 0, y: PIP.y + h / 2 }]), true);
      return;
    }
    const { r, x } = this.pipAt(u.postureMax);
    for (let i = 0; i < u.postureMax; i++) {
      const pts = vecs(diamond(x(i), PIP.y, r));
      if (i < u.posture) g.fillStyle(hexToInt(col.gold)).fillPoints(pts, true);
      else g.lineStyle(2, hexToInt(col.panelEdge)).strokePoints(pts, true, true);
    }
  }
}

/** A diamond of half width `r` at (x, y). */
function diamond(x: number, y: number, r: number): { x: number; y: number }[] {
  return [{ x, y: y - r }, { x: x + r, y }, { x, y: y + r }, { x: x - r, y }];
}
