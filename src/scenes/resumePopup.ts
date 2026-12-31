// The left-run card over the lobby (통합 할 일 10, critique 12; spec
// docs/superpowers/specs/2026-12-28-phone-continuity-design.md §4): when the save keeps a hunt that
// was left when the app closed (runSession.ts leftRun), the lobby opens on this card before anything
// else may open. It names the hunt and the battle it stands at, says what going on does, and offers
// 이어 하기 (the run hub, the augment pick or the result, where the run stands) and 그만두기, a Danger
// button held for config dangerHoldMs like 토벌 포기: the run ends lost (core run.ts abandonRun) and
// the result pays it as a loss, or nothing before its first battle. A finished run whose result was
// not shown yet offers only 결과 보기. No close button: one of the two settles it.
import type * as Phaser from 'phaser';
import { runTitle } from '../core/labels';
import type { RunState } from '../core/run';
import type { ContentPack } from '../core/types';
import type { Tuning } from '../core/tuning';
import { Button } from '../ui/Button';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** What the lobby publishes about the card (window.game.state.lobby.resume). */
export type ResumeView = {
  runId: string;
  /** The hunt's name and the battle it stands at, and the line under it. */
  head: string;
  line: string;
  go: { label: string; rect: Rect; enabled: boolean };
  /** 그만두기, or null for a finished run (결과 보기 only). */
  quit: { rect: Rect; enabled: boolean } | null;
};

/** The card's title. */
export const RESUME_TITLE = '하던 토벌이 있어요';

/** The line under the hunt's name, by where the run stands. */
export const RESUME_LINES = {
  battle: '앱이 닫힐 때 하던 토벌이에요. 이어 하면 그 전투 앞에서 다시 시작하고, 그만두면 토벌 실패로 끝나요.',
  pick: '증강을 고르던 중이었어요. 이어 하면 그 카드들 그대로 다시 고르고, 그만두면 토벌 실패로 끝나요.',
  done: '끝난 토벌의 결과를 아직 받지 않았어요.',
} as const;

/** The card's left edge and width, and its buttons' width. */
const RECT = { x: 520, w: 880 } as const;
const BTN_W = 280;

/** The left-run card. */
export class ResumePopup {
  readonly modal: Modal;
  private readonly go: Button;
  private readonly quit: Button | null;
  private readonly head: string;
  private readonly line: string;
  private readonly goLabel: string;

  /**
   * Opens the card for run `rs` (as the save kept it). `onGo` runs on 이어 하기 (or 결과 보기),
   * `onQuit` once 그만두기 has been held; either closes the card first. `onClose` runs once it has closed.
   * @example this.resume = new ResumePopup(this, theme, tuning, pack, left.rs, () => this.goOn(left), () => this.giveUpLeft(left), () => { this.resume = null; });
   */
  constructor(
    scene: Phaser.Scene, theme: Theme, tuning: Tuning, pack: ContentPack, private readonly rs: RunState,
    onGo: () => void, onQuit: () => void, onClose: () => void,
  ) {
    const t = theme, col = t.colors, sp = t.space;
    const done = rs.status === 'won' || rs.status === 'lost';
    const n = pack.runs[rs.runId].battles.length;
    this.head = done ? `「${runTitle(pack, rs.runId)}」` : `「${runTitle(pack, rs.runId)}」 · 전투 ${rs.index + 1}/${n}`;
    this.line = done ? RESUME_LINES.done : RESUME_LINES[rs.status === 'pick' ? 'pick' : 'battle'];
    this.goLabel = done ? '결과 보기' : '이어 하기';
    const inner = RECT.w - 2 * sp[6];
    // Measured before the card is sized: the hunt's line, then the line under it, a sentence a line.
    const head = addText(scene, t, 'body', this.head, col.gold, { wrapWidth: inner });
    const text = addText(scene, t, 'body', this.line.replace(/\. /g, '.\n'), col.textDim, { wrapWidth: inner });
    const h = 2 * sp[6] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5] + head.height + sp[3] + text.height + sp[6] + t.sizes.buttonH;
    this.modal = new Modal(scene, { x: RECT.x, y: Math.round((SAFE.h - h) / 2), w: RECT.w, h }, { title: RESUME_TITLE, closeLabel: null, theme: t, onClose });
    const c = this.modal.contentRect();
    head.setPosition(c.x, c.y);
    text.setPosition(c.x, c.y + head.height + sp[3]);
    const by = c.y + c.h - t.sizes.buttonH;
    let chosen = false;
    // Either button's tap (그만두기's completed hold): false (nothing happens, no tap sound) once one
    // was taken or while the card closes.
    const settle = (fn: () => void): boolean => {
      if (chosen || this.modal.closing) return false;
      chosen = true;
      this.modal.close();
      fn();
      return true;
    };
    this.go = new Button(scene, c.x + c.w - BTN_W, by, {
      label: this.goLabel, variant: 'primary', width: BTN_W, theme: t, onTap: () => settle(onGo),
    }).setName('resume-go');
    // 그만두기 keeps the danger height, centred on the primary's line.
    this.quit = done ? null : new Button(scene, c.x, by + (t.sizes.buttonH - t.sizes.dangerH) / 2, {
      label: '그만두기', variant: 'danger', width: BTN_W, theme: t, tuning, onTap: () => settle(onQuit),
    }).setName('resume-quit');
    this.modal.panel.add([head, text, this.go, ...(this.quit ? [this.quit] : [])]);
  }

  /** What the lobby publishes. */
  view(): ResumeView {
    const open = !this.modal.closing;
    return {
      runId: this.rs.runId, head: this.head, line: this.line,
      go: { label: this.goLabel, rect: this.go.bounds(), enabled: !this.go.disabled && open },
      quit: this.quit ? { rect: this.quit.bounds(), enabled: !this.quit.disabled && open } : null,
    };
  }
}
