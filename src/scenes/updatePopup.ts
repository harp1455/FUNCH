// The app update popup of the title and the lobby: a newer APK is in the game-latest release
// (src/core/appUpdate.ts), so it is downloaded at once and Android's installer opens when it is
// in. Android asks the player to confirm the install, and the first time to allow FUNCH as an
// install source, so the popup says what to press. 나중에 closes it and the game goes on; that build is offered again at the
// next launch, and a newer build as soon as a check finds it (src/core/updateWatch.ts).
import type * as Phaser from 'phaser';
import { apkUrl, type UpdateOffer } from '../core/appUpdate';
import type { Updater } from '../platform/appUpdate';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** Where the update stands: downloading, downloaded and waiting on the player, installer open, failed. */
export type UpdatePhase = 'downloading' | 'ready' | 'installing' | 'failed';

/** What the title or the lobby publishes about the popup (window.game.state.title.update, .lobby.update). */
export type UpdateView = {
  phase: UpdatePhase;
  installed: number;
  build: number;
  /** Download progress, 0..100. */
  pct: number;
  /** The popup's one action button and what it says now. */
  action: { rect: Rect; enabled: boolean; label: string };
  /** 나중에 (the modal's close button). */
  later: Rect;
  status: string;
};

/** The popup's place: high and centred, like the name entry. */
const RECT = { x: 420, y: 200, w: 1080 } as const;
/** Its primary button (§3.2: 360x104 in popups). */
const ACTION_W = 360;
const BAR_H = 12;

/** Opens the popup and starts the download. */
export class UpdatePopup {
  readonly modal: Modal;
  private phase: UpdatePhase = 'downloading';
  private pct = 0;
  /** The install setting is off: the action opens it (then becomes 설치). */
  private needsSetting = false;
  /** The phone did not open that setting for us: the popup says where the player finds it. */
  private settingShut = false;
  private closed = false;
  /**
   * An install request is in flight (Android is asked whether FUNCH may install, or the installer
   * is opening): the action waits, so one tap never opens the installer twice (review A-03).
   */
  private busy = false;
  /** What the action button says now, and whether its phase lets it be pressed. */
  private actionLabel = '받는 중';
  private actionOn = false;
  private readonly status: Phaser.GameObjects.Text;
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly action: Button;
  private readonly barRect: Rect;

  /**
   * @param onChange called whenever what the popup shows changes (the screen republishes)
   * @param onClose called once the popup has closed
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly offer: UpdateOffer,
    private readonly updater: Updater,
    private readonly latestUrl: string,
    private readonly onChange: () => void,
    onClose: () => void,
  ) {
    const t = theme, sp = t.space;
    const line = (token: keyof Theme['text'], n = 1): number => Math.round(t.text[token].size * t.text[token].lineHeight) * n;
    const h = 2 * sp[6] + line('numberSmall') + sp[2] + line('subheading') + sp[5] + line('body', 2) + sp[4] + BAR_H + sp[5] + t.sizes.buttonH;
    this.modal = new Modal(scene, { ...RECT, h }, {
      title: '새 버전이 있습니다', eyebrow: `BUILD ${offer.installed} → ${offer.latest.build}`, closeLabel: '나중에', theme: t,
      onClose: () => { this.closed = true; onClose(); },
    });
    this.modal.closeButton?.setName('later');
    const b = this.modal.contentRect();
    this.status = addText(scene, t, 'body', '', t.colors.text, { wrapWidth: b.w }).setPosition(b.x, b.y);
    this.barRect = { x: b.x, y: b.y + line('body', 2) + sp[4], w: b.w, h: BAR_H };
    this.bar = scene.add.graphics();
    this.action = new Button(scene, 0, 0, { label: '받는 중', variant: 'primary', width: ACTION_W, disabled: true, theme: t, onTap: () => this.act() });
    this.action.setName('update-action').setPosition(b.x + b.w - this.action.faceW, this.barRect.y + BAR_H + sp[5]);
    this.modal.panel.add([this.status, this.bar, this.action]);
    this.render();
    void this.download();
  }

  /** What the title or the lobby publishes. */
  view(): UpdateView {
    // Button.bounds() is already in world coordinates.
    return {
      phase: this.phase, installed: this.offer.installed, build: this.offer.latest.build, pct: this.pct,
      action: { rect: this.action.bounds(), enabled: !this.action.disabled, label: this.actionLabel },
      later: this.modal.closeButton?.bounds() ?? { x: 0, y: 0, w: 0, h: 0 },
      status: this.status.text,
    };
  }

  private async download(): Promise<void> {
    this.set('downloading', 0);
    try {
      const { latest } = this.offer;
      await this.updater.download(apkUrl(this.latestUrl, latest.apk), latest.sha256, (done, total) => {
        const pct = total > 0 ? Math.min(100, Math.floor((done * 100) / total)) : 0;
        if (pct !== this.pct) this.set('downloading', pct);
      });
    } catch (e) {
      console.warn('app update: download failed', e);
      this.set('failed', this.pct);
      return;
    }
    if (this.closed) return;
    this.set('ready', 100);
    await this.install();
  }

  /**
   * Opens the installer, or explains the install setting when Android does not allow it yet. Each
   * answer is awaited, so the popup may have closed meanwhile (나중에): then nothing more is done
   * and no installer opens (review A-03).
   */
  private async install(): Promise<void> {
    if (this.busy || this.closed) return;
    this.setBusy(true);
    try {
      const allowed = await this.updater.canInstall();
      if (this.closed) return;
      if (!allowed) {
        this.needsSetting = true;
        this.set('ready', 100);
        return;
      }
      this.needsSetting = false;
      await this.updater.install();
      this.set('installing', 100);
    } catch (e) {
      console.warn('app update: the installer did not open', e);
      this.set('failed', 100);
    } finally {
      this.setBusy(false);
    }
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    if (this.closed) return;
    this.action.setDisabled(busy || !this.actionOn);
    this.onChange();
  }

  private act(): void {
    if (this.closed || this.busy) return;
    if (this.phase === 'failed') void this.download();
    else if (this.phase === 'ready' && this.needsSetting && this.actionLabel === '설정 열기') {
      void this.updater.openInstallSettings().then(() => true, e => {
        console.warn('app update: the install setting did not open', e);
        return false;
      }).then(opened => {
        this.settingShut = !opened;
        this.set('ready', 100, '설치');
      });
    } else void this.install();
  }

  private set(phase: UpdatePhase, pct: number, label?: string): void {
    if (this.closed) return;
    this.phase = phase;
    this.pct = pct;
    this.render(label);
    this.onChange();
  }

  private render(label?: string): void {
    const t = this.theme, c = t.colors, b = this.offer.latest.build;
    const [text, act, on] = ((): [string, string, boolean] => {
      switch (this.phase) {
        case 'downloading': return [`새 버전(빌드 ${b})을 받고 있습니다 · ${this.pct}%`, '받는 중', false];
        case 'ready': return this.needsSetting
          ? [this.settingShut
            ? "설정 화면이 열리지 않았습니다. 폰 설정의 '출처를 알 수 없는 앱 설치'에서 FUNCH를 허용한 뒤 '설치'를 눌러 주세요."
            : "설치하려면 설정에서 FUNCH의 '이 출처 허용'을 켜 주세요. 켠 뒤 돌아와서 '설치'를 누르면 됩니다.", label ?? '설정 열기', true]
          : ['다 받았습니다. 설치 화면을 엽니다.', '설치', true];
        case 'installing': return ["설치 화면에서 '업데이트'를 누르세요. 설치가 끝나면 게임을 다시 열어 주세요.", '설치 화면 다시 열기', true];
        case 'failed': return ['새 버전을 받지 못했습니다. 연결을 확인하고 다시 받거나, 다음에 켤 때 다시 확인합니다.', '다시 받기', true];
      }
    })();
    this.status.setText(text);
    this.actionLabel = act;
    this.actionOn = on;
    this.action.setLabel(act).setDisabled(!on || this.busy);
    const r = this.barRect;
    this.bar.clear().fillStyle(hexToInt(c.panelEdge)).fillRect(r.x, r.y, r.w, r.h)
      .fillStyle(hexToInt(this.phase === 'failed' ? c.danger : c.gold)).fillRect(r.x, r.y, Math.round((r.w * this.pct) / 100), r.h);
  }
}
