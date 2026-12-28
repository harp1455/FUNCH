// The quit card (통합 할 일 10, critique 11; spec 2026-12-28-phone-continuity-design §6): the Android
// back button on the lobby or the title, where there is nothing to go back to, asks 「게임을 끝낼까요?」
// with a line that the progress is kept, or, while the game cannot save (ctx.saveTrouble: writes
// failing, or a launch that does not save), that what was not saved goes with it. 끝내기 quits (src/platform/backButton.ts exitApp); 취소, or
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

/** The quit card. */
export class QuitPopup {
  readonly modal: Modal;
  private readonly go: Button;
  private readonly line: string;

  /**
   * Opens the card; `trouble` is ctx.saveTrouble() (what the line says), `onQuit` runs on 끝내기 (the
   * card closes first), `onClose` once it has closed.
   * @example this.quit = new QuitPopup(this, theme, ctx.saveTrouble(), () => exitApp(), () => { this.quit = null; });
   */
  constructor(scene: Phaser.Scene, theme: Theme, trouble: SaveNoticeState | null, onQuit: () => void, onClose: () => void) {
    const t = theme, sp = t.space;
    const line = this.line = trouble ? QUIT_LINE_UNSAVED[trouble] : QUIT_LINE;
    const text = addText(scene, t, 'body', line.replace(/\. /g, '.\n'), t.colors.textDim, { wrapWidth: RECT.w - 2 * sp[6] });
    const h = 2 * sp[6] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5] + text.height + sp[6] + t.sizes.buttonH;
    this.modal = new Modal(scene, { x: RECT.x, y: Math.round((SAFE.h - h) / 2), w: RECT.w, h }, { title: QUIT_TITLE, closeLabel: '취소', theme: t, onClose });
    const c = this.modal.contentRect();
    text.setPosition(c.x, c.y);
    this.go = new Button(scene, c.x + c.w - GO_W, c.y + c.h - t.sizes.buttonH, {
      label: '끝내기', variant: 'primary', width: GO_W, theme: t, onTap: () => {
        if (this.modal.closing) return;
        this.modal.close();
        onQuit();
      },
    }).setName('quit-go');
    this.modal.panel.add([text, this.go]);
  }

  /** What the screen publishes. */
  view(): QuitView {
    const open = !this.modal.closing, cancel = this.modal.closeButton!;
    return {
      line: this.line,
      go: { rect: this.go.bounds(), enabled: !this.go.disabled && open },
      cancel: { rect: cancel.bounds(), enabled: !cancel.disabled && open },
    };
  }
}
