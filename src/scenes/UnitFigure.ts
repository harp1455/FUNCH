// UnitFigure: one unit on the battle field (docs/ui/ui-direction.md §3.8): its body (an ally's
// battle picture or standing when one is loaded, drawn at the slot's height and standing on the
// slot's bottom edge; else a placeholder: a bust for an ally, a hunched beast for an enemy), its shadow, its name
// (allies; enemies are named under their bars) and its tap zone. The silhouette and the shadow are
// drawn once per size and colour into textures and shown as images (battle feel findings P4: a
// Graphics is re-triangulated every frame), so a hit can flash the body white with a tint fill.
// The figure stands on its feet: its container sits at the middle of the slot's bottom edge, so
// the "ready" pose grows it upward and a fallen unit sinks into the ground.
// Reactions (§3.3, durations already at the battle's speed via `ms`): ready (motion ready, to
// config fxReadyScale), knockback (knockback out, recover back), KO (koSink: sinks config
// fxKoSinkPx and fades to frameLineAlpha).
import * as Phaser from 'phaser';
import { drawBust } from '../ui/backdrop';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** Baked textures are drawn at this many texels per world px, so they stay sharp on a 2400-wide screen. */
const BAKE = 2;

/** A point in world px. */
type Pt = { x: number; y: number };

/** One unit's figure on the field. */
export class UnitFigure {
  /** The figure: moves (lunge, knockback), scales (ready) and fades (KO). Its origin is the feet. */
  readonly box: Phaser.GameObjects.Container;
  /** The body: the picture or the silhouette (flashes white on a hit). */
  readonly body: Phaser.GameObjects.Image;
  /** The picture the body shows, or null for the placeholder silhouette. */
  readonly art: string | null;
  /** True once the unit has fallen and its figure has sunk. */
  down = false;

  /**
   * Makes the figure in `parent` (the field) for the unit in `slot` (world px, top-left); taps
   * on it call `onTap`. `art` is a loaded texture to show as the body (null: the placeholder).
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    readonly uid: string,
    readonly side: 'ally' | 'enemy',
    readonly slot: Rect,
    name: string,
    parent: Phaser.GameObjects.Container,
    onTap: () => void,
    art: string | null = null,
  ) {
    const t = theme, col = t.colors, sp = t.space, w = slot.w, h = slot.h;
    this.box = scene.add.container(slot.x + w / 2, slot.y + h);
    const color = side === 'ally' ? mix(col.bg, col.panelEdge, 0.42) : mix(col.bg, col.danger, 0.3);
    const shadow = scene.add.image(0, 0, this.bake(`battle-shadow-${w}`, w * 0.8, sp[5], g => {
      g.fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillEllipse(w * 0.4 * BAKE, (sp[5] / 2) * BAKE, w * 0.8 * BAKE, sp[5] * BAKE);
    })).setScale(1 / BAKE);
    this.art = art;
    if (art) {
      this.body = scene.add.image(0, 0, art).setOrigin(0.5, 1);
      this.body.setScale(h / this.body.height);
    } else {
      this.body = scene.add.image(0, 0, this.bake(`battle-${side}-${w}x${h}-${color.slice(1)}`, w, h, g => {
        if (side === 'ally') drawBust(g, { x: 0, y: 0, w: w * BAKE, h: h * BAKE }, color);
        else drawBeast(g, w * BAKE, h * BAKE, color);
      })).setOrigin(0.5, 1).setScale(1 / BAKE);
    }
    const label = addText(scene, t, 'caption', name, col.textDim).setOrigin(0.5, 1).setPosition(0, -h - sp[2]).setVisible(side === 'ally');
    const hit = scene.add.zone(0, -h / 2, w, h).setInteractive({ useHandCursor: true });
    hit.on('pointerup', onTap);
    this.box.add([shadow, this.body, label, hit]);
    parent.add(this.box);
  }

  /** Where the figure stands at rest: the middle of the slot's bottom edge (world px). */
  get home(): Pt {
    return { x: this.slot.x + this.slot.w / 2, y: this.slot.y + this.slot.h };
  }

  /** The middle of the slot (world px): where its number popups and sparks start. */
  get center(): Pt {
    return { x: this.slot.x + this.slot.w / 2, y: this.slot.y + this.slot.h / 2 };
  }

  /** Shows the unit fallen at once (a unit that starts the fight at 0 hp). */
  setDown(): void {
    this.down = true;
    this.box.setAlpha(this.theme.shape.frameLineAlpha);
  }

  /** The ready pose before acting: the figure grows to `scale` over motion ready (`on` false: back to 1). */
  ready(on: boolean, scale: number, ms: (ms: number) => number): void {
    const m = this.theme.motion.ready;
    this.scene.tweens.add({ targets: this.box, scale: on ? scale : 1, duration: ms(m.ms), ease: m.ease });
  }

  /** Pushed `px` away from its attacker (`dir` -1 left, 1 right) over motion knockback, then back over recover. */
  knockback(dir: number, px: number, ms: (ms: number) => number): void {
    const m = this.theme.motion, home = this.home;
    this.scene.tweens.killTweensOf(this.box);
    this.scene.tweens.chain({
      targets: this.box,
      tweens: [
        { x: home.x + dir * px, duration: ms(m.knockback.ms), ease: m.knockback.ease },
        { x: home.x, y: home.y, duration: ms(m.recover.ms), ease: m.recover.ease },
      ],
    });
  }

  /** The unit falls: it sinks `px` and fades to frameLineAlpha over motion koSink. */
  fall(px: number, ms: (ms: number) => number): void {
    const m = this.theme.motion.koSink, home = this.home;
    this.down = true;
    this.scene.tweens.killTweensOf(this.box);
    this.scene.tweens.add({
      targets: this.box, x: home.x, y: home.y + px, scale: 1, alpha: this.theme.shape.frameLineAlpha, duration: ms(m.ms), ease: m.ease,
    });
  }

  /** Draws `paint` (at BAKE texels per px) into texture `key` once per game; returns the key. */
  private bake(key: string, w: number, h: number, paint: (g: Phaser.GameObjects.Graphics) => void): string {
    if (this.scene.textures.exists(key)) return key;
    const g = this.scene.add.graphics();
    paint(g);
    g.generateTexture(key, Math.ceil(w * BAKE), Math.ceil(h * BAKE));
    g.destroy();
    return key;
  }
}

/** A hunched beast silhouette filling w×h from (0, 0) (placeholder enemy art): a mound with two horns. */
function drawBeast(g: Phaser.GameObjects.Graphics, w: number, h: number, color: string): void {
  const X = (f: number): number => f * w, Y = (f: number): number => f * h;
  g.fillStyle(hexToInt(color));
  g.fillEllipse(X(0.5), Y(0.72), w * 0.9, h * 0.56);
  g.fillEllipse(X(0.5), Y(0.4), w * 0.5, h * 0.3);
  g.fillPoints(vecs([{ x: X(0.3), y: Y(0.36) }, { x: X(0.18), y: Y(0.16) }, { x: X(0.4), y: Y(0.3) }]), true);
  g.fillPoints(vecs([{ x: X(0.7), y: Y(0.36) }, { x: X(0.82), y: Y(0.16) }, { x: X(0.6), y: Y(0.3) }]), true);
}
