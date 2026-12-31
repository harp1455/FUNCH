// The quit card (통합 할 일 10, critique 11; spec 2026-12-28-phone-continuity-design §6): the Android
// back button on the lobby or the title, where there is nothing to go back to, asks 「게임을 끝낼까요?」
// with a line that the progress is kept, or, while the game cannot save (ctx.saveTrouble: writes
// failing, or a launch that does not save), that what was not saved goes with it. The line follows
// how saving stands while the card is open (a retry that works, a write that fails). 끝내기 quits (src/platform/backButton.ts exitApp); 취소, or
// the back button again (backRoute.ts closes the top popup first), closes it. Only where the game
// can quit itself (backButton.ts canExit): in a browser the back button does nothing there.
import type * as Phaser from 'phaser';
import { Button } from '../ui/Button';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import type { SaveNoticeState } from '../platform/saveNotice';

/** What a screen publishes about the card (window.game.state.<screen>.quit). */
export type QuitView = { line: string; go: { rect: Rect; enabled: boolean }; cancel: { rect: Rect; enabled: boolean } };

/** The card's title. */
export const QUIT_TITLE = '게임을 끝낼까요?';
/** The card's line: progress kept, and while the game cannot save (ctx.saveTrouble), what is lost. */
export const QUIT_LINE = '진행은 저장돼 있어요. 다음에 켜면 이어서 할 수 있어요.';
export const QUIT_LINE_UNSAVED: Record<SaveNoticeState, string> = {
  failing: '방금 한 진행을 아직 저장하지 못했어요. 지금 끝내면 그 진행은 사라져요.',
  locked: '이번 실행은 저장하지 않고 있어요. 지금 끝내면 이번에 한 진행은 사라져요.',
};

/** The card's left edge and width, and its button's width. */
const RECT = { x: 600, w: 720 } as const;
const GO_W = 280;

/** The line for how saving stands (ctx.saveTrouble). */
const lineFor = (trouble: SaveNoticeState | null): string => (trouble ? QUIT_LINE_UNSAVED[trouble] : QUIT_LINE);
/** A line as drawn: a line break after each sentence. */
const drawn = (line: string): string => line.replace(/\. /g, '.\n');

/** What the card needs from its screen. */
export type QuitOptions = {
  /** How saving stands now (ctx.saveTrouble), read when the card opens and on every frame while it is up. */
  trouble: () => SaveNoticeState | null;
  /** On 끝내기 (the card closes first). */
  onQuit: () => void;
  /** Once the card has closed. */
  onClose: () => void;
  /** When what the screen publishes changed: the card came to rest (its rects are final then), or its line changed. */
  onChange: () => void;
};

/** The quit card. */
export class QuitPopup {
  readonly modal: Modal;
  private readonly go: Button;
  private trouble: SaveNoticeState | null;

  /**
   * Opens the card.
   * @example this.quit = new QuitPopup(this, theme, { trouble: () => ctx.saveTrouble(), onQuit: () => exitApp(), onClose: () => { this.quit = null; }, onChange: () => this.publish() });
   */
  constructor(scene: Phaser.Scene, theme: Theme, opts: QuitOptions) {
    const t = theme, sp = t.space;
    this.trouble = opts.trouble();
    const text = addText(scene, t, 'body', '', t.colors.textDim, { wrapWidth: RECT.w - 2 * sp[6] });
    // Room for the longest of the lines, so a change while the card is up never overflows it.
    let textH = 0;
    for (const line of [QUIT_LINE, ...Object.values(QUIT_LINE_UNSAVED)]) textH = Math.max(textH, text.setText(drawn(line)).height);
    text.setText(drawn(lineFor(this.trouble)));
    const h = 2 * sp[6] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5] + textH + sp[6] + t.sizes.buttonH;
    this.modal = new Modal(scene, { x: RECT.x, y: Math.round((SAFE.h - h) / 2), w: RECT.w, h }, { title: QUIT_TITLE, closeLabel: '취소', theme: t, onClose: opts.onClose });
    this.modal.once(Modal.OPENED, () => opts.onChange());
    // Not once the card is closing: its exit can end, and destroy the text, inside the very scene
    // 'update' pass that still calls this (an emit walks the listeners it began with).
    const follow = (): void => {
      if (this.modal.closing || !text.scene) return;
      const now = opts.trouble();
      if (now === this.trouble) return;
      this.trouble = now;
      text.setText(drawn(lineFor(now)));
      opts.onChange();
    };
    const stop = (): void => { scene.events.off('update', follow); };
    scene.events.on('update', follow);
    this.modal.once('closing', stop);
    this.modal.once('destroy', stop);
    const c = this.modal.contentRect();
    text.setPosition(c.x, c.y);
    // 끝내기: false (nothing happens, no tap sound) while the card is closing.
    this.go = new Button(scene, c.x + c.w - GO_W, c.y + c.h - t.sizes.buttonH, {
      label: '끝내기', variant: 'primary', width: GO_W, theme: t, onTap: () => {
        if (this.modal.closing) return false;
        this.modal.close();
        opts.onQuit();
        return true;
      },
    }).setName('quit-go');
    this.modal.panel.add([text, this.go]);
  }

  /** What the screen publishes. */
  view(): QuitView {
    const open = !this.modal.closing, cancel = this.modal.closeButton!;
    return {
      line: lineFor(this.trouble),
      go: { rect: this.go.bounds(), enabled: !this.go.disabled && open },
      cancel: { rect: cancel.bounds(), enabled: !cancel.disabled && open },
    };
  }
}
