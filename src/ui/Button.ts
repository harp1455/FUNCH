// Button: the five variants of docs/ui/ui-direction.md §3.2. Hierarchy is told by SHAPE, not by
// colour alone (§1.3):
//   primary   "blade"     12° parallelogram, ember face, dark label, chevron. One per screen.
//   secondary "tag"       top-left corner cut, panel face + 2px edge (gold when selected).
//   ghost     "underline" no box: label + a short bar under it (text colour when selected).
//   danger    "notch"     both right corners cut, 8px blood band on the left, 2px blood edge;
//                         confirms only after a hold (config dangerHoldMs, 600 ms) while the
//                         fill sweeps across. A plain tap does nothing.
//   plate     "plate"     octagon (all corners cut), panel face + 2px edge, an icon (back, menu,
//                         pause) or, given no icon, a short label (AUTO, 1×). Selected: verdigris
//                         face (or the given selectedColor: the battle's lit speed half is gold).
// A secondary tile may carry a caption under its label (the lobby's 276x120 menu tiles, §3.5);
// a secondary may also set its one-line label to the left (the story's 960x96 choices, §3.11).
// States: pressed (tapDown: scale 0.96 + brightness +12%, tapUp: Back.easeOut back to 1),
// disabled (saturation 0, 42% opacity, same shape, input ignored), selected.
// The face is drawn with Graphics for now; the UI art kit (Task 17, §7.2) replaces `face` with a
// 9-slice image of the same size and the rest of the class stays as it is.
import * as Phaser from 'phaser';
import { vecs } from './draw';
import { defaultTuning, type Tuning } from '../core/tuning';
import { brighten, desaturate, hexToInt, mix } from './color';
import type { Rect } from './layout';
import {
  bladePoints, chevronPoints, clipLeftOf, insetPolygon, notchPoints, platePoints, slantOffset, tagPoints, type Pt,
} from './shapes';
import { drawIcon, type LineIcon } from './marks';
import { addText, setTextColor } from './text';
import { holdProgress } from './timing';
import { loadTheme, type ColorToken, type Theme } from './theme';

/** The five button variants, each a different shape. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'plate';

/** A tile's mark (world px square). */
const TILE_MARK = 60;

/** Icons a plate can carry (drawn placeholders until the art kit's icon sheet, §7.3). */
export type PlateIcon = 'back' | 'menu' | 'pause';

/** What a Button shows and does. */
export type ButtonOptions = {
  /** The label (display font). Keep it short: primary 2-4 characters, others 2-4 (§4.4). */
  label: string;
  /** Which of the four shapes. */
  variant: ButtonVariant;
  /** Called on release inside the button; for `danger`, once the hold completes. */
  onTap: () => void;
  /** Starts disabled: drawn grey at 42%, taps ignored. */
  disabled?: boolean;
  /** Width override (e.g. a 276x120 menu tile, a 960x96 choice). Defaults to the variant's theme size. */
  width?: number;
  /** Height override. Defaults to the variant's theme size. */
  height?: number;
  /** Primary only: a short number-font note after the label, e.g. "2/3". */
  sub?: string;
  /** Secondary only: a caption line under the label; label and caption then sit left-aligned (menu tiles). */
  caption?: string;
  /** Tiles only (a `caption`): a faint line icon on the tile's right side. */
  mark?: LineIcon;
  /** Secondary only: `left` puts a single-line label at the left padding (story choices, §3.11). Default centred. */
  align?: 'center' | 'left';
  /** Plate only: the icon drawn on the face (the label is then not shown). Without one the plate shows its label. */
  icon?: PlateIcon;
  /** Plate only: the face colour when selected (default `accent2`). */
  selectedColor?: ColorToken;
  /** The theme (injected for tests and re-skins). Defaults to data/theme.json. */
  theme?: Theme;
  /** The tuning (danger hold time). Defaults to data/config.json. */
  tuning?: Tuning;
};

/**
 * A themed button. `(x, y)` is its top-left corner, like the rects in the doc's layout tables;
 * it presses from its centre.
 *
 * @example
 * const { cta } = slots(theme);
 * const go = new Button(this, cta.x, cta.y, { label: '출격', variant: 'primary', sub: '토벌 2/3', onTap: () => this.sortie() });
 * const quit = new Button(this, 72, 936, { label: '토벌 포기', variant: 'danger', onTap: () => this.abandon() });
 * go.setDisabled(true); // e.g. "획득" before a card is picked
 */
export class Button extends Phaser.GameObjects.Container {
  /** The variant this button was made as. */
  readonly variant: ButtonVariant;
  /**
   * Width of the drawn face (world px). Not `w`: Phaser's Transform owns a position axis named
   * `w` that setPosition, copyPosition and setW write.
   */
  readonly faceW: number;
  /** Height of the drawn face (world px). */
  readonly faceH: number;
  /** Called on a completed tap (or a completed hold, for danger). */
  onTap: () => void;

  private readonly theme: Theme;
  private readonly holdMs: number;
  private readonly inner: Phaser.GameObjects.Container;
  private readonly face: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private readonly sub?: Phaser.GameObjects.Text;
  private readonly caption?: Phaser.GameObjects.Text;
  private readonly icon?: PlateIcon;
  private readonly mark?: LineIcon;
  private readonly selectedColor: ColorToken;
  private readonly align: 'center' | 'left';
  private readonly hit: Phaser.GameObjects.Zone;
  private isDisabled = false;
  private isSelected = false;
  private pressed = false;
  private heldMs = 0;
  private fill = 0;
  private confirmed = false;
  private drain?: Phaser.Tweens.Tween;

  /** Makes the button and adds it to the scene. */
  constructor(scene: Phaser.Scene, x: number, y: number, opts: ButtonOptions) {
    super(scene, x, y);
    this.theme = opts.theme ?? loadTheme();
    this.holdMs = (opts.tuning ?? defaultTuning).dangerHoldMs;
    this.variant = opts.variant;
    this.onTap = opts.onTap;
    const size = defaultSize(this.theme, opts.variant);
    this.faceW = opts.width ?? size.w;
    this.faceH = opts.height ?? size.h;
    this.align = opts.align ?? 'center';

    // Everything visible sits in `inner`, centred on the button, so the press scales from the middle.
    this.inner = scene.add.container(this.faceW / 2, this.faceH / 2);
    this.face = scene.add.graphics();
    const t = this.theme;
    const tile = opts.variant === 'secondary' && opts.caption !== undefined;
    const token = opts.variant === 'primary' || tile ? 'label' : 'labelSmall';
    this.label = addText(scene, t, token, opts.label, t.colors.text);
    if (opts.variant === 'primary' && opts.sub) this.sub = addText(scene, t, 'numberSmall', opts.sub, t.colors.bg);
    if (tile) this.mark = opts.mark;
    if (tile) this.caption = addText(scene, t, 'caption', opts.caption ?? '', t.colors.textDim);
    if (opts.variant === 'ghost') this.label.setStroke(t.colors.bg, t.shape.edge * 2); // legible over art (§3.2)
    this.selectedColor = opts.selectedColor ?? 'accent2';
    if (opts.variant === 'plate') {
      this.icon = opts.icon;
      this.label.setVisible(this.icon === undefined);
    }
    this.inner.add([this.face, this.label, ...(this.sub ? [this.sub] : []), ...(this.caption ? [this.caption] : [])]);
    this.placeLabel();

    // The touch target: the face, grown to at least touchMin each way (§3.1), centred on it.
    const touch = t.sizes.touchMin;
    this.hit = scene.add.zone(this.faceW / 2, this.faceH / 2, Math.max(this.faceW, touch), Math.max(this.faceH, touch));
    this.hit.setInteractive({ useHandCursor: true });
    this.hit.on('pointerdown', () => this.press());
    this.hit.on('pointerup', () => this.release(true));
    this.hit.on('pointerout', () => this.release(false));

    this.add([this.inner, this.hit]);
    scene.add.existing(this);
    this.once('destroy', () => { scene.tweens.killTweensOf(this.inner); this.drain?.stop(); });
    if (opts.variant === 'danger') {
      scene.events.on('update', this.tick, this);
      this.once('destroy', () => scene.events.off('update', this.tick, this));
    }
    this.setDisabled(opts.disabled ?? false);
  }

  /** True while the button ignores taps. */
  get disabled(): boolean { return this.isDisabled; }

  /** True when drawn as selected (secondary: gold edge; ghost: lit label). */
  get selected(): boolean { return this.isSelected; }

  /** Turns taps off (grey, 42% opacity, same shape) or back on. */
  setDisabled(on: boolean): this {
    this.isDisabled = on;
    if (on) this.cancelPress();
    this.hit.input!.enabled = !on;
    this.setAlpha(on ? this.theme.shape.disabledAlpha : 1);
    this.draw();
    return this;
  }

  /** Shows the selected / toggled-on look (tabs, auto and skip toggles). */
  setSelected(on: boolean): this {
    if (on === this.isSelected) return this;
    this.isSelected = on;
    this.draw();
    return this;
  }

  /** Changes a tile's caption line (secondary buttons made with a `caption`; ignored otherwise). */
  setCaption(text: string): this {
    if (!this.caption) return this;
    this.caption.setText(text);
    this.placeLabel();
    return this;
  }

  /** Primary only: changes the note after the label (does nothing on a button made without one). */
  setSub(text: string): this {
    if (!this.sub) return this;
    this.sub.setText(text);
    this.placeLabel();
    return this;
  }

  /** The note after the label, or null when the button has none. */
  get subText(): string | null {
    return this.sub?.text ?? null;
  }

  /** Changes the label. */
  setLabel(text: string): this {
    this.label.setText(text);
    this.placeLabel();
    return this;
  }

  /** The world rect the button covers: its face and its (larger) touch target. */
  bounds(): Rect {
    const m = this.getWorldTransformMatrix();
    const hw = this.hit.width, hh = this.hit.height;
    const x0 = Math.min(0, (this.faceW - hw) / 2), y0 = Math.min(0, (this.faceH - hh) / 2);
    return { x: m.tx + x0, y: m.ty + y0, w: Math.max(this.faceW, hw), h: Math.max(this.faceH, hh) };
  }

  // --- input -------------------------------------------------------------------------------

  private press(): void {
    if (this.isDisabled || this.pressed) return;
    this.pressed = true;
    this.heldMs = 0;
    this.confirmed = false;
    this.drain?.stop();
    const m = this.theme.motion.tapDown;
    this.scene.tweens.killTweensOf(this.inner);
    this.scene.tweens.add({ targets: this.inner, scale: this.theme.shape.pressScale, duration: m.ms, ease: m.ease });
    this.draw();
  }

  private release(inside: boolean): void {
    if (!this.pressed) return;
    const fire = inside && !this.isDisabled && this.variant !== 'danger';
    this.cancelPress();
    if (fire) this.onTap();
  }

  /** Ends a press without firing: the body springs back and a danger fill drains away. */
  private cancelPress(): void {
    if (!this.pressed) return;
    this.pressed = false;
    const m = this.theme.motion.tapUp;
    this.scene.tweens.killTweensOf(this.inner);
    this.scene.tweens.add({ targets: this.inner, scale: 1, duration: m.ms, ease: m.ease });
    if (this.variant === 'danger' && this.fill > 0) {
      const out = this.theme.motion.panelOut;
      this.drain = this.scene.tweens.add({
        targets: this, fill: 0, duration: out.ms, ease: out.ease, onUpdate: () => this.draw(),
      });
    }
    this.draw();
  }

  /** Danger only: grows the hold while pressed and confirms once it is full. */
  private tick(_time: number, delta: number): void {
    if (!this.pressed || this.confirmed) return;
    this.heldMs += delta;
    this.fill = holdProgress(this.heldMs, this.holdMs);
    if (this.fill >= 1) {
      this.confirmed = true;
      this.onTap();
    }
    this.draw();
  }

  // --- drawing -----------------------------------------------------------------------------

  /** A theme colour as drawn in the current state (pressed brighter, disabled grey). */
  private c(hex: string): string {
    if (this.isDisabled) return desaturate(hex);
    if (this.pressed) return brighten(hex, this.theme.shape.pressBrighten);
    return hex;
  }

  private placeLabel(): void {
    const w = this.faceW;
    const s = this.theme.space;
    if (this.variant === 'primary') {
      // Blade: label from the left, note after it, chevron at the right (§3.2, lobby preview).
      this.label.setOrigin(0, 0.5).setPosition(-w / 2 + s[8], 0);
      this.sub?.setOrigin(0, 0.5).setPosition(this.label.x + this.label.width + s[4], 0);
    } else if (this.variant === 'ghost') {
      this.label.setOrigin(0.5).setPosition(0, -s[2] / 2);
    } else if (this.variant === 'danger') {
      const band = this.theme.shape.dangerBand;
      this.label.setOrigin(0.5).setPosition(band / 2, 0);
    } else if (this.caption) {
      // Menu tile: label over caption, left-aligned, the pair centred top to bottom (§3.5).
      const top = -(this.label.height + s[2] + this.caption.height) / 2;
      this.label.setOrigin(0, 0).setPosition(-w / 2 + s[6], top);
      this.caption.setOrigin(0, 0).setPosition(this.label.x, top + this.label.height + s[2]);
    } else if (this.variant === 'secondary' && this.align === 'left') {
      this.label.setOrigin(0, 0.5).setPosition(-w / 2 + s[6], 0);
    } else {
      this.label.setOrigin(0.5).setPosition(0, 0);
    }
  }

  private draw(): void {
    const g = this.face;
    const t = this.theme, sh = t.shape, col = t.colors;
    const { faceW: w, faceH: h } = this;
    const at = (pts: Pt[]): Pt[] => pts.map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
    g.clear();
    switch (this.variant) {
      case 'primary': {
        const slant = slantOffset(h, sh.slantDeg);
        g.fillStyle(hexToInt(this.c(col.accent)));
        g.fillPoints(vecs(at(bladePoints(w, h, slant))), true);
        g.lineStyle(sh.chevronStroke, hexToInt(this.c(col.bg)));
        g.strokePoints(vecs(at(chevronPoints(w - slant / 2 - t.space[5], h / 2, sh.chevron, 'right'))), false);
        setTextColor(this.label, this.c(col.bg));
        if (this.sub) setTextColor(this.sub, this.c(col.bg));
        this.sub?.setAlpha(0.7);
        break;
      }
      case 'secondary': {
        const outer = tagPoints(w, h, sh.tagCut);
        g.fillStyle(hexToInt(this.c(this.isSelected ? col.gold : col.panelEdge)));
        g.fillPoints(vecs(at(outer)), true);
        g.fillStyle(hexToInt(this.c(col.panel)));
        g.fillPoints(vecs(at(insetPolygon(outer, sh.edge))), true);
        if (this.mark) drawIcon(g, t, this.mark, w / 2 - t.space[6] - TILE_MARK / 2, 0, TILE_MARK, this.c(this.pressed ? col.gold : mix(col.panel, col.gold, 0.42)));
        setTextColor(this.label, this.c(col.text));
        if (this.caption) setTextColor(this.caption, this.c(col.textDim));
        break;
      }
      case 'plate': {
        const outer = platePoints(w, h, sh.plateCut);
        const on = this.isSelected, lit = col[this.selectedColor];
        g.fillStyle(hexToInt(this.c(on ? lit : col.panelEdge)));
        g.fillPoints(vecs(at(outer)), true);
        g.fillStyle(hexToInt(this.c(on ? lit : col.panel)));
        g.fillPoints(vecs(at(insetPolygon(outer, sh.edge))), true);
        // The icon (§7.3 placeholder), centred on the face: a chevron "‹" for back; for menu three
        // square-ended bars, two chevron arms wide, spanning the back chevron's height (±d); for
        // pause two upright bars as tall as the menu's stack.
        const ink = hexToInt(this.c(on ? col.bg : col.text));
        const d = sh.chevron / Math.SQRT2;
        const stroke = sh.chevronStroke;
        g.lineStyle(stroke, ink);
        if (this.icon === 'back') g.strokePoints(vecs(chevronPoints(-d / 2, 0, sh.chevron, 'left')), false);
        if (this.icon === 'menu') {
          g.fillStyle(ink);
          for (const y of [-d, 0, d]) g.fillRect(-sh.chevron, y - stroke / 2, 2 * sh.chevron, stroke);
        }
        if (this.icon === 'pause') {
          g.fillStyle(ink);
          for (const x of [-d / 2, d / 2]) g.fillRect(x - stroke / 2, -d - stroke / 2, stroke, 2 * d + stroke);
        }
        setTextColor(this.label, this.c(on ? col.bg : col.text));
        break;
      }
      case 'ghost': {
        const on = this.isSelected || this.pressed;
        const ink = this.c(on ? col.text : col.textDim);
        g.fillStyle(hexToInt(ink));
        g.fillRect(-sh.ghostBarW / 2, h / 2 - sh.ghostBarH, sh.ghostBarW, sh.ghostBarH);
        setTextColor(this.label, ink);
        break;
      }
      case 'danger': {
        const outer = notchPoints(w, h, sh.notchCut);
        const e = sh.edge;
        const inner = insetPolygon(outer, [e, e, e, e, e, sh.dangerBand + e]);
        g.fillStyle(hexToInt(this.c(col.danger)));
        g.fillPoints(vecs(at(outer)), true);
        g.fillStyle(hexToInt(this.c(col.bg)));
        g.fillPoints(vecs(at(inner)), true);
        if (this.fill > 0) {
          const left = inner[0].x, right = w - e;
          // The left band "fills up" across the face (§3.2); the label turns bone to stay legible.
          g.fillStyle(hexToInt(this.c(col.danger)));
          g.fillPoints(vecs(at(clipLeftOf(inner, left + this.fill * (right - left)))), true);
        }
        setTextColor(this.label, this.c(this.pressed || this.fill > 0 ? col.text : col.danger));
        break;
      }
    }
  }
}

/** A variant's default face size from the theme (§3.2). */
function defaultSize(t: Theme, v: ButtonVariant): { w: number; h: number } {
  const s = t.sizes;
  switch (v) {
    case 'primary': return { w: s.primaryW, h: s.buttonH };
    case 'secondary': return { w: s.secondaryW, h: s.secondaryH };
    case 'ghost': return { w: s.ghostW, h: s.ghostH };
    case 'danger': return { w: s.dangerW, h: s.dangerH };
    case 'plate': return { w: s.plateW, h: s.plateH };
  }
}
