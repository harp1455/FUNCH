// TextField: a real HTML <input> laid over the canvas at a world rect. Typing Korean needs the
// browser's IME and a phone needs its own keyboard, neither of which a canvas text can give, so
// the game draws the frame (an inset Panel) and this element sits inside it with no box of its
// own: transparent, the theme's font and colour, an ember caret. It follows the canvas on every
// resize and is removed when its scene shuts down.
import type * as Phaser from 'phaser';
import { hideSystemBars } from '../platform/systemBars';
import { viewArea, type Rect } from './layout';
import { loadTheme, type TextStyleToken, type Theme } from './theme';

/** What a TextField does. */
export type TextFieldOptions = {
  /** The element id (also its name), so checks and labels can find it. */
  id: string;
  /** The longest value, in UTF-16 code units (the input's maxlength counts the same way). */
  maxLength: number;
  /** The theme text style the value is drawn in. */
  token: TextStyleToken;
  /** Called with the value after every edit (also while an IME is composing). */
  onInput?: (value: string) => void;
  /** Called when Enter is pressed outside an IME composition. */
  onSubmit?: () => void;
  /** The theme (injected for tests and re-skins). Defaults to data/theme.json. */
  theme?: Theme;
};

/**
 * An HTML text input over the canvas at `rect` (world px).
 *
 * @example
 * const field = new TextField(this, well.bounds(), { id: 'player-name', maxLength: 8, token: 'subheading', onInput: v => check(v) });
 * field.focus();
 */
export class TextField {
  /** The element (for reading its value in checks). */
  readonly el: HTMLInputElement;

  private readonly scene: Phaser.Scene;
  private readonly rect: Rect;
  private readonly theme: Theme;
  private readonly token: TextStyleToken;
  private readonly onWindowResize = (): void => this.place();

  /** Makes the element, adds it to the page and places it over `rect`. */
  constructor(scene: Phaser.Scene, rect: Rect, opts: TextFieldOptions) {
    this.scene = scene;
    this.rect = { ...rect };
    this.theme = opts.theme ?? loadTheme();
    this.token = opts.token;
    const t = this.theme, style = t.text[opts.token];
    const el = this.el = document.createElement('input');
    el.type = 'text';
    el.id = opts.id;
    el.name = opts.id;
    el.maxLength = opts.maxLength;
    el.autocomplete = 'off';
    el.spellcheck = false;
    el.enterKeyHint = 'done';
    Object.assign(el.style, {
      position: 'fixed', margin: '0', padding: '0', border: '0', outline: 'none', background: 'transparent',
      boxSizing: 'border-box', color: t.colors.text, caretColor: t.colors.accent,
      fontFamily: t.fonts[style.font], fontWeight: String(style.weight), zIndex: '10',
    });
    el.addEventListener('input', () => opts.onInput?.(el.value));
    // The keyboard can bring the phone's navigation bar back with it: hide the bars once it goes.
    el.addEventListener('blur', () => void hideSystemBars());
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        opts.onSubmit?.();
      }
    });
    document.body.appendChild(el);
    this.place();
    scene.scale.on('resize', this.place, this);
    addEventListener('resize', this.onWindowResize);
    scene.events.once('shutdown', this.destroy, this);
  }

  /** The current text. */
  get value(): string { return this.el.value; }

  /** Puts the caret in the field (on a phone this opens the keyboard). */
  focus(): void {
    this.el.focus();
  }

  /** Removes the element and its listeners. Safe to call twice. */
  destroy(): void {
    this.scene.events.off('shutdown', this.destroy, this);
    this.scene.scale.off('resize', this.place, this);
    removeEventListener('resize', this.onWindowResize);
    this.el.remove();
  }

  /** Lays the element over the rect: the canvas shows the view rect scaled to its CSS box. */
  private place(): void {
    const box = this.scene.game.canvas.getBoundingClientRect();
    const v = viewArea(this.scene);
    const k = box.width / v.w;
    const s = this.el.style;
    s.left = `${box.left + (this.rect.x - v.x) * k}px`;
    s.top = `${box.top + (this.rect.y - v.y) * k}px`;
    s.width = `${this.rect.w * k}px`;
    s.height = `${this.rect.h * k}px`;
    s.fontSize = `${this.theme.text[this.token].size * k}px`;
    s.lineHeight = s.height;
  }
}
