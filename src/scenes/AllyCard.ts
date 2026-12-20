// AllyCard: one party member's status card, the same part on the run hub's party row (§3.7,
// 232×168) and the battle's ally row (§3.8, 188×168): a portrait well (bust placeholder until the
// art), the name, a status mark (shield while guarding), the HP bar (`accent2`, `danger` below
// config battleLowHpRatio) and "hp / max" in the number font. The acting member's card has the
// gold edge and rises by space[4]; a fallen member's card is dimmed with its bar empty; an empty
// slot is hatched.
import * as Phaser from 'phaser';
import { drawBust } from '../ui/backdrop';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { drawBar, drawHatch, drawIcon } from '../ui/marks';
import { insetPolygon, tagPoints } from '../ui/shapes';
import { addText, formatNumber, setTextColor } from '../ui/text';
import type { Theme } from '../ui/theme';
import { sameView } from './battleRhythm';

/** What one card shows; null is an empty slot. */
export type AllyCardView = { name: string; hp: number; max: number; guard?: boolean; acting?: boolean } | null;

/** A party member's status card; `(x, y)` is its top-left. */
export class AllyCard extends Phaser.GameObjects.Container {
  /** Width of the card face (world px). */
  readonly faceW: number;
  /** Height of the card face (world px). */
  readonly faceH: number;
  private readonly theme: Theme;
  private readonly lowRatio: number;
  private readonly baseY: number;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly nameText: Phaser.GameObjects.Text;
  private readonly hpText: Phaser.GameObjects.Text;
  private acting = false;
  /** What the card shows now (undefined before the first show), so an unchanged card is not redrawn. */
  private view: AllyCardView | undefined = undefined;

  /** Makes the card (empty) and adds it to the scene. `lowRatio` is config battleLowHpRatio. */
  constructor(scene: Phaser.Scene, theme: Theme, x: number, y: number, w: number, h: number, lowRatio: number) {
    super(scene, x, y);
    this.theme = theme;
    this.lowRatio = lowRatio;
    this.baseY = y;
    this.faceW = w;
    this.faceH = h;
    const sp = theme.space, port = this.portrait();
    this.g = scene.add.graphics();
    this.nameText = addText(scene, theme, 'labelSmall', '', theme.colors.text).setOrigin(0, 0.5)
      .setPosition(sp[3] + port + sp[3], sp[3] + port / 2);
    this.hpText = addText(scene, theme, 'numberSmall', '', theme.colors.text).setOrigin(0, 1).setPosition(sp[3], h - sp[3]);
    this.add([this.g, this.nameText, this.hpText]);
    scene.add.existing(this);
  }

  /** The world rect of the card at rest. */
  bounds(): { x: number; y: number; w: number; h: number } {
    const m = this.getWorldTransformMatrix();
    return { x: m.tx, y: m.ty - (this.y - this.baseY), w: this.faceW, h: this.faceH };
  }

  /** Shows a member (or an empty slot). The acting card rises over motion panelIn. Same view: nothing is redrawn. */
  show(v: AllyCardView): this {
    if (this.view !== undefined && sameView(this.view, v)) return this;
    this.view = v === null ? null : { ...v };
    const t = this.theme, col = t.colors, sp = t.space, sh = t.shape, g = this.g;
    const w = this.faceW, h = this.faceH, port = this.portrait();
    g.clear();
    const outer = tagPoints(w, h, sh.tagCut);
    if (!v) {
      g.fillStyle(hexToInt(col.panelEdge), sh.disabledAlpha).fillPoints(vecs(outer), true);
      g.fillStyle(hexToInt(col.bg)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
      drawHatch(g, t, { x: 0, y: 0, w, h }, sp[3]);
      this.nameText.setText('');
      this.hpText.setText('');
      this.setAlpha(1);
      this.rise(false);
      return this;
    }
    const fallen = v.hp <= 0;
    g.fillStyle(hexToInt(v.acting ? col.gold : col.panelEdge)).fillPoints(vecs(outer), true);
    g.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
    // The portrait well and its bust.
    g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.12))).fillRect(sp[3], sp[3], port, port);
    drawBust(g, { x: sp[3], y: sp[3], w: port, h: port }, mix(col.bg, col.panelEdge, 0.3));
    if (v.guard && !fallen) drawIcon(g, t, 'shield', w - sp[3] - sp[5] / 2, sp[3] + sp[5] / 2, sp[5], col.accent2);
    const ratio = v.max > 0 ? v.hp / v.max : 0;
    const barY = h - sp[3] - t.text.numberSmall.size - sp[2] - sp[2];
    drawBar(g, t, { x: sp[3], y: barY, w: w - 2 * sp[3], h: sp[2] }, ratio, ratio < this.lowRatio ? col.danger : col.accent2);
    this.nameText.setText(v.name);
    this.hpText.setText(`${formatNumber(v.hp)} / ${formatNumber(v.max)}`);
    setTextColor(this.hpText, fallen ? col.danger : col.text);
    this.setAlpha(fallen ? sh.disabledAlpha : 1);
    this.rise(v.acting === true && !fallen);
    return this;
  }

  /** The portrait well's side: what is left of the top half after the paddings. */
  private portrait(): number {
    return this.faceH / 2 - this.theme.space[3];
  }

  private rise(on: boolean): void {
    if (on === this.acting) return;
    this.acting = on;
    const m = this.theme.motion.panelIn;
    this.scene.tweens.killTweensOf(this);
    this.scene.tweens.add({ targets: this, y: this.baseY - (on ? this.theme.space[4] : 0), duration: m.ms, ease: m.ease });
  }
}

/** The colour of an augment's rarity (§3.9): common `panelEdge`, rare `gold`, epic `accent`. */
export function rarityColor(theme: Theme, rarity: 'common' | 'rare' | 'epic'): string {
  return rarity === 'epic' ? theme.colors.accent : rarity === 'rare' ? theme.colors.gold : theme.colors.panelEdge;
}
