// The skip question (통합 할 일 9, critique 43; spec 2026-12-28-cg-viewing-design §1): on a scene the
// player has not seen, the dialogue window's 스킵 asks once before it fast-forwards. 스킵 goes on
// skipping; 계속 보기, or the back button (backRoute.ts closes the top popup first), keeps reading.
// The story screen asks only on a first view and once a play (StoryScene confirmSkip); 과열 진정's 빨리
// 보기 opens with skip on and is never asked. A tap on either button once the card is closing does
// nothing and sounds no tap.
import type * as Phaser from 'phaser';
import { Button } from '../ui/Button';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** What the story screen publishes about the card (window.game.state.story.skipAsk). */
export type SkipAskView = { line: string; go: { rect: Rect; enabled: boolean }; cancel: { rect: Rect; enabled: boolean } };

/** The card's title, its line and its buttons' labels. */
export const SKIP_ASK = {
  title: '처음 보는 장면이에요',
  line: '스킵하면 아직 읽지 않은 줄도 빠르게 넘어가요. 선택지와 장면의 마지막 줄에서는 멈춰요.',
  go: '스킵',
  cancel: '계속 보기',
} as const;

/** The card's left edge and width, and its button's width. */
const RECT = { x: 600, w: 720 } as const;
const GO_W = 240;

/** What the card needs from its screen. */
export type SkipAskOptions = {
  /** On 스킵 (the card closes first). */
  onSkip: () => void;
  /** Once the card has closed, either way. */
  onClose: () => void;
  /** When what the screen publishes changed: the card came to rest (its rects are final then). */
  onChange: () => void;
};

/** The skip question. */
export class SkipAsk {
  readonly modal: Modal;
  private readonly go: Button;

  /**
   * Opens the card.
   * @example this.skipAsk = new SkipAsk(this, theme, { onSkip: go, onClose: () => { this.skipAsk = null; }, onChange: () => this.publish() });
   */
  constructor(scene: Phaser.Scene, theme: Theme, opts: SkipAskOptions) {
    const t = theme, sp = t.space;
    const text = addText(scene, t, 'body', SKIP_ASK.line.replace(/\. /g, '.\n'), t.colors.textDim, { wrapWidth: RECT.w - 2 * sp[6] });
    const h = 2 * sp[6] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5] + text.height + sp[6] + t.sizes.buttonH;
    this.modal = new Modal(scene, { x: RECT.x, y: Math.round((SAFE.h - h) / 2), w: RECT.w, h }, { title: SKIP_ASK.title, closeLabel: SKIP_ASK.cancel, theme: t, onClose: opts.onClose });
    this.modal.once(Modal.OPENED, () => opts.onChange());
    const c = this.modal.contentRect();
    text.setPosition(c.x, c.y);
    // 스킵: false (nothing, and no tap sound) once the card is closing, by either button.
    this.go = new Button(scene, c.x + c.w - GO_W, c.y + c.h - t.sizes.buttonH, {
      label: SKIP_ASK.go, variant: 'primary', width: GO_W, theme: t, onTap: () => {
        if (this.modal.closing) return false;
        this.modal.close();
        opts.onSkip();
        return true;
      },
    }).setName('skip-go');
    this.modal.panel.add([text, this.go]);
  }

  /** What the screen publishes. */
  view(): SkipAskView {
    const open = !this.modal.closing, cancel = this.modal.closeButton!;
    return {
      line: SKIP_ASK.line,
      go: { rect: this.go.bounds(), enabled: !this.go.disabled && open },
      cancel: { rect: cancel.bounds(), enabled: !cancel.disabled && open },
    };
  }
}
