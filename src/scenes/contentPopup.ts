// The content popup of the title and the lobby (critique 34, 35): a release found while the game
// runs. A large one is asked about before it is fetched (받기 / 나중에) and shows how far the fetch
// is; a fetched one asks whether to apply it now (the save is written, then the page reloads once)
// or at the next launch. Nothing changes on the screen until the player says so. The state is
// src/core/contentApply.ts; when the popup opens is src/scenes/contentWatch.ts.
import type * as Phaser from 'phaser';
import type { ContentApply } from '../core/contentApply';
import { formatBytes, formatProgress, percent } from '../core/format';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText, setTextColor } from '../ui/text';
import type { Theme } from '../ui/theme';

/**
 * Where the popup stands: asking before a fetch, fetching, asking to apply, a fetch that failed
 * (another try is possible), a release given up for this launch, one this app cannot use, and an
 * apply that could not save.
 */
export type ContentPhase = 'offer' | 'downloading' | 'ready' | 'failed' | 'gaveUp' | 'invalid' | 'stuck';

/** What the title or the lobby publishes about the popup (window.game.state.title.content, .lobby.content). */
export type ContentPopupView = {
  phase: ContentPhase;
  title: string;
  /** The paragraph, or the progress line while fetching. */
  status: string;
  /** Fetch progress, 0..100. */
  pct: number;
  /** The main button (right). */
  action: { rect: Rect; enabled: boolean; label: string };
  /** The other button (left), or null when the state has one button. */
  other: { rect: Rect; enabled: boolean; label: string } | null;
};

/** The popup's words. */
export const CONTENT_COPY = {
  found: '새 콘텐츠가 있습니다',
  fetched: '새 콘텐츠를 받았습니다',
  offer: (size: string): string => `받을 크기 ${size}. 받는 동안 잠시 기다려 주세요.`,
  ready: '지금 적용하면 화면을 한 번 새로 고칩니다. 진행 상황은 그대로입니다.',
  failed: '받지 못했습니다. 받은 데까지는 남아 있어 이어서 받습니다.',
  gaveUp: '받지 못했습니다. 다음에 켤 때 다시 확인합니다.',
  invalid: '이 버전의 앱에서는 새 콘텐츠를 쓸 수 없습니다.',
  stuck: '지금은 저장할 수 없어 적용하지 못했습니다. 다음에 켤 때 적용됩니다.',
  get: '받기', getting: '받는 중', again: '다시 받기', later: '나중에', stop: '그만 받기',
  apply: '지금 적용', nextLaunch: '다음에 켤 때', ok: '확인',
} as const;

/** The popup's place (high and centred, like the app update popup), its bar, and its buttons' widths. */
const RECT = { x: 420, y: 240, w: 1080 } as const;
const BAR_H = 12;
const BUTTON_W = { action: 360, other: 280 } as const;

/** The popup. It opens asking: before a fetch when the state's `due` is 'offer', else to apply. */
export class ContentPopup {
  readonly modal: Modal;
  private phase: ContentPhase;
  private pct = 0;
  private closed = false;
  /** A fetch or an apply is under way: the buttons wait. */
  private busy = false;
  /** 그만 받기 was pressed: the fetch is finishing the file in flight. */
  private stopping = false;
  private title: string = CONTENT_COPY.found;
  private readonly status: Phaser.GameObjects.Text;
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly action: Button;
  private readonly other: Button;
  private readonly barRect: Rect;
  private readonly bodyY: number;
  private readonly size: string;

  /**
   * @param resume the screen the reloaded game comes back to after 지금 적용 (the scene's key)
   * @param onChange called whenever what the popup shows changes (the screen republishes)
   * @param onClose called once the popup has closed
   * @example this.contentPopup = new ContentPopup(this, theme, ctx.content, this.scene.key, () => this.publish(), () => { this.contentPopup = null; });
   */
  constructor(
    scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly content: ContentApply,
    private readonly resume: string,
    private readonly onChange: () => void,
    onClose: () => void,
  ) {
    const t = theme, sp = t.space;
    const line = (token: keyof Theme['text'], n = 1): number => Math.round(t.text[token].size * t.text[token].lineHeight) * n;
    const h = 2 * sp[6] + line('subheading') + sp[5] + line('body', 2) + sp[6] + t.sizes.buttonH;
    this.phase = content.due === 'offer' ? 'offer' : 'ready';
    this.size = formatBytes(content.available?.bytes ?? 0);
    this.modal = new Modal(scene, { ...RECT, h }, {
      title: this.title, closeLabel: null, theme: t,
      onClose: () => { this.closed = true; onClose(); },
    });
    const b = this.modal.contentRect();
    this.bodyY = b.y;
    this.status = addText(scene, t, 'body', '', t.colors.text, { wrapWidth: b.w }).setPosition(b.x, b.y);
    // While fetching, the bar takes the paragraph's place and the progress line sits under it.
    this.barRect = { x: b.x, y: b.y + sp[2], w: b.w, h: BAR_H };
    this.bar = scene.add.graphics();
    const by = b.y + b.h - t.sizes.buttonH;
    this.action = new Button(scene, b.x + b.w - BUTTON_W.action, by, {
      label: CONTENT_COPY.get, variant: 'primary', width: BUTTON_W.action, height: t.sizes.buttonH, theme: t, onTap: () => this.act(),
    }).setName('content-action');
    this.other = new Button(scene, this.action.x - sp[5] - BUTTON_W.other, by, {
      label: CONTENT_COPY.later, variant: 'secondary', width: BUTTON_W.other, height: t.sizes.buttonH, theme: t, onTap: () => this.decline(),
    }).setName('content-other');
    this.modal.panel.add([this.status, this.bar, this.action, this.other]);
    this.render();
  }

  /** What the title or the lobby publishes. */
  view(): ContentPopupView {
    const on = !this.modal.closing;
    return {
      phase: this.phase, title: this.title, status: this.status.text, pct: this.pct,
      action: { rect: this.action.bounds(), enabled: on && !this.action.disabled, label: this.words().action },
      other: this.other.visible ? { rect: this.other.bounds(), enabled: on && !this.other.disabled, label: this.words().other ?? '' } : null,
    };
  }

  /**
   * The main button: 받기, 다시 받기, 지금 적용, 확인. False (nothing happens, no tap sound) while a
   * fetch or an apply is under way or the popup is closing.
   */
  private act(): boolean {
    if (this.closed || this.busy || this.modal.closing) return false;
    if (this.phase === 'offer' || this.phase === 'failed') void this.fetch();
    else if (this.phase === 'ready') void this.apply();
    else {
      // 확인: nothing more is asked about this release in this session.
      this.content.later();
      this.modal.close();
    }
    return true;
  }

  /**
   * The other button: 나중에, 다음에 켤 때, 그만 받기. False (nothing happens, no tap sound) while
   * the popup is closing, once 그만 받기 was pressed, or while an apply is under way.
   */
  private decline(): boolean {
    if (this.closed || this.modal.closing) return false;
    if (this.phase === 'downloading') {
      // The fetch stops between files; the popup closes when it has.
      if (this.stopping) return false;
      this.content.cancel();
      this.stopping = true;
      this.other.setDisabled(true);
      this.onChange();
      return true;
    }
    if (this.busy) return false;
    this.content.later();
    this.modal.close();
    return true;
  }

  private async fetch(): Promise<void> {
    this.busy = true;
    this.stopping = false;
    this.set('downloading', 0);
    const total = this.content.available?.bytes ?? 0;
    let line = formatProgress(0, total);
    const result = await this.content.download((done, all) => {
      const pct = percent(done, all), next = formatProgress(done, all);
      if (pct === this.pct && next === line) return;
      line = next;
      this.set('downloading', pct, done, all);
    });
    this.busy = false;
    if (this.closed) return;
    if (result === 'staged') this.set('ready', 100);
    else if (result === 'cancelled') this.modal.close();
    else if (result === 'invalid') this.set('invalid', this.pct);
    else this.set(this.content.available === null ? 'gaveUp' : 'failed', this.pct);
  }

  private async apply(): Promise<void> {
    this.busy = true;
    this.render();
    this.onChange();
    const reloading = await this.content.apply(this.resume);
    if (reloading || this.closed) return; // the page is reloading: the buttons stay off
    this.busy = false;
    this.set('stuck', this.pct);
  }

  private set(phase: ContentPhase, pct: number, done = 0, total = this.content.available?.bytes ?? 0): void {
    if (this.closed) return;
    this.phase = phase;
    this.pct = pct;
    this.render(done, total);
    this.onChange();
  }

  /** The title, the paragraph and the two labels of the phase (`other` null: one button). */
  private words(): { title: string; body: string; action: string; other: string | null } {
    const c = CONTENT_COPY;
    switch (this.phase) {
      case 'offer': return { title: c.found, body: c.offer(this.size), action: c.get, other: c.later };
      case 'downloading': return { title: c.found, body: '', action: c.getting, other: c.stop };
      case 'ready': return { title: c.fetched, body: c.ready, action: c.apply, other: c.nextLaunch };
      case 'failed': return { title: c.found, body: c.failed, action: c.again, other: c.later };
      case 'gaveUp': return { title: c.found, body: c.gaveUp, action: c.ok, other: null };
      case 'invalid': return { title: c.found, body: c.invalid, action: c.ok, other: null };
      case 'stuck': return { title: c.fetched, body: c.stuck, action: c.ok, other: null };
    }
  }

  private render(done = 0, total = this.content.available?.bytes ?? 0): void {
    const t = this.theme, col = t.colors, w = this.words();
    const fetching = this.phase === 'downloading';
    if (w.title !== this.title) {
      this.title = w.title;
      this.modal.setTitle(w.title);
    }
    setTextColor(this.status, fetching ? col.textDim : col.text);
    this.status.setText(fetching ? `${formatProgress(done, total)} · ${this.pct}%` : w.body)
      .setY(fetching ? this.barRect.y + BAR_H + t.space[3] : this.bodyY);
    this.action.setLabel(w.action).setDisabled(fetching || this.busy);
    this.other.setVisible(w.other !== null);
    if (w.other !== null) this.other.setLabel(w.other).setDisabled(fetching ? this.stopping : this.busy);
    else this.other.setDisabled(true);
    const r = this.barRect;
    this.bar.clear();
    if (fetching) {
      this.bar.fillStyle(hexToInt(col.panelEdge)).fillRect(r.x, r.y, r.w, r.h)
        .fillStyle(hexToInt(col.gold)).fillRect(r.x, r.y, Math.round((r.w * this.pct) / 100), r.h);
    }
  }
}
