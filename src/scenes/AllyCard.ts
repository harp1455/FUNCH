// AllyCard: one party member's status card, the same part on the run hub's party row (§3.7,
// 232×168) and the battle's ally row (§3.8, 188×168): a portrait well (the character's bust, else
// the top of the standing, else a placeholder bust; src/ui/art.ts faceArt), the name, a status mark (shield while guarding), the HP bar (`accent2`, `danger` below
// config battleLowHpRatio; an HpMeter) and "hp / max" in the number font. The acting member's card
// has the gold edge and rises by space[4]; a fallen member's card is dimmed with its bar empty; an
// empty slot is hatched. In the battle (a `pace` given) an hp change plays — the bar's ghost drains
// and the number counts — and a struck member's card flinches with a `danger` edge (flinch()); the
// rise goes at the battle's speed. A battle card made with the gauge (spec 2026-12-20-battle-
// ultimate §2) has the ultimate gauge under the hp bar: a thin `gold` bar that grows over hpDrain;
// full, the card's edge breathes `gold` (motion blink) and a "필살" tag shows over the bar.
import * as Phaser from 'phaser';
import { faceArt, textureResolver } from '../ui/art';
import { addCoverArt } from '../ui/artImage';
import { drawBust } from '../ui/backdrop';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { drawHatch, drawIcon } from '../ui/marks';
import { insetPolygon, tagPoints } from '../ui/shapes';
import { addText, setTextColor } from '../ui/text';
import type { Theme } from '../ui/theme';
import { sameView, shakeOffset } from './battleRhythm';
import { HpMeter, type MeterPace } from './HpMeter';

/**
 * What one card shows; null is an empty slot. `char` (the character id) picks the portrait.
 * `ult` / `ultMax` are the member's ultimate gauge (only for a member with an ultimate, on a card
 * made with the gauge).
 */
export type AllyCardView = {
  name: string; char?: string; hp: number; max: number; guard?: boolean; acting?: boolean; ult?: number; ultMax?: number;
} | null;

/** The ultimate gauge's parts on a card: the track, the gold fill, the full card's tag and breathing edge. */
type Gauge = {
  track: Phaser.GameObjects.Rectangle; fill: Phaser.GameObjects.Rectangle; tag: Phaser.GameObjects.Text; glow: Phaser.GameObjects.Graphics;
  shown: number | null; growing: Phaser.Tweens.Tween | null; breathing: Phaser.Tweens.Tween | null;
};

/** A party member's status card; `(x, y)` is its top-left. */
export class AllyCard extends Phaser.GameObjects.Container {
  /** Width of the card face (world px). */
  readonly faceW: number;
  /** Height of the card face (world px). */
  readonly faceH: number;
  private readonly theme: Theme;
  private readonly lowRatio: number;
  private readonly baseX: number;
  private readonly baseY: number;
  private readonly g: Phaser.GameObjects.Graphics;
  /** The `danger` edge a hit flashes (drawn once, shown by flinch()). */
  private readonly hurt: Phaser.GameObjects.Graphics;
  private readonly nameText: Phaser.GameObjects.Text;
  private readonly hpText: Phaser.GameObjects.Text;
  private readonly meter: HpMeter;
  private acting = false;
  /** What the card shows now (undefined before the first show), so an unchanged card is not redrawn. */
  private view: AllyCardView | undefined = undefined;
  /** What the card face (everything but the hp) was last drawn for. */
  private face = '';
  private flinching: Phaser.Tweens.Tween | null = null;
  /** The ultimate gauge (a card made with `gauge`), else null. */
  private readonly gauge: Gauge | null = null;
  /** The portrait picture in the well, or null while the placeholder bust shows. */
  private portraitImg: Phaser.GameObjects.Image | null = null;

  /**
   * Makes the card (empty) and adds it to the scene. `lowRatio` is config battleLowHpRatio.
   * `pace` (the battle's) makes hp changes play and the rise go at the battle's speed. With
   * `gauge` the hp bar moves up by space[1] twice to make room for the ultimate gauge under it.
   */
  constructor(scene: Phaser.Scene, theme: Theme, x: number, y: number, w: number, h: number, lowRatio: number, private readonly pace: MeterPace | null = null, gauge = false) {
    super(scene, x, y);
    this.theme = theme;
    this.lowRatio = lowRatio;
    this.baseX = x;
    this.baseY = y;
    this.faceW = w;
    this.faceH = h;
    const sp = theme.space, port = this.portrait();
    this.g = scene.add.graphics();
    this.nameText = addText(scene, theme, 'labelSmall', '', theme.colors.text).setOrigin(0, 0.5)
      .setPosition(sp[3] + port + sp[3], sp[3] + port / 2);
    this.hpText = addText(scene, theme, 'numberSmall', '', theme.colors.text).setOrigin(0, 1).setPosition(sp[3], h - sp[3]);
    const barY = h - sp[3] - theme.text.numberSmall.size - sp[2] - sp[2] - (gauge ? 2 * sp[1] : 0);
    this.meter = new HpMeter(scene, theme, { x: sp[3], y: barY, w: w - 2 * sp[3], h: sp[2] }, this.hpText, null);
    this.hurt = scene.add.graphics().setAlpha(0);
    this.hurt.lineStyle(2 * theme.shape.edge, hexToInt(theme.colors.danger)).strokePoints(vecs(tagPoints(w, h, theme.shape.tagCut)), true);
    const extra: Phaser.GameObjects.GameObject[] = [];
    if (gauge) {
      const col = theme.colors, gy = barY + sp[2] + sp[1];
      const bar = (color: string, alpha: number): Phaser.GameObjects.Rectangle =>
        scene.add.rectangle(sp[3], gy, w - 2 * sp[3], sp[1], hexToInt(color), alpha).setOrigin(0, 0).setVisible(false);
      const glow = scene.add.graphics().setAlpha(0);
      glow.lineStyle(2 * theme.shape.edge, hexToInt(col.gold)).strokePoints(vecs(tagPoints(w, h, theme.shape.tagCut)), true);
      this.gauge = {
        track: bar(col.text, theme.shape.frameLineAlpha / 2), fill: bar(col.gold, 1).setScale(0, 1),
        tag: addText(scene, theme, 'caption', '필살', col.gold).setOrigin(1, 1).setPosition(w - sp[3], barY - sp[1]).setVisible(false),
        glow, shown: null, growing: null, breathing: null,
      };
      extra.push(this.gauge.track, this.gauge.fill, this.gauge.tag);
    }
    this.add([this.g, ...(this.gauge ? [this.gauge.glow] : []), ...this.meter.parts, ...extra, this.nameText, this.hpText, this.hurt]);
    scene.add.existing(this);
  }

  /** The world rect of the card at rest. */
  bounds(): { x: number; y: number; w: number; h: number } {
    const m = this.getWorldTransformMatrix();
    return { x: m.tx - (this.x - this.baseX), y: m.ty - (this.y - this.baseY), w: this.faceW, h: this.faceH };
  }

  /**
   * Shows a member (or an empty slot). The acting card rises over motion panelIn. Same view:
   * nothing is redrawn; only the hp changed: only the bar and the number move.
   */
  show(v: AllyCardView): this {
    if (this.view !== undefined && sameView(this.view, v)) return this;
    const before = this.view;
    this.view = v === null ? null : { ...v };
    const t = this.theme, col = t.colors, sp = t.space, sh = t.shape, g = this.g;
    const w = this.faceW, h = this.faceH, port = this.portrait();
    const fallen = v !== null && v.hp <= 0;
    const face = v === null ? '' : JSON.stringify([v.name, v.char ?? '', v.guard === true, v.acting === true, fallen]);
    const redraw = face !== this.face || before === undefined;
    this.face = face;
    const outer = tagPoints(w, h, sh.tagCut);
    if (!v) {
      g.clear();
      g.fillStyle(hexToInt(col.panelEdge), sh.disabledAlpha).fillPoints(vecs(outer), true);
      g.fillStyle(hexToInt(col.bg)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
      drawHatch(g, t, { x: 0, y: 0, w, h }, sp[3]);
      this.setPortrait(null);
      this.meter.parts.forEach(p => p.setVisible(false));
      this.nameText.setText('');
      this.hpText.setText('');
      this.setAlpha(1);
      this.rise(false);
      this.showGauge(null, false);
      return this;
    }
    if (redraw) {
      g.clear();
      g.fillStyle(hexToInt(v.acting ? col.gold : col.panelEdge)).fillPoints(vecs(outer), true);
      g.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
      // The portrait well and its picture (or the placeholder bust).
      g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.12))).fillRect(sp[3], sp[3], port, port);
      const pick = v.char ? faceArt(textureResolver(this.scene.textures), v.char) : null;
      if (!pick) drawBust(g, { x: sp[3], y: sp[3], w: port, h: port }, mix(col.bg, col.panelEdge, 0.3));
      this.setPortrait(pick);
      if (v.guard && !fallen) drawIcon(g, t, 'shield', w - sp[3] - sp[5] / 2, sp[3] + sp[5] / 2, sp[5], col.accent2);
    }
    const ratio = v.max > 0 ? v.hp / v.max : 0;
    this.meter.parts.forEach(p => p.setVisible(true));
    // An hp change plays only in the battle, and only from a member already shown.
    this.meter.set(v.hp, v.max, ratio < this.lowRatio ? col.danger : col.accent2, before ? this.pace : null);
    this.nameText.setText(v.name);
    setTextColor(this.hpText, fallen ? col.danger : col.text);
    this.setAlpha(fallen ? sh.disabledAlpha : 1);
    this.rise(v.acting === true && !fallen);
    this.showGauge(v.ultMax !== undefined && v.ultMax > 0 ? { ult: v.ult ?? 0, max: v.ultMax } : null, fallen, before !== null && before !== undefined);
    return this;
  }

  /** The texture the portrait well shows, or null for the placeholder (published for the checks). */
  get portraitArt(): string | null {
    return this.portraitImg?.texture.key ?? null;
  }

  /** Puts `pick` in the portrait well over the card face (null: none), replacing what was there. */
  private setPortrait(pick: { key: string; focusY: number } | null): void {
    if (this.portraitImg && this.portraitImg.texture.key === pick?.key) return;
    this.portraitImg?.destroy();
    this.portraitImg = null;
    if (!pick) return;
    const sp = this.theme.space, port = this.portrait();
    this.portraitImg = addCoverArt(this.scene, pick, { x: sp[3], y: sp[3], w: port, h: port });
    this.addAt(this.portraitImg, this.getIndex(this.g) + 1);
  }

  /**
   * The ultimate gauge: hidden without one; the fill grows (or empties) over hpDrain at the
   * battle's pace once shown; full on a standing member, the tag shows and the edge breathes.
   */
  private showGauge(g: { ult: number; max: number } | null, fallen: boolean, moving = false): void {
    const gauge = this.gauge;
    if (!gauge) return;
    const parts = [gauge.track, gauge.fill];
    if (!g) {
      parts.forEach(p => p.setVisible(false));
      gauge.shown = null;
      this.breathe(gauge, false);
      return;
    }
    parts.forEach(p => p.setVisible(true));
    const k = Math.max(0, Math.min(1, g.ult / g.max)), m = this.theme.motion.hpDrain;
    if (gauge.shown !== k) {
      gauge.growing?.remove();
      gauge.growing = null;
      if (moving && this.pace && gauge.shown !== null) {
        gauge.growing = this.scene.tweens.add({ targets: gauge.fill, scaleX: k, duration: this.pace.pace(m.ms), ease: m.ease, onComplete: () => { gauge.growing = null; } });
      } else gauge.fill.setScale(k, 1);
      gauge.shown = k;
    }
    this.breathe(gauge, k >= 1 && !fallen);
  }

  /** The full gauge's cue: the "필살" tag and the gold edge breathing over motion blink (round trip). */
  private breathe(gauge: Gauge, on: boolean): void {
    gauge.tag.setVisible(on);
    if (on === (gauge.breathing !== null)) return;
    gauge.breathing?.remove();
    gauge.breathing = null;
    gauge.glow.setAlpha(0);
    if (!on) return;
    const m = this.theme.motion.blink;
    gauge.glow.setAlpha(this.theme.shape.disabledAlpha);
    gauge.breathing = this.scene.tweens.add({ targets: gauge.glow, alpha: 1, duration: m.ms / 2, ease: m.ease, yoyo: true, repeat: -1 });
  }

  /**
   * The card's hit (§3.8 two-beat HUD): it swings sideways `px` in `swings` half-swings over
   * motion flinch (battleRhythm shakeOffset) with the `danger` edge fading out. Needs a pace.
   */
  flinch(px: number, swings: number): void {
    if (!this.pace) return;
    const m = this.theme.motion.flinch, ms = this.pace.pace(m.ms);
    this.flinching?.remove();
    this.scene.tweens.killTweensOf(this.hurt);
    this.hurt.setAlpha(1);
    this.scene.tweens.add({ targets: this.hurt, alpha: 0, duration: ms, ease: this.theme.motion.dim.ease });
    this.flinching = this.scene.tweens.addCounter({
      from: 0, to: 1, duration: ms, ease: m.ease,
      onUpdate: c => this.setX(this.baseX + shakeOffset(c.getValue() ?? 1, px, swings).x),
      onComplete: () => { this.setX(this.baseX); this.flinching = null; },
    });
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
    this.scene.tweens.add({ targets: this, y: this.baseY - (on ? this.theme.space[4] : 0), duration: this.pace ? this.pace.pace(m.ms) : m.ms, ease: m.ease });
  }
}

/** The colour of an augment's rarity (§3.9): common `panelEdge`, rare `gold`, epic `accent`. */
export function rarityColor(theme: Theme, rarity: 'common' | 'rare' | 'epic'): string {
  return rarity === 'epic' ? theme.colors.accent : rarity === 'rare' ? theme.colors.gold : theme.colors.panelEdge;
}
