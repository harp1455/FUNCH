// Main actions, supporting actions, reading controls, hold-to-confirm and toolbar buttons.
import * as Phaser from 'phaser';
import { vecs } from './draw';
import { defaultTuning, type Tuning } from '../core/tuning';
import { brighten, desaturate, hexToInt } from './color';
import type { Rect } from './layout';
import {
  bladePoints, chevronPoints, clipLeftOf, insetPolygon, notchPoints, platePoints, slantOffset, tagPoints, type Pt,
} from './shapes';
import { drawCoin, drawIcon, type LineIcon } from './marks';
import { addText, fitText, setTextColor } from './text';
import { holdProgress } from './timing';
import { loadTheme, type ColorToken, type Theme } from './theme';
import { soundCue } from './soundCue';
import type { SfxKey } from '../core/sound';

/** The five button variants, each a different shape. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'plate';

/** A tile's mark (world px square). */
const TILE_MARK = 60;
/** The radius of the coin before a price. */
const COIN = 11;
/** A plate's line icon before its label (ButtonOptions.mark): its size and the gap after it. */
const PLATE_MARK = { size: 30, gap: 10 } as const;

/**
 * The primary button's two chevrons at its right end (§3.2): each tip's distance in from the right
 * edge (world px), the arm as a multiple of the theme's `shape.chevron`, and the stroke width.
 * draw() strokes them and fitSub keeps the note clear of them, both from these numbers.
 */
export const PRIMARY_CHEVRONS = { tips: [30, 50], arm: 1.45, stroke: 8 } as const;

/**
 * How far in from the primary button's right edge its chevrons reach as drawn, stroke included
 * (world px), for a theme's `shape.chevron`.
 * @example const room = faceW - primaryChevronReach(theme.shape.chevron);
 */
export function primaryChevronReach(chevron: number): number {
  const c = PRIMARY_CHEVRONS;
  return Math.max(...c.tips) + (chevron * c.arm) / Math.SQRT2 + c.stroke / 2;
}

/** Icons a plate can carry (drawn placeholders until the art kit's icon sheet, §7.3). */
export type PlateIcon = 'back' | 'menu' | 'pause';

/** What a Button shows and does. */
export type ButtonOptions = {
  /** The label (display font). Keep it short: primary 2-4 characters, others 2-4 (§4.4). */
  label: string;
  /** Which of the four shapes. */
  variant: ButtonVariant;
  /**
   * Called on release inside the button; for `danger`, once the hold completes. Returning false says
   * the screen did not take the tap (a popup still closing, its entrance not done): then no cue sounds.
   */
  onTap: () => void | boolean;
  /** Starts disabled: drawn grey at 42%, taps ignored. */
  disabled?: boolean;
  /** Width override (e.g. a 276x120 menu tile, a 960x96 choice). Defaults to the variant's theme size. */
  width?: number;
  /** Height override. Defaults to the variant's theme size. */
  height?: number;
  /**
   * The touch target's height when buttons stand in rows closer than touchMin (the party detail's six
   * 강화 rows), so a row's target never reaches over its neighbour's; never less than the face.
   * Defaults to touchMin.
   */
  touchH?: number;
  /** Primary only: a short number-font note after the label, e.g. "머슬팩토리 토벌" (fitSub fits a longer one). */
  sub?: string;
  /** Secondary only: a caption line under the label; label and caption then sit left-aligned (menu tiles). */
  caption?: string;
  /**
   * Tiles (a `caption`): a faint line icon on the tile's right side. Plates without an `icon`: a line
   * icon before the label, and a faint edge round the face, so a plate that stands alone (the
   * lobby's 이벤트) reads as a button.
   */
  mark?: LineIcon;
  /** Secondary only: a price after the label, with the coin before it (see setPrice). */
  price?: string;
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
  /**
   * The effect a completed tap (or hold) sounds, after onTap (ui/soundCue.ts); default the tap's
   * (`ui.tap`), unless onTap returned false. null: none, for a button whose action sounds its own
   * (the augment pick's 획득) or whose screen sounds the tap only once it accepts it. The back
   * button's activate() sounds nothing.
   */
  cue?: SfxKey | null;
};

/**
 * A themed button. `(x, y)` is its top-left corner, like the rects in the doc's layout tables;
 * it presses from its centre.
 *
 * @example
 * const { cta } = slots(theme);
 * const go = new Button(this, cta.x, cta.y, { label: '출격', variant: 'primary', sub: '머슬팩토리 토벌', onTap: () => this.sortie() });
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
  /** Called on a completed tap (or a completed hold, for danger); false: the screen did not take it. */
  onTap: () => void | boolean;
  /** The effect a completed tap sounds (null: none). */
  private readonly cue: SfxKey | null;

  private readonly theme: Theme;
  private readonly holdMs: number;
  private readonly inner: Phaser.GameObjects.Container;
  private readonly face: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private readonly sub?: Phaser.GameObjects.Text;
  private readonly caption?: Phaser.GameObjects.Text;
  private readonly price?: Phaser.GameObjects.Text;
  private readonly coin?: Phaser.GameObjects.Graphics;
  private readonly icon?: PlateIcon;
  private readonly mark?: LineIcon;
  private readonly selectedColor: ColorToken;
  private readonly align: 'center' | 'left';
  private readonly hit: Phaser.GameObjects.Zone;
  private priceShort = false;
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
    this.cue = opts.cue === undefined ? 'ui.tap' : opts.cue;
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
    if (tile || (opts.variant === 'plate' && opts.icon === undefined)) this.mark = opts.mark;
    if (tile) this.caption = addText(scene, t, 'caption', opts.caption ?? '', t.colors.textDim);
    if (opts.variant === 'secondary' && opts.price !== undefined) {
      this.price = addText(scene, t, 'numberSmall', opts.price, t.colors.flare);
      this.coin = scene.add.graphics();
    }
    if (opts.variant === 'ghost') this.label.setStroke(t.colors.bg, t.shape.edge * 2); // legible over art (§3.2)
    this.selectedColor = opts.selectedColor ?? 'accent2';
    if (opts.variant === 'plate') {
      this.icon = opts.icon;
      this.label.setVisible(this.icon === undefined);
    }
    this.inner.add([this.face, this.label, ...(this.sub ? [this.sub] : []), ...(this.caption ? [this.caption] : []), ...(this.price ? [this.coin!, this.price] : [])]);
    this.placeLabel();

    // The touch target: the face, grown to at least touchMin each way (§3.1), centred on it; less tall
    // where the caller's rows are closer than that (touchH).
    const touch = t.sizes.touchMin;
    this.hit = scene.add.zone(this.faceW / 2, this.faceH / 2, Math.max(this.faceW, touch), Math.max(this.faceH, opts.touchH ?? touch));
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

  /**
   * Does what a tap does, for the Android back button pressing a screen's 뒤로 plate
   * (src/scenes/backRoute.ts). Nothing while disabled or hidden, and never for a danger button, which
   * only a hold confirms. Returns whether it ran onTap (true also when onTap returned false, the
   * screen not taking it); it sounds no cue either way.
   * @example if (backPlate.activate()) return;
   */
  activate(): boolean {
    if (this.isDisabled || !this.visible || this.variant === 'danger') return false;
    this.onTap();
    return true;
  }

  /** Turns taps off (grey, 42% opacity, same shape) or back on. */
  setDisabled(on: boolean): this {
    this.isDisabled = on;
    if (on) this.cancelPress();
    this.hit.input!.enabled = !on;
    this.dim();
    this.draw();
    return this;
  }

  /** Fades the button while it is off; a price out of reach stays at full strength, since it says what is missing. */
  private dim(): void {
    const a = this.isDisabled ? this.theme.shape.disabledAlpha : 1, says = this.priceShort && this.price?.visible === true;
    this.setAlpha(says ? 1 : a);
    this.face.setAlpha(says ? a : 1);
    this.label.setAlpha(says ? a : 1);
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

  /**
   * Primary only: like setSub, but the note shrinks (down to `minScale`, then is cut with "…") so it
   * ends clear of the chevrons at the right. Does nothing on a button made without a note.
   * @example cta.fitSub('제1장 4화 「수상한 지원자」');
   */
  fitSub(text: string, minScale = 0.75): this {
    if (!this.sub) return this;
    this.sub.setScale(1).setText(text);
    this.placeLabel();
    if (text === '') return this;
    // Up to the chevrons as draw() strokes them (PRIMARY_CHEVRONS), a space[4] gap before them.
    const room = this.faceW / 2 - primaryChevronReach(this.theme.shape.chevron) - this.theme.space[4] - this.sub.x;
    fitText(this.sub, text, { w: Math.max(1, room), h: this.sub.height }, minScale);
    return this;
  }

  /** The label as shown now. */
  get labelText(): string {
    return this.label.text;
  }

  /** The note after the label, or null when the button has none. */
  get subText(): string | null {
    return this.sub?.text ?? null;
  }

  /**
   * Primary only: the world x where its chevrons begin as drawn (stroke included), or null for
   * another variant. The note ends `space[4]` before it (fitSub).
   */
  chevronsLeft(): number | null {
    if (this.variant !== 'primary') return null;
    return this.getWorldTransformMatrix().tx + this.faceW - primaryChevronReach(this.theme.shape.chevron);
  }

  /** The world rect the note after the label covers as drawn (scaled), or null when the button has none. */
  subBounds(): Rect | null {
    if (!this.sub) return null;
    const b = this.sub.getBounds();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }

  /**
   * Primary only: true when the note after the label (`sub`) ends at least space[4] short of the
   * chevrons, so it can be read whole; true for a button with no note. For a caller that puts a
   * longer note elsewhere (the result screen's event name).
   * @example if (!cta.subFits) cta.setSub('');
   */
  get subFits(): boolean {
    if (!this.sub) return true;
    const chevrons = this.faceW / 2 - primaryChevronReach(this.theme.shape.chevron);
    return this.sub.x + this.sub.width <= chevrons - this.theme.space[4];
  }

  /** Changes the label. */
  setLabel(text: string): this {
    this.label.setText(text);
    this.placeLabel();
    return this;
  }

  /** Shows `label` with `price` after it (null: the label alone); `short` marks a price out of reach in `danger`. */
  setPrice(label: string, price: string | null, short: boolean): this {
    this.label.setText(label);
    this.price?.setText(price ?? '').setVisible(price !== null);
    this.priceShort = short;
    this.dim();
    this.placeLabel();
    this.draw();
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
    if (fire) this.fire();
  }

  /**
   * Does the tap, then sounds it unless onTap returned false (the screen did not take it, spec PR 3:
   * a tap the screen does not take is silent): after, so a tap that turns 소리 to 끄기 is silent and one that
   * picks 작게 from 보통 sounds at the new volume. One that turns 소리 on from 끄기 is silent too: the
   * device is still waking (its resume() settles later) or the effect is not decoded yet, and an
   * effect not ready is dropped (spec rule 5). The scene is kept first, as onTap may destroy this
   * button (다시 뽑기, a row pager's refresh).
   */
  private fire(): void {
    const scene = this.scene;
    const took = this.onTap();
    if (took !== false && this.cue !== null && scene) soundCue(scene, this.cue);
  }

  /**
   * Ends a press without firing, as a finger sliding off would: for a screen that hides the button
   * under a held finger (the battle's pause panel going away on the back button, backRoute.ts), so a
   * held danger button does not go on filling unseen.
   * @example this.forfeitButton.cancel();
   */
  cancel(): void {
    this.cancelPress();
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
      this.fire();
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
      // Primary: label from the left, note after it, chevron at the right (§3.2, lobby preview).
      this.label.setOrigin(0, 0.5).setPosition(-w / 2 + s[6], 0);
      this.sub?.setOrigin(0, 0.5).setPosition(this.label.x + this.label.width + s[4], 0);
    } else if (this.variant === 'ghost') {
      this.label.setOrigin(0.5).setPosition(0, -s[2] / 2);
    } else if (this.variant === 'danger') {
      const band = this.theme.shape.dangerBand;
      this.label.setOrigin(0.5).setPosition(band / 2, 0);
    } else if (this.caption && this.mark && w < 200) {
      this.label.setOrigin(0.5).setPosition(0, 14);
      this.caption.setOrigin(0.5).setPosition(0, 58);
      this.caption.setScale(Math.min(1, (w - 8) / Math.max(1, this.caption.width)));
    } else if (this.caption) {
      // Menu tile: label over caption, left-aligned, the pair centred top to bottom (§3.5).
      const top = -(this.label.height + s[2] + this.caption.height) / 2;
      this.label.setOrigin(0, 0).setPosition(-w / 2 + s[6], top);
      this.caption.setOrigin(0, 0).setPosition(this.label.x, top + this.label.height + s[2]);
    } else if (this.variant === 'plate' && this.mark) {
      // The icon and the label, centred together.
      const wide = PLATE_MARK.size + PLATE_MARK.gap + this.label.width;
      this.label.setOrigin(0, 0.5).setPosition(-wide / 2 + PLATE_MARK.size + PLATE_MARK.gap, 0);
    } else if (this.price?.visible) {
      // Label, coin and price on one line, centred together.
      const wide = this.label.width + s[4] + 2 * COIN + s[2] + this.price.width;
      this.label.setOrigin(0, 0.5).setPosition(-wide / 2, 0);
      this.price.setOrigin(0, 0.5).setPosition(wide / 2 - this.price.width, 0);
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
    g.clear();
    switch (this.variant) {
      case 'primary': {
        g.fillStyle(hexToInt(this.c(this.pressed ? col.surge : col.paper)));
        g.fillRoundedRect(-w / 2, -h / 2, w, h, t.radius);
        g.lineStyle(PRIMARY_CHEVRONS.stroke, hexToInt(this.c(this.pressed ? col.ink : col.surge)));
        for (const tip of PRIMARY_CHEVRONS.tips) {
          g.strokePoints(vecs(chevronPoints(w / 2 - tip, 0, sh.chevron * PRIMARY_CHEVRONS.arm, 'right')), false);
        }
        setTextColor(this.label, this.c(col.ink));
        if (this.sub) setTextColor(this.sub, this.c(col.bg));
        this.sub?.setAlpha(0.7);
        break;
      }
      case 'secondary': {
        const focus = this.isSelected || this.pressed;
        if (this.mark && w < 200) {
          g.fillStyle(hexToInt(focus ? col.blue : col.ink), focus ? 0.9 : 0.52).fillRoundedRect(-w / 2, -h / 2, w, h, t.radius);
          drawIcon(g, t, this.mark, 0, -44, 62, this.c(focus ? col.surge : col.paper));
          setTextColor(this.label, this.c(col.paper));
          break;
        }
        g.fillStyle(hexToInt(this.c(focus ? col.blue : col.panel)), focus ? 1 : 0.9);
        g.fillRoundedRect(-w / 2, -h / 2, w, h, t.radius);
        g.lineStyle(focus ? 3 : sh.edge, hexToInt(this.c(focus ? col.surge : col.paper)), focus ? 1 : 0.24);
        g.strokeRoundedRect(-w / 2, -h / 2, w, h, t.radius);
        if (this.mark) drawIcon(g, t, this.mark, w / 2 - t.space[6] - TILE_MARK / 2, 0, TILE_MARK, this.c(focus ? col.surge : col.paper));
        setTextColor(this.label, this.c(focus ? col.flare : col.paper));
        if (this.caption) setTextColor(this.caption, this.c(col.textDim));
        this.coin?.clear();
        if (this.price?.visible) {
          const color = this.priceShort ? col.danger : this.c(col.flare);
          setTextColor(this.price, color);
          drawCoin(this.coin!, t, this.price.x - t.space[2] - COIN, 0, COIN, color);
        }
        break;
      }
      case 'plate': {
        const on = this.isSelected, lit = col[this.selectedColor];
        g.fillStyle(hexToInt(this.c(on ? lit : col.ink)), on ? 0.19 : 0.65);
        g.fillRoundedRect(-w / 2, -h / 2, w, h, t.radius);
        if (on || this.pressed) {
          g.lineStyle(3, hexToInt(this.c(lit))).strokeRoundedRect(-w / 2, -h / 2, w, h, t.radius);
        }
        const ink = hexToInt(this.c(on ? lit : col.paper));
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
        if (this.mark) {
          if (!on && !this.pressed) g.lineStyle(t.shape.edge, ink, sh.frameLineAlpha).strokeRoundedRect(-w / 2, -h / 2, w, h, t.radius);
          const wide = PLATE_MARK.size + PLATE_MARK.gap + this.label.width;
          drawIcon(g, t, this.mark, -wide / 2 + PLATE_MARK.size / 2, 0, PLATE_MARK.size, this.c(on ? lit : col.paper));
        }
        setTextColor(this.label, this.c(on ? lit : col.paper));
        break;
      }
      case 'ghost': {
        const on = this.isSelected || this.pressed;
        const ink = this.c(on ? col.text : col.textDim);
        g.fillStyle(hexToInt(ink));
        if (on) g.fillRect(-sh.ghostBarW / 2, h / 2 - sh.ghostBarH, sh.ghostBarW, sh.ghostBarH);
        setTextColor(this.label, ink);
        break;
      }
      case 'danger': {
        g.fillStyle(hexToInt(col.bg), 0.93).fillRoundedRect(-w / 2, -h / 2, w, h, t.radius);
        g.lineStyle(2, hexToInt(this.c(col.danger))).strokeRoundedRect(-w / 2, -h / 2, w, h, t.radius);
        if (this.fill > 0) g.fillStyle(hexToInt(col.danger), 0.48).fillRoundedRect(-w / 2, -h / 2, w * this.fill, h, Math.min(t.radius, w * this.fill / 2));
        setTextColor(this.label, this.c(this.fill ? col.paper : col.danger));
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
