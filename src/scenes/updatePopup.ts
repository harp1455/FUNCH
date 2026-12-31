// The app update popup of the title and the lobby: a newer APK is in the game-latest release
// (src/core/appUpdate.ts). It asks first (spec 2026-12-26-first-run-and-content-download §3.7):
// it opens saying which build there is and how much there is to download, and nothing is fetched
// until 받기. While the APK comes the line says how much has arrived, and Android's installer
// opens when it is in. Android asks the player to confirm the install, and the first time to allow
// FUNCH as an install source, so the popup says what to press. 나중에 closes it and the game goes
// on; during a download it also stops the download (Updater.cancel) and what came is thrown away.
// That build is offered again at the next launch, and a newer build as soon as a check finds it
// (src/core/updateWatch.ts).
import type * as Phaser from 'phaser';
import { apkUrl, type UpdateOffer } from '../core/appUpdate';
import { formatBytes, formatProgress, percent } from '../core/format';
import type { Updater } from '../platform/appUpdate';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/**
 * Where the update stands: asking (nothing downloaded yet), downloading, downloaded and waiting on
 * the player, installer open, failed.
 */
export type UpdatePhase = 'offer' | 'downloading' | 'ready' | 'installing' | 'failed';

/** What the title or the lobby publishes about the popup (window.game.state.title.update, .lobby.update). */
export type UpdateView = {
  phase: UpdatePhase;
  installed: number;
  build: number;
  /** How much there is to download, in bytes (latest.json's `size`). */
  size: number;
  /** Download progress, 0..100 (0 while it only asks). */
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

/** Opens the popup on its question; the download starts when the player presses 받기. */
export class UpdatePopup {
  readonly modal: Modal;
  private phase: UpdatePhase = 'offer';
  private pct = 0;
  /** How many bytes of the APK have come, of how many (latest.json's size until the download says its own). */
  private done = 0;
  private total: number;
  /** The install setting is off: the action opens it (then becomes 설치). */
  private needsSetting = false;
  /** The phone did not open that setting for us: the popup says where the player finds it. */
  private settingShut = false;
  /** True from 나중에 on (before the exit motion ends): nothing more is shown, opened or reported. */
  private closed = false;
  /**
   * An install request is in flight (Android is asked whether FUNCH may install, or the installer
   * is opening): the action waits, so one tap never opens the installer twice (review A-03).
   */
  private busy = false;
  /** What the action button says now, and whether its phase lets it be pressed. */
  private actionLabel = '받기';
  private actionOn = true;
  private readonly status: Phaser.GameObjects.Text;
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly action: Button;
  private readonly barRect: Rect;

  /**
   * @param onChange called whenever what the popup shows changes (the screen republishes)
   * @param onClose called once the popup has closed
   * @example this.updatePopup = new UpdatePopup(this, theme, offer, up.updater, up.url, () => this.publish(), () => { this.updatePopup = null; });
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
    this.total = offer.latest.size;
    const line = (token: keyof Theme['text'], n = 1): number => Math.round(t.text[token].size * t.text[token].lineHeight) * n;
    const h = 2 * sp[6] + line('numberSmall') + sp[2] + line('subheading') + sp[5] + line('body', 2) + sp[4] + BAR_H + sp[5] + t.sizes.buttonH;
    this.modal = new Modal(scene, { ...RECT, h }, {
      title: '새 버전이 있습니다', eyebrow: `BUILD ${offer.installed} → ${offer.latest.build}`, closeLabel: '나중에', theme: t,
      onClose,
    });
    // 나중에 counts from the tap, not from the end of the exit motion (and a popup taken away with
    // its screen has left too).
    this.modal.once('closing', () => this.leave());
    this.modal.once('destroy', () => this.leave());
    this.modal.closeButton?.setName('later');
    const b = this.modal.contentRect();
    this.status = addText(scene, t, 'body', '', t.colors.text, { wrapWidth: b.w }).setPosition(b.x, b.y);
    this.barRect = { x: b.x, y: b.y + line('body', 2) + sp[4], w: b.w, h: BAR_H };
    this.bar = scene.add.graphics();
    this.action = new Button(scene, 0, 0, { label: this.actionLabel, variant: 'primary', width: ACTION_W, theme: t, onTap: () => this.act() });
    this.action.setName('update-action').setPosition(b.x + b.w - this.action.faceW, this.barRect.y + BAR_H + sp[5]);
    this.modal.panel.add([this.status, this.bar, this.action]);
    this.render();
  }

  /** What the title or the lobby publishes. */
  view(): UpdateView {
    // Button.bounds() is already in world coordinates.
    return {
      phase: this.phase, installed: this.offer.installed, build: this.offer.latest.build, size: this.offer.latest.size, pct: this.pct,
      action: { rect: this.action.bounds(), enabled: !this.action.disabled, label: this.actionLabel },
      later: this.modal.closeButton?.bounds() ?? { x: 0, y: 0, w: 0, h: 0 },
      status: this.status.text,
    };
  }

  /**
   * 나중에 (or the popup went with its screen): from here on nothing is shown or opened, and a
   * download that runs is stopped. The updater may have no cancel (it is optional): the download
   * then runs to its end and is left unused.
   */
  private leave(): void {
    if (this.closed) return;
    const running = this.phase === 'downloading';
    this.closed = true;
    if (!running) return;
    void Promise.resolve().then(() => this.updater.cancel?.()).catch((e: unknown) => {
      console.warn('app update: the download did not stop', e);
    });
  }

  /** 받기 (and 다시 받기): downloads the APK from its start, then goes on to the installer. */
  private async download(): Promise<void> {
    const { latest } = this.offer;
    this.done = 0;
    this.total = latest.size;
    this.set('downloading', 0);
    try {
      await this.updater.download(apkUrl(this.latestUrl, latest.apk), latest.sha256, (done, total) => {
        // The answer's own length when it has one, else the size latest.json gives.
        const all = total > 0 ? total : latest.size;
        const pct = percent(done, all);
        if (pct === this.pct) return;
        this.done = done;
        this.total = all;
        this.set('downloading', pct);
      });
    } catch (e) {
      // 나중에 stopped it: that is the player's choice, not a failure to show or to report.
      if (this.closed) return;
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

  /**
   * The action button (받기, 설정 열기, 설치, 설치 화면 다시 열기, 다시 받기). False (nothing happens,
   * no tap sound) from 나중에 on, while an install request is in flight, or while it downloads.
   */
  private act(): boolean {
    if (this.closed || this.busy || this.phase === 'downloading') return false;
    if (this.phase === 'offer' || this.phase === 'failed') void this.download();
    else if (this.phase === 'ready' && this.needsSetting && this.actionLabel === '설정 열기') {
      void this.updater.openInstallSettings().then(() => true, e => {
        console.warn('app update: the install setting did not open', e);
        return false;
      }).then(opened => {
        this.settingShut = !opened;
        this.set('ready', 100, '설치');
      });
    } else void this.install();
    return true;
  }

  private set(phase: UpdatePhase, pct: number, label?: string): void {
    if (this.closed) return;
    this.phase = phase;
    this.pct = pct;
    this.render(label);
    this.onChange();
  }

  private render(label?: string): void {
    const t = this.theme, c = t.colors, { build: b, size } = this.offer.latest;
    const [text, act, on] = ((): [string, string, boolean] => {
      switch (this.phase) {
        case 'offer': return [`새 버전(빌드 ${b})이 있습니다. 받을 크기 ${formatBytes(size)}.`, '받기', true];
        case 'downloading':
          return [`새 버전(빌드 ${b})을 받고 있습니다 · ${this.pct}% (${formatProgress(this.done, this.total)})`, '받는 중', false];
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
    this.bar.clear();
    // The question has no bar: nothing is coming yet, and an empty one would read as a stall.
    if (this.phase === 'offer') return;
    this.bar.fillStyle(hexToInt(c.panelEdge)).fillRect(r.x, r.y, r.w, r.h)
      .fillStyle(hexToInt(this.phase === 'failed' ? c.danger : c.gold)).fillRect(r.x, r.y, Math.round((r.w * this.pct) / 100), r.h);
  }
}
