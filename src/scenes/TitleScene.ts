// Title (docs/ui/ui-direction.md §3.4): the key art slab with the figure `title_key` standing on
// it (guide 02 §4.8; a placeholder silhouette until that picture is loaded), the logo, a blinking "touch the screen" line, the adult notice and the
// version. A tap anywhere starts: on a first run (no player name yet, R24) the name entry opens
// — a real HTML input in an inset well, so Korean IME and phone keyboards work — and confirming
// a valid name saves it and goes on to the Lobby. Rhythm: wipe in → logo panelIn → prompt blink;
// a tap reacts at once (tapDown) and wipes to the Lobby.
// In the Android app, when the update checks (ctx.appUpdate: at launch, every few minutes and on
// coming back to the game) find a newer APK, the update popup (src/scenes/updatePopup.ts) opens
// once the title is ready with nothing open, once per build (the lobby offers it the same way);
// a tap then never starts the game until it is closed with 나중에.
import * as Phaser from 'phaser';
import type { UpdateOffer } from '../core/appUpdate';
import { normalizePlayerName } from '../core/progress';
import { playable } from '../core/standIn';
import { openingDue } from '../core/story';
import { meterOn, setMeter } from '../platform/frameMeter';
import { DIAG_REGISTRY_KEY, readDiag, type DiagRun } from '../platform/diag';
import { openDiagPanel } from '../platform/diagPanel';
import { textureResolver } from '../ui/art';
import { addBackdrop, drawBust } from '../ui/backdrop';
import { addEmbers, addStage } from '../ui/stage';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { SAFE, centerCamera, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { slantOffset } from '../ui/shapes';
import { soundCue } from '../ui/soundCue';
import { addText } from '../ui/text';
import { TextField } from '../ui/TextField';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, getCtx, type GameCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { publishState } from './hookState';
import { uiBounds } from './uiBounds';
import { ContentPopup } from './contentPopup';
import { offerAppUpdateWhenSafe, watchContentWhenSafe } from './contentWatch';
import type { BackHandler } from './backRoute';
import { QuitPopup } from './quitPopup';
import { canExit, exitApp } from '../platform/backButton';
import { UpdatePopup } from './updatePopup';

// §3.4 layout (world px).
const LOGO = { x: 120, y: 180, w: 840, h: 320 } as const;
/** The prompt, clear of the figure, under a rule that runs from the view's left edge. */
const PROMPT = { x: 120, y: 748, w: 600, h: 56 } as const;
const VERSION = { x: 120, y: 968 } as const;
/** The street the title stands in, and how dark the night lies over it: the left for the words, then behind the slab. */
const PLACE = { name: 'redevelopment', veil: 0.84, slab: 0.62 } as const;
/** The key-art slot: from here to the view's right edge, its left edge leaning 12°. */
const KEY_ART_X = 900;
/** The title figure's picture key, and where the middle of its bottom edge stands (world px). */
const KEY_ART = { key: 'title_key', x: 1400, y: 1080 } as const;
/**
 * The name entry popup: high on the screen with 결정 beside the input, so all of it stays in the
 * top 40 % of the view. A landscape phone keyboard covers the bottom 55-60 % and the page keeps its
 * size under it (AndroidManifest adjustNothing).
 */
const NAME_MODAL = { x: 480, y: 112, w: 960 } as const;
/** Taps on the version label that open the diagnostics panel: how many, within how long (ms). */
const METER_TAPS = { count: 5, ms: 2000 } as const;
/** The popup's primary button (§3.2: 360x104 in popups). */
const POPUP_PRIMARY_W = 360;

/** The title screen, with the first-run name entry. */
export class TitleScene extends Phaser.Scene implements BackHandler {
  private theme!: Theme;
  private ready = false;
  /** The title figure shown, or null for the placeholder silhouette. */
  private keyArt: string | null = null;
  private leaving = false;
  /** The diagnostics panel is open (a tap then never starts the game). */
  private diagOpen = false;
  private modal: Modal | null = null;
  private field: TextField | null = null;
  private confirm: Button | null = null;
  private counter: Phaser.GameObjects.Text | null = null;
  private hint: Phaser.GameObjects.Text | null = null;
  private prompt!: Phaser.GameObjects.Text;
  /** The version label's tap zone (five taps open the diagnostics panel). */
  private versionZone: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** The line under the logo when the save could not be read, else null. */
  private saveLine: string | null = null;
  /** The app update check: off without an updater (the web), checking, or done. */
  private updateCheck: 'off' | 'checking' | 'done' = 'off';
  /** The app update popup while it is open. */
  private updatePopup: UpdatePopup | null = null;
  /** The content popup while it is open. */
  private contentPopup: ContentPopup | null = null;
  /** The quit card (the back button with nothing open), while it is open. */
  private quit: QuitPopup | null = null;

  constructor() { super('Title'); }

  create(): void {
    const ctx = getCtx(this);
    screenMusic(this, 'title');
    const t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    this.ready = false;
    this.diagOpen = false;
    this.leaving = false;
    this.modal = null;
    this.field = null;
    this.confirm = null;
    this.updatePopup = null;
    this.contentPopup = null;
    this.quit = null;
    this.updateCheck = ctx.appUpdate ? 'checking' : 'off';
    this.input.enabled = true;
    centerCamera(this);
    // A content release found meanwhile is fetched or asked about here once nothing is open (ctx.content).
    watchContentWhenSafe(this, () => this.ready && !this.leaving && !this.diagOpen && this.modal === null && this.quit === null, () => this.openContent());
    // A newer APK build is offered here (or in the lobby) once nothing is open (ctx.appUpdate).
    offerAppUpdateWhenSafe(this, () => this.ready && !this.leaving && !this.diagOpen && this.modal === null && this.quit === null, (offer, up) => this.openUpdate(offer, up));
    const up = ctx.appUpdate;
    if (up) {
      const checked = (): void => {
        if (!up.offers.checked || this.updateCheck === 'done') return;
        this.updateCheck = 'done';
        this.publish();
      };
      const off = up.offers.onChange(checked);
      this.events.once('shutdown', off);
      checked();
    }

    // Key art: a slab from KEY_ART_X to beyond the view's right edge, a bust standing in it.
    // Behind it the ruined street, darkest under the words; the slab burns from its foot.
    const night = hexToInt(col.ink);
    const art = textureResolver(this.textures);
    const keyArt = this.keyArt = art(KEY_ART.key) ?? art('taeho_default_neutral') ?? art('ijun_default_neutral');
    addStage(this, art('bg_title') ? 'title' : PLACE.name);
    addBackdrop(this, t, (g, v) => {
      g.clear().fillGradientStyle(night, night, night, night, 0.94, 0.03, 0.98, 0.26).fillRect(v.x, v.y, v.w, v.h);
      if (!keyArt) drawBust(g, { x: 1060, y: 60, w: 820, h: 1020 }, t.colors.ink);
    });
    addEmbers(this, ctx.tuning.battle.embers, hexToInt(mix(col.accent, col.gold, 0.4)), 0);
    if (keyArt) {
      const hero = this.add.image(KEY_ART.x, 0, keyArt).setOrigin(0.5, 0);
      hero.setScale(Math.min(1480 / hero.width, 2460 / hero.height));
      this.tweens.add({ targets: hero, x: { from: KEY_ART.x + 88, to: KEY_ART.x }, duration: t.motion.cutin.ms, ease: t.motion.cutin.ease });
    }

    // Logo block: the wordmark (placeholder until the logo art, §7) scaled into the logo slot,
    // then the ember bar under it.
    const logo = this.add.container(0, 0);
    const word = addText(this, t, 'title', 'FUNCH', col.paper).setLetterSpacing(-4);
    const k = Math.min(LOGO.w / word.width, (LOGO.h - sp[7]) / word.height);
    word.setScale(k).setResolution(Math.ceil(k)).setPosition(LOGO.x - sp[2], LOGO.y);
    const barY = LOGO.y + word.height * k + sp[2], barH = sp[2], barW = sp[11];
    const bar = this.add.graphics().fillStyle(hexToInt(col.accent)).fillPoints(vecs([
      { x: LOGO.x + slantOffset(barH, t.shape.slantDeg), y: barY }, { x: LOGO.x + barW, y: barY },
      { x: LOGO.x + barW - slantOffset(barH, t.shape.slantDeg), y: barY + barH }, { x: LOGO.x, y: barY + barH },
    ]), true);
    logo.add([word, bar]);

    this.prompt = addText(this, t, 'labelSmall', '화면을 터치하세요', col.text)
      .setOrigin(0, 0.5).setPosition(PROMPT.x, PROMPT.y + PROMPT.h / 2).setAlpha(0);
    // In an APK the build number follows (its versionCode, the one the app update compares).
    const build = __FUNCH_BUILD_NUMBER__ > 0 ? ` (${__FUNCH_BUILD_NUMBER__})` : '';
    const version = addText(this, t, 'numberSmall', `VER ${ctx.appVersion}${build}`, col.textDim).setPosition(VERSION.x, VERSION.y);
    addText(this, t, 'caption', '성인 전용 · 19+', col.gold).setOrigin(0, 0.5).setPosition(version.x + version.width + sp[5], version.y + version.height / 2);
    this.saveLine = !ctx.recovered ? null : ctx.saveLocked
      ? '저장 데이터를 읽지 못해 새로 시작합니다. 원래 데이터를 지키려고 이번 실행은 저장하지 않습니다.'
      : '저장 데이터를 읽지 못해 새로 시작합니다. 원래 데이터는 따로 보관했습니다.';
    if (ctx.settingsUnreadable && !this.saveLine) {
      this.saveLine = '설정을 읽지 못해 가리기를 켰습니다. 설정 변경은 이번 실행에만 적용됩니다. 앱을 다시 시작해 주세요.';
    }
    if (this.saveLine) {
      addText(this, t, 'caption', this.saveLine, col.danger, { wrapWidth: LOGO.w - sp[9] }).setPosition(PROMPT.x, PROMPT.y + PROMPT.h + sp[5]);
    }

    // Tap anywhere: a zone over the whole safe area, below everything that can be pressed; a tap
    // the title takes sounds the button tap.
    const start = this.add.zone(SAFE.x, SAFE.y, SAFE.w, SAFE.h).setOrigin(0).setInteractive();
    start.on('pointerup', () => { if (this.onStart()) soundCue(this, 'ui.tap'); });
    this.addMeterSwitch(version);

    // Rhythm: wipe in, the logo rises in (panelIn), then the prompt starts to blink.
    const m = t.motion;
    logo.setAlpha(0).setY(sp[5]);
    wipeIn(this, t, () => {
      this.tweens.add({
        targets: logo, alpha: 1, y: 0, duration: m.panelIn.ms, ease: m.panelIn.ease,
        onComplete: () => {
          this.tweens.add({ targets: this.prompt, alpha: { from: 1, to: 0.25 }, duration: m.blink.ms / 2, ease: m.blink.ease, yoyo: true, repeat: -1 });
          this.ready = true;
          this.publish();
        },
      });
    });
    this.publish();
  }

  /**
   * Five taps on the version label within METER_TAPS.ms open the diagnostics panel (frame meter,
   * MSAA, frame cap: src/platform/diagPanel.ts). The label's zone sits over the tap-anywhere zone,
   * and while the panel is open a tap never starts the game.
   */
  private addMeterSwitch(version: Phaser.GameObjects.Text): void {
    const pad = this.theme.space[4];
    this.versionZone = { x: version.x - pad, y: version.y - pad, w: version.width + 2 * pad, h: version.height + 2 * pad };
    const z = this.versionZone;
    const zone = this.add.zone(z.x, z.y, z.w, z.h).setOrigin(0).setInteractive();
    let taps: number[] = [];
    zone.on('pointerup', () => {
      const now = this.time.now;
      taps = [...taps.filter(at => now - at < METER_TAPS.ms), now];
      if (taps.length < METER_TAPS.count || this.diagOpen) return;
      taps = [];
      const run = this.registry.get(DIAG_REGISTRY_KEY) as DiagRun | undefined;
      if (!run) return;
      this.diagOpen = true;
      this.publish();
      openDiagPanel({
        theme: this.theme, running: run.running, kept: readDiag(run.defaults), defaults: run.defaults,
        meter: meterOn(), onMeter: setMeter, onClose: () => { this.diagOpen = false; this.publish(); }, restart: () => location.reload(),
      });
    });
  }

  /**
   * The back button with no popup open (backRoute.ts): as on the lobby, 「게임을 끝낼까요?」 where the
   * game can quit itself. Nothing while the diagnostics panel (a page panel, not a popup) is open.
   */
  onBack(): boolean {
    if (!this.ready || this.leaving || this.diagOpen || this.modal || this.updatePopup || this.contentPopup || this.quit || !canExit()) return true;
    this.quit = new QuitPopup(this, this.theme, {
      trouble: () => getCtx(this).saveTrouble(),
      onQuit: () => exitApp(),
      onClose: () => { this.quit = null; this.publish(); },
      onChange: () => this.publish(),
    });
    this.publish();
    return true;
  }

  /** Opens the update popup for `offer` (offerAppUpdateWhenSafe: the title is up with nothing open). */
  private openUpdate(offer: UpdateOffer, up: NonNullable<GameCtx['appUpdate']>): void {
    const popup = this.updatePopup = new UpdatePopup(this, this.theme, offer, up.updater, up.url, () => this.publish(), () => {
      if (this.updatePopup === popup) this.updatePopup = null;
      if (this.modal === popup.modal) this.modal = null;
      this.publish();
    });
    this.modal = popup.modal;
    this.publish();
  }

  /** Opens the content popup (watchContentWhenSafe: the title is up with nothing open). */
  private openContent(): void {
    const popup = this.contentPopup = new ContentPopup(this, this.theme, getCtx(this).content, this.scene.key, () => this.publish(), () => {
      if (this.contentPopup === popup) this.contentPopup = null;
      if (this.modal === popup.modal) this.modal = null;
      this.publish();
    });
    this.modal = popup.modal;
    // The buttons' rects are final once the popup has come in.
    this.time.delayedCall(this.theme.motion.panelIn.ms, () => this.publish());
    this.publish();
  }

  /**
   * A tap on the screen: open the name entry on a first run, else go to the Lobby. False (nothing
   * happens) before the title is up, while leaving or with a popup or the diagnostics panel open.
   */
  private onStart(): boolean {
    if (!this.ready || this.leaving || this.modal || this.quit || this.diagOpen) return false;
    const t = this.theme;
    this.tweens.add({ targets: this.prompt, scale: t.shape.pressScale, duration: t.motion.tapDown.ms, ease: t.motion.tapDown.ease, yoyo: true });
    if (getCtx(this).progress.playerName === '') this.openNameEntry();
    else this.leave();
    return true;
  }

  private leave(): void {
    this.leaving = true;
    this.publish();
    const ctx = getCtx(this), opening = ctx.tuning.openingScene;
    // The opening story plays until it has been seen (also after quitting in the middle of it);
    // it opens from the lobby's side, so a chain that stops early returns there. One that stands in
    // for content this boot does not have waits for a boot that has it (standIn.ts).
    if (openingDue(ctx.progress, opening) && playable(ctx.pack, opening)) wipeTo(this, this.theme, 'Story', { sceneId: opening, from: 'Lobby' });
    else wipeTo(this, this.theme, 'Greet');
  }

  /** The first-run name entry (R24): title, a hint, the input well with a counter, and 결정. */
  private openNameEntry(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, max = ctx.tuning.playerNameMax;
    const line = (token: keyof Theme['text']): number => Math.round(t.text[token].size * t.text[token].lineHeight);
    const wellH = t.sizes.buttonH;
    const h = 2 * sp[6] + line('subheading') + sp[5] + line('caption') + sp[4] + wellH;
    const rect: Rect = { ...NAME_MODAL, h };
    const modal = this.modal = new Modal(this, rect, {
      title: `${ctx.playerTitle}의 이름`, theme: t,
      onClose: () => { this.modal = null; this.confirm = null; this.publish(); },
    });
    modal.closeButton?.setName('close');
    const b = modal.contentRect();
    const help = addText(this, t, 'caption', `이야기 속에서 불릴 이름입니다. 최대 ${max}자.`, col.textDim).setPosition(b.x, b.y);
    const wellY = help.y + help.height + sp[4];
    const well = new Panel(this, b.x, wellY, b.w - POPUP_PRIMARY_W - sp[5], wellH, { variant: 'inset', theme: t });
    const wc = well.content();
    this.counter = addText(this, t, 'numberSmall', `0 / ${max}`, col.textDim).setOrigin(1, 0.5).setPosition(wc.x + wc.w, wellH / 2);
    this.hint = addText(this, t, 'body', '이름 입력', col.textDim).setOrigin(0, 0.5).setPosition(wc.x, wellH / 2).setAlpha(0.6);
    well.add([this.counter, this.hint]);
    const confirm = this.confirm = new Button(this, 0, 0, {
      label: '결정', variant: 'primary', width: POPUP_PRIMARY_W, disabled: true, theme: t, onTap: () => this.confirmName(),
    });
    confirm.setName('confirm').setPosition(b.x + b.w - confirm.faceW, wellY + (wellH - confirm.faceH) / 2);
    modal.panel.add([help, well, confirm]);

    // The HTML input goes in once the panel has settled where it will stay.
    const fieldRect: Rect = {
      x: rect.x + well.x + wc.x, y: rect.y + wellY + sp[2], w: wc.w - this.counter.width - sp[5], h: wellH - 2 * sp[2],
    };
    this.time.delayedCall(t.motion.panelIn.ms, () => {
      if (this.modal !== modal || modal.closing) return;
      this.field = new TextField(this, fieldRect, {
        id: 'player-name', maxLength: max, token: 'subheading', theme: t,
        onInput: () => this.onNameInput(), onSubmit: () => this.confirmName(),
      });
      this.field.focus();
      this.publish();
    });
    const dropField = (): void => { this.field?.destroy(); this.field = null; };
    modal.once('closing', dropField);
    modal.once('destroy', dropField);
    this.publish();
  }

  private onNameInput(): void {
    const max = getCtx(this).tuning.playerNameMax, value = this.field?.value ?? '';
    this.counter?.setText(`${value.length} / ${max}`).setColor(value.length > max ? this.theme.colors.danger : this.theme.colors.textDim);
    this.hint?.setVisible(value === '');
    this.confirm?.setDisabled(normalizePlayerName(value, max) === null);
    this.publish();
  }

  /**
   * Saves a valid name and leaves for the Lobby; an invalid one does nothing (the button is off).
   * False (nothing happens, 결정 sounds no tap) for an invalid name, without the input (before it
   * comes in, or once the popup is closing) or while the title is leaving.
   */
  private confirmName(): boolean {
    if (!this.field || this.leaving) return false;
    const ctx = getCtx(this);
    const name = normalizePlayerName(this.field.value, ctx.tuning.playerNameMax);
    if (name === null) return false;
    void commitProgress(this, { ...ctx.progress, playerName: name });
    this.field.destroy();
    this.field = null;
    this.leave();
    return true;
  }

  private publish(): void {
    const c = this.confirm;
    publishState(this, 'title', {
      ready: this.ready && !this.leaving,
      modal: this.quit ? 'quit' : this.contentPopup ? 'content' : this.updatePopup ? 'update' : this.modal ? 'name' : null,
      targets: { start: { ...PROMPT }, version: this.versionZone },
      diag: this.diagOpen,
      saveLine: this.saveLine,
      confirm: c ? { rect: c.bounds(), enabled: !c.disabled } : null,
      panel: this.modal ? this.modal.bounds() : null,
      nameLength: this.field?.value.length ?? 0,
      art: this.keyArt,
      updateCheck: this.updateCheck,
      update: this.updatePopup?.view() ?? null,
      content: this.contentPopup?.view() ?? null,
      quit: this.quit?.view() ?? null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
