// Modal: a popup over the current screen (docs/ui/ui-direction.md §2 "바탕 화면 하나 + 팝업",
// §3.3 panelIn / panelOut). A flat `bg` scrim covers the whole view and swallows taps, so the
// screen beneath stays visible but cannot be pressed; a default Panel frame holds a small
// number-font eyebrow, a title and the caller's content; a ghost 닫기 closes it unless the
// caller leaves it out. Comes in from 24px below while fading in, leaves faster than it came; it
// emits Modal.OPENED once it has come to rest (where its buttons are is final from then on). Its
// 닫기 tapped again while it slides out does nothing and sounds no tap (close() says so).
import * as Phaser from 'phaser';
import { Button } from './Button';
import { hexToInt } from './color';
import { viewArea, type Rect } from './layout';
import { Panel } from './Panel';
import { addText } from './text';
import { loadTheme, type Theme } from './theme';

/** Draw order of popups: above every screen element (screens draw at depth 0..99). */
const MODAL_DEPTH = 1000;

/** What a Modal shows. */
export type ModalOptions = {
  /** The title (subheading). */
  title: string;
  /** A short number-font line above the title, e.g. "CHAPTER 01". */
  eyebrow?: string;
  /** The ghost close button's label; null for no close button (the caller closes it). */
  closeLabel?: string | null;
  /** Called once the modal has closed (after its exit motion). */
  onClose?: () => void;
  /** The theme (injected for tests and re-skins). Defaults to data/theme.json. */
  theme?: Theme;
};

/**
 * A popup panel at `rect` (world px, top-left based) over a full-view scrim.
 *
 * @example
 * const m = new Modal(this, { x: 300, y: 120, w: 1320, h: 840 }, { title: '제1장', eyebrow: 'CHAPTER 01' });
 * const b = m.contentRect(); // panel coordinates below the title
 * m.panel.add(addText(this, theme, 'body', '…', theme.colors.text).setPosition(b.x, b.y));
 */
export class Modal extends Phaser.GameObjects.Container {
  /**
   * The event a modal emits once its entrance has ended and the panel stands at rest: a screen that
   * publishes where the modal's buttons are does it again then. Not emitted when it closes first.
   * @example modal.once(Modal.OPENED, () => this.publish());
   */
  static readonly OPENED = 'opened';
  /** The frame; add content to it in its own coordinates (see contentRect()). */
  readonly panel: Panel;
  /** The ghost close button, when there is one. */
  readonly closeButton?: Button;
  /** True from close() on. */
  closing = false;

  private readonly theme: Theme;
  private readonly scrim: Phaser.GameObjects.Graphics;
  private readonly blocker: Phaser.GameObjects.Zone;
  private readonly rect: Rect;
  private readonly top: number;
  private readonly onClose?: () => void;
  private readonly titleText: Phaser.GameObjects.Text;

  /** Makes the modal, adds it to the scene and plays its entrance. */
  constructor(scene: Phaser.Scene, rect: Rect, opts: ModalOptions) {
    super(scene, 0, 0);
    const t = this.theme = opts.theme ?? loadTheme();
    this.rect = rect;
    this.onClose = opts.onClose;
    this.scrim = scene.add.graphics();
    this.blocker = scene.add.zone(0, 0, 1, 1).setOrigin(0).setInteractive();
    this.panel = new Panel(scene, rect.x, rect.y, rect.w, rect.h, { variant: 'default', theme: t });
    this.add([this.scrim, this.blocker, this.panel]);

    const c = this.panel.content();
    let y = c.y;
    if (opts.eyebrow) {
      const eb = addText(scene, t, 'caption', opts.eyebrow, t.colors.flare).setPosition(c.x, y);
      this.panel.add(eb);
      y += eb.height + t.space[2];
    }
    const title = this.titleText = addText(scene, t, 'subheading', opts.title, t.colors.paper).setPosition(c.x, y);
    this.panel.add(title);
    this.top = y + title.height + t.space[5];
    if (opts.closeLabel !== null) {
      // close() is false for a tap while it already slides out: that tap sounds nothing.
      const b = new Button(scene, 0, 0, { label: opts.closeLabel ?? '닫기', variant: 'ghost', onTap: () => this.close(), theme: t });
      b.setPosition(c.x + c.w - b.faceW, c.y);
      this.panel.add(b);
      this.closeButton = b;
    }

    this.layout();
    scene.scale.on('resize', this.layout, this);
    this.once('destroy', () => {
      scene.scale.off('resize', this.layout, this);
      scene.tweens.killTweensOf([this.scrim, this.panel]);
    });
    this.setDepth(MODAL_DEPTH);
    scene.add.existing(this);

    const m = t.motion.panelIn;
    this.scrim.setAlpha(0);
    this.panel.setAlpha(0).setY(rect.y + t.space[5]);
    scene.tweens.add({ targets: this.scrim, alpha: 1, duration: m.ms, ease: m.ease });
    scene.tweens.add({ targets: this.panel, alpha: 1, y: rect.y, duration: m.ms, ease: m.ease, onComplete: () => this.emit(Modal.OPENED) });
  }

  /** The rect below the title (and close button) for content, in the panel's coordinates. */
  contentRect(): Rect {
    const c = this.panel.content();
    return { x: c.x, y: this.top, w: c.w, h: c.y + c.h - this.top };
  }

  /**
   * Rewrites the title (a popup whose question changes, e.g. from "there is new content" to
   * "it is fetched"). One line: the content rect below it does not move.
   * @example modal.setTitle('새 콘텐츠를 받았습니다');
   */
  setTitle(text: string): this {
    this.titleText.setText(text);
    return this;
  }

  /** The panel's world rect at rest. */
  bounds(): Rect {
    return { ...this.rect };
  }

  /**
   * Plays the exit (panelOut), then destroys the modal and calls onClose. Emits 'closing' at
   * once (for anything that must go before the motion, e.g. an HTML field). Safe to call twice:
   * returns false when it was closing already (nothing happens), true when this call closed it.
   * @example if (!modal.close()) return false; // a 닫기 tapped again as it slides out
   */
  close(): boolean {
    if (this.closing) return false;
    this.closing = true;
    this.emit('closing');
    this.blocker.disableInteractive();
    this.scene.tweens.killTweensOf([this.scrim, this.panel]);
    const m = this.theme.motion.panelOut;
    this.scene.tweens.add({ targets: [this.scrim, this.panel], alpha: 0, duration: m.ms, ease: m.ease });
    this.scene.tweens.add({
      targets: this.panel, y: this.rect.y + this.theme.space[5], duration: m.ms, ease: m.ease,
      onComplete: () => { this.destroy(); this.onClose?.(); },
    });
    return true;
  }

  /** The scrim and the tap blocker cover the whole visible view (it changes on resize). */
  private layout(): void {
    const v = viewArea(this.scene);
    this.scrim.clear().fillStyle(hexToInt(this.theme.colors.bg), this.theme.shape.scrimAlpha).fillRect(v.x, v.y, v.w, v.h);
    this.blocker.setPosition(v.x, v.y).setSize(v.w, v.h); // setSize resizes the hit area too
  }
}
