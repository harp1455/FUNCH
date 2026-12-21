// UnitFigure: one unit on the battle field (docs/ui/ui-direction.md §3.8). An ally is a card: its
// picture (battle picture, else standing; else a placeholder bust) inside the panel frame with its
// name on a dark band at the bottom, baked once per picture and size into one texture. An enemy is
// its body (a hunched beast placeholder) over a shadow; it is named under its bar. Bodies are
// textures shown as images (battle feel findings P4: a Graphics is re-triangulated every frame),
// so a hit can flash the body white with a tint fill. Each has a tap zone over its body.
// The figure stands on its feet: its container sits at the middle of the slot's bottom edge, so
// the "ready" pose grows it upward and a fallen unit sinks into the ground.
// Reactions (§3.3, durations already at the battle's speed via `ms`): ready (motion ready, to
// config fxReadyScale), knockback (knockback out, recover back), KO (koSink: sinks config
// fxKoSinkPx and fades to frameLineAlpha).
import * as Phaser from 'phaser';
import { coverCrop } from '../ui/art';
import { drawBust } from '../ui/backdrop';
import { hexToInt, mix, rgba } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { HAIRLINE, framePoints, insetPolygon } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** Baked textures are drawn at this many texels per world px, so they stay sharp on a 2400-wide screen. */
const BAKE = 2;

/** The dark band behind a card's name: this share of the card's height, at the bottom. */
const NAME_BAND = 0.3;

/** A point in world px. */
type Pt = { x: number; y: number };

/** A picture a card can draw: its pixels and their size. */
type Picture = { src: CanvasImageSource; w: number; h: number };

/** One unit's figure on the field. */
export class UnitFigure {
  /** The figure: moves (lunge, knockback), scales (ready) and fades (KO). Its origin is the feet. */
  readonly box: Phaser.GameObjects.Container;
  /** The body: the picture or the silhouette (flashes white on a hit). */
  readonly body: Phaser.GameObjects.Image;
  /** The picture the body shows (an ally's card), or null for a placeholder. */
  readonly art: string | null;
  /** True once the unit has fallen and its figure has sunk. */
  down = false;

  /**
   * Makes the figure in `parent` (the field) for the unit in `slot` (world px, top-left); taps
   * on it call `onTap`. `art` is a loaded texture for an ally's card (null, or one a canvas cannot
   * draw: the placeholder bust).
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
    const parts: Phaser.GameObjects.GameObject[] = [];
    const pic = side === 'ally' && art ? this.picture(art) : null;
    this.art = pic ? art : null;
    if (side === 'ally') {
      const bust = mix(col.bg, col.panelEdge, 0.42);
      this.body = scene.add.image(0, 0, this.card(w, h, this.art, pic, bust)).setOrigin(0.5, 1).setScale(1 / BAKE);
      const label = addText(scene, t, 'caption', name, col.text).setOrigin(0.5, 1).setPosition(0, -sp[3]);
      parts.push(this.body, label);
    } else {
      const color = mix(col.bg, col.danger, 0.3);
      const shadow = scene.add.image(0, 0, this.bake(`battle-shadow-${w}`, w * 0.8, sp[5], g => {
        g.fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillEllipse(w * 0.4 * BAKE, (sp[5] / 2) * BAKE, w * 0.8 * BAKE, sp[5] * BAKE);
      })).setScale(1 / BAKE);
      this.body = scene.add.image(0, 0, this.bake(`battle-enemy-${w}x${h}-${color.slice(1)}`, w, h, g => {
        drawBeast(g, w * BAKE, h * BAKE, color);
      })).setOrigin(0.5, 1).setScale(1 / BAKE);
      parts.push(shadow, this.body);
    }
    const hit = scene.add.zone(0, -h / 2, w, h).setInteractive({ useHandCursor: true });
    hit.on('pointerup', onTap);
    this.box.add([...parts, hit]);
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

  /**
   * Bakes an ally's card, w×h world px, once per game per picture and size; returns its texture
   * key. The panel frame (§5.2: panelEdge rim, brass line inside) holds picture `art` (its pixels
   * `pic`) covering the face from the top (null: a bust in `bust`), under a band fading to the
   * night colour for the name. Drawn on a 2D canvas so the picture is clipped to the cut corners.
   */
  private card(w: number, h: number, art: string | null, pic: Picture | null, bust: string): string {
    const key = `battle-card-${art ?? `bust-${bust.slice(1)}`}-${w}x${h}`;
    const textures = this.scene.textures;
    if (textures.exists(key)) return key;
    const t = this.theme, sh = t.shape, col = t.colors;
    const W = Math.ceil(w * BAKE), H = Math.ceil(h * BAKE), edge = sh.edge * BAKE;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d')!;
    const trace = (pts: readonly Pt[]): void => {
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
    };
    const outer = framePoints(W, H, sh.frameCut * BAKE);
    trace(outer);
    c.fillStyle = col.panelEdge;
    c.fill();
    c.save();
    trace(insetPolygon(outer, edge));
    c.clip();
    c.fillStyle = col.panel;
    c.fillRect(0, 0, W, H);
    const drawn = pic ?? this.picture(this.bake(`battle-ally-${w}x${h}-${bust.slice(1)}`, w, h, g => {
      drawBust(g, { x: 0, y: 0, w: w * BAKE, h: h * BAKE }, bust);
    }));
    if (drawn) {
      const face = { w: W - 2 * edge, h: H - 2 * edge }, cr = coverCrop(drawn.w, drawn.h, face, 0);
      c.drawImage(drawn.src, cr.x, cr.y, cr.w, cr.h, edge, edge, face.w, face.h);
    }
    const top = H * (1 - NAME_BAND), band = c.createLinearGradient(0, top, 0, H);
    band.addColorStop(0, rgba(col.bg, 0));
    band.addColorStop(1, rgba(col.bg, sh.scrimAlpha));
    c.fillStyle = band;
    c.fillRect(0, top, W, H - top);
    c.restore();
    trace(insetPolygon(outer, (sh.frameInset + HAIRLINE / 2) * BAKE));
    c.lineWidth = HAIRLINE * BAKE;
    c.strokeStyle = rgba(col.gold, sh.frameLineAlpha);
    c.stroke();
    textures.addCanvas(key, canvas);
    return key;
  }

  /** The pixels of loaded texture `key`, if a 2D canvas can draw them (an image or a canvas). */
  private picture(key: string): Picture | null {
    if (!this.scene.textures.exists(key)) return null;
    const src = this.scene.textures.get(key).getSourceImage();
    if (!(src instanceof HTMLImageElement || src instanceof HTMLCanvasElement)) return null;
    return src instanceof HTMLImageElement ? { src, w: src.naturalWidth, h: src.naturalHeight } : { src, w: src.width, h: src.height };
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
