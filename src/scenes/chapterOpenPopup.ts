// The chapter-open card over the lobby (spec 2026-12-26-chapter-advance-design §4): once, after a
// commit moved the player on to the next chapter (scenes/ctx.ts commitProgress leaves the move
// under CHAPTER_OPENED_KEY), the lobby says the chapter has opened: its title with 개방, its
// number on the right of the title line, and, when the chapter has no node yet, that its story is
// still to come while the last chapter's hunts and 결속 장면 stay open; one 확인 closes it.
import type * as Phaser from 'phaser';
import { Button } from '../ui/Button';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** What the lobby publishes about the card (window.game.state.lobby.chapterOpen). */
export type ChapterOpenView = {
  /** The chapter opened (its id), its number label and the card's title. */
  chapter: string;
  label: string;
  title: string;
  /** The line under the title, or null (a chapter that has its story). */
  line: string | null;
  ok: { rect: Rect; enabled: boolean };
};

/** The line for a chapter with no node yet. */
export const CHAPTER_SOON_LINE = '다음 이야기는 준비 중이에요. 지난 장의 토벌과 결속 장면은 계속 즐길 수 있어요.';

/** The card's left edge and width, and its button's width. */
const RECT = { x: 520, w: 880 } as const;
const OK_W = 280;

/** The chapter-open card. */
export class ChapterOpenPopup {
  readonly modal: Modal;
  private readonly ok: Button;
  private readonly label: string;
  private readonly title: string;
  private readonly line: string | null;

  /**
   * Opens the card for chapter `chapter` (its id), numbered `number` (its place in the pack, from
   * 1) and titled `chapterTitle`; `soon` when it has no node yet. `onClose` runs once it has closed.
   * @example this.opened = new ChapterOpenPopup(this, theme, 'ch2', 2, '제2장', true, () => { this.opened = null; });
   */
  constructor(scene: Phaser.Scene, theme: Theme, private readonly chapter: string, number: number, chapterTitle: string, soon: boolean, onClose: () => void) {
    const t = theme, col = t.colors, sp = t.space;
    this.label = `CHAPTER ${String(number).padStart(2, '0')}`;
    this.title = `${chapterTitle} 개방`;
    this.line = soon ? CHAPTER_SOON_LINE : null;
    const inner = RECT.w - 2 * sp[6];
    // The line, a sentence a line (wrapped to the card if one is longer), measured before the card is sized.
    const text = this.line === null ? null : addText(scene, t, 'body', this.line.replace(/\. /g, '.\n'), col.textDim, { wrapWidth: inner });
    const h = 2 * sp[6] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5] + (text ? text.height + sp[6] : sp[2]) + t.sizes.buttonH;
    this.modal = new Modal(scene, { x: RECT.x, y: Math.round((SAFE.h - h) / 2), w: RECT.w, h }, { title: this.title, closeLabel: null, theme: t, onClose });
    const c = this.modal.contentRect(), p = this.modal.panel.content();
    // The chapter's number at the right end of the title line, as the goal card writes it.
    const no = addText(scene, t, 'numberStat', this.label, col.gold).setOrigin(1, 0).setPosition(p.x + p.w, p.y + sp[2]);
    const parts: Phaser.GameObjects.GameObject[] = [no];
    if (text) parts.push(text.setPosition(c.x, c.y));
    // 확인 closes the card; false (no tap sound) for a tap while it is closing already, which does nothing.
    this.ok = new Button(scene, c.x + c.w - OK_W, c.y + c.h - t.sizes.buttonH, {
      label: '확인', variant: 'primary', width: OK_W, theme: t, onTap: () => {
        if (this.modal.closing) return false;
        this.modal.close();
        return true;
      },
    }).setName('chapter-open-ok');
    parts.push(this.ok);
    this.modal.panel.add(parts);
  }

  /** What the lobby publishes. */
  view(): ChapterOpenView {
    return {
      chapter: this.chapter, label: this.label, title: this.title, line: this.line,
      ok: { rect: this.ok.bounds(), enabled: !this.ok.disabled && !this.modal.closing },
    };
  }
}
