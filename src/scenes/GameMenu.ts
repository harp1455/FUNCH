// The top band's 메뉴 plate (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §4): a
// popup with the player's settings (글자 속도, 자동 진행, 막기 판정, 잠긴 장면 예고, 대사 글자 크기, 화면 흔들림, CG 감상, 공공장소 가리기, 소리 — stored at once,
// commitSettings), 도움말 (how 열기, 히트, 과열, 케어 and 결속 장면 work), the build's versions, and one
// screen action the caller gives (the lobby's 타이틀로, the story's 이야기 나가기), and 데이터 초기화.
// Every screen with the plate opens the same popup; it swallows taps under it like any Modal.
// Layout (통합 할 일 5): the popup fills the help's rect. The settings rows (ROWS, a plain list that
// later rows are appended to) run down the left column in a RowPager, which pages them a row at a
// time once they outgrow it; the 도움말, action and 데이터 초기화 tiles stand at the top of the right
// column and the versions at its foot.
// 데이터 초기화 (the user's ask, 2026-12-28: a way to start over while testing) opens a popup that
// says what goes and what stays, and wipes only once its Danger button is held for config
// dangerHoldMs: then the game reloads and starts again as a new game (GameCtx.resetData,
// src/platform/resetData.ts). If the wipe fails, the popup says so and the game goes on as it was.
import * as Phaser from 'phaser';
import { CARE_ACTIONS } from '../core/care';
import { careHelpText } from '../core/careLead';
import { BLOCK_ASSISTS, CG_VIEWS, COVERS, LOCKED_PREVIEWS, SHAKES, SOUNDS, SPEEDS, TEXT_SIZES, type Settings } from '../core/settings';
import type { Tuning } from '../core/tuning';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { RowPager } from '../ui/RowPager';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { commitSettings, getCtx } from './ctx';

/** The help popup, and the menu's own rect (the same: the menu holds more rows now and later). */
const HELP = { x: 240, y: 24, w: 1440, h: 1032 } as const;
const BOX = HELP;
/** A setting's step button. */
const STEP = { w: 216, h: 88, gap: 14 } as const;
/** The width of a row's label, left of its steps. */
const LABEL_W = 260;
/** The right column: its tiles' size (도움말, the screen's action, 데이터 초기화). */
const TILE = { w: 320, h: 96 } as const;
/** The 데이터 초기화 popup, centred on the safe area over the menu. */
const RESET = { x: 400, y: 310, w: 1120, h: 460 } as const;
/** Its Danger button (held to confirm). */
const RESET_GO = { w: 360, h: 96 } as const;

/** What the 데이터 초기화 popup says: what a reset does, what it takes away and what it leaves. */
const RESET_TEXT = {
  title: '데이터 초기화',
  body: '지금까지의 진행을 모두 지우고 처음부터 다시 시작합니다. 되돌릴 수 없어요.',
  gone: '지워지는 것: 이야기와 토벌 진행, 동료 합류, 호감도, 강화, 결속 장면, 재화와 칭호, 이름, 이 기기에서 본 안내와 이벤트 알림',
  kept: '남는 것: 설정(대표 동료 포함), 성인 확인, 받아 둔 콘텐츠',
  hint: '길게 눌러 초기화',
  working: '초기화하는 중…',
  failed: '초기화하지 못했어요. 잠시 뒤 다시 해 주세요.',
} as const;

/**
 * The 히트 entry's lines: every way 히트 builds up, the augments' body change only while config
 * augmentHeat gives it some (core run.ts bodyHeat).
 */
const heatHelpText = (tuning: Pick<Tuning, 'augmentHeat'>): string =>
  `동료는 힘을 쓰거나 다치면 히트가 쌓입니다. 출격하면 전투마다 쌓이고, 필살기를 쓰거나 쓰러지${tuning.augmentHeat > 0 ? '거나 증강으로 몸이 바뀌' : ''}면 더 쌓이며, 함께 훈련해도 오릅니다. 식히거나 쉬게 해서는 빠지지 않고, 풀어 줘야만 빠집니다.`;

/** The help text: one heading and its lines per system (a function of the tuning where numbers decide them). */
const HELP_TEXT: readonly { head: string; body: string | ((tuning: Tuning) => string) }[] = [
  { head: '약점과 협공', body: '적 이름 옆의 표시가 약점입니다. 같은 표시의 스킬로 때리면 체력 아래의 자세가 깎이고, 모두 깎으면 무너져 전원 협공을 부를 수 있습니다.' },
  { head: '열기와 막기', body: '열기는 전투 안에서 팀이 함께 모으고 쓰는 힘입니다. 기본 공격은 열기를 모으고 강한 스킬은 열기를 씁니다. 적이 힘을 모으면 다음 공격이 크니, 그 전에 무너뜨리거나 고리가 겹칠 때 화면을 눌러 막기 신호를 주세요.' },
  { head: '히트', body: heatHelpText },
  { head: '과열', body: '히트가 가득 차면 과열되어 출격할 수 없고, 케어의 「과열 진정」으로 풀어 줘야 합니다. 안 본 결속 장면은 끝까지 보고, 본 장면은 다시 보거나 스킵할 수 있습니다. 결속 장면이나 습격 이벤트를 처음 끝까지 보면 그 동료의 히트도 0이 됩니다.' },
  // Built from data/care_actions.json (core/careLead.ts careHelpText), so it stays true when the numbers change.
  { head: '케어', body: careHelpText(CARE_ACTIONS) },
  { head: '결속 장면', body: '조건을 채우면 해금되고, 처음 끝까지 보면 그 동료의 능력치가 영구히 오릅니다. 본 장면은 회상에서 다시 볼 수 있고, 잠긴 장면은 흐린 그림과 예고로 미리 보입니다.' },
];

/**
 * The settings' rows, top to bottom: the setting, its label and its steps (two or three). A plain
 * list: a new setting is one more entry here (its buttons are named `<key>-<step id>`).
 */
const ROWS: readonly { key: keyof Settings; label: string; steps: readonly { id: string; label: string }[] }[] = [
  { key: 'textSpeed', label: '글자 속도', steps: SPEEDS },
  { key: 'autoSpeed', label: '자동 진행', steps: SPEEDS },
  { key: 'block', label: '막기 판정', steps: BLOCK_ASSISTS },
  { key: 'lockedPreview', label: '잠긴 장면 예고', steps: LOCKED_PREVIEWS },
  { key: 'textSize', label: '대사 글자 크기', steps: TEXT_SIZES },
  { key: 'shake', label: '화면 흔들림', steps: SHAKES },
  { key: 'cgView', label: 'CG 감상', steps: CG_VIEWS },
  { key: 'cover', label: '공공장소 가리기', steps: COVERS },
  { key: 'sound', label: '소리', steps: SOUNDS },
];

/** What the menu offers besides settings, help and versions. */
export type MenuOptions = {
  /** The screen's own action (e.g. 타이틀로), or none. */
  action?: { label: string; run: () => void };
  /** Called with the new tuning when a setting changes (an open dialogue window takes it). */
  onSettings?: () => void;
  /** Called once the popup has closed. */
  onClose?: () => void;
  /** Called after anything on the popup changed (a setting, help opened or closed): the screen publishes its state. */
  onChange?: () => void;
};

/**
 * The menu popup. Open one with `new GameMenu(scene, theme, opts)`; it closes itself (닫기, or the
 * action, which closes it first).
 * @example this.gameMenu = new GameMenu(this, t, { action: { label: '타이틀로', run: () => this.go('Title') }, onClose: () => { this.gameMenu = null; } });
 */
export class GameMenu {
  readonly modal: Modal;
  /** The step buttons of the rows in view by `<setting>-<step>`, and the close, action and help buttons (published for the checks). */
  readonly buttons = new Map<string, Button>();
  private help: Modal | null = null;
  /** Whether the open help's text ends inside its content rect (published for the checks). */
  private helpFits = false;
  /** The 데이터 초기화 popup while it is up. */
  private reset: { modal: Modal; go: Button; status: Phaser.GameObjects.Text; fits: boolean } | null = null;
  /** True from the completed hold until the wipe has failed (a wipe that works reloads the page). */
  private resetting = false;
  /** True once a wipe failed, until the popup closes. */
  private resetFailed = false;
  /** The settings rows down the left column, paged a row at a time once they outgrow it. */
  private readonly pager: RowPager;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, private readonly opts: MenuOptions) {
    const t = theme, col = t.colors, sp = t.space, ctx = getCtx(scene);
    this.modal = new Modal(scene, { ...BOX }, { title: '메뉴', theme: t, onClose: () => opts.onClose?.() });
    const c = this.modal.contentRect(), panel = this.modal.panel;
    if (this.modal.closeButton) this.buttons.set('close', this.modal.closeButton);
    const side = c.x + c.w - TILE.w;

    // 설정, then the rows down the left column (paged when they outgrow it).
    const head = addText(scene, t, 'caption', '설정', col.gold).setPosition(c.x, c.y);
    panel.add(head);
    const top = c.y + head.height + sp[3];
    const area = { x: c.x, y: top, w: side - sp[7] - c.x, h: c.y + c.h - top };
    this.pager = new RowPager(scene, panel, area, STEP.h + sp[4], {
      theme: t, count: () => ROWS.length, render: (i, y) => this.row(i, y),
      blocked: () => this.help !== null || this.reset !== null || this.modal.closing, onScroll: () => this.opts.onChange?.(),
    }, { x: BOX.x + area.x, y: BOX.y + area.y });

    // A rule between the columns; 도움말 and the screen's action at the top of the right one.
    const ruleX = side - sp[7] / 2;
    panel.add(scene.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(ruleX, top, t.shape.edge, area.h));
    const help = new Button(scene, side, top, { label: '도움말', variant: 'secondary', width: TILE.w, height: TILE.h, caption: '전투 · 히트 · 케어', theme: t, onTap: () => this.openHelp() }).setName('help');
    panel.add(help);
    this.buttons.set('help', help);
    let tileY = top + TILE.h + sp[5];
    if (opts.action) {
      const a = opts.action;
      const act = new Button(scene, side, tileY, { label: a.label, variant: 'secondary', width: TILE.w, height: TILE.h, caption: ' ', theme: t, onTap: () => this.act(a.run) }).setName('action');
      panel.add(act);
      this.buttons.set('action', act);
      tileY += TILE.h + sp[5];
    }
    const reset = new Button(scene, side, tileY, { label: '데이터 초기화', variant: 'secondary', width: TILE.w, height: TILE.h, caption: '처음부터 다시', theme: t, onTap: () => this.openReset() }).setName('reset');
    panel.add(reset);
    this.buttons.set('reset', reset);

    // Versions, at the foot of the right column.
    const ver = addText(scene, t, 'numberSmall', '', col.textDim).setOrigin(0, 1).setPosition(side, c.y + c.h);
    fitText(ver, `VER ${ctx.appVersion} · CONTENT ${ctx.pack.version}`, { w: TILE.w, h: ver.height }, 0.75);
    panel.add(ver);
  }

  /** True while the help popup is up over the menu. */
  get helpOpen(): boolean { return this.help !== null; }

  /** True while the 데이터 초기화 popup is up over the menu. */
  get resetOpen(): boolean { return this.reset !== null; }

  /** The menu's world rect. */
  bounds(): Rect { return this.modal.bounds(); }

  /** Closes the help and 데이터 초기화 popups (if up) and the menu; not while a wipe is under way. */
  close(): void {
    if (this.resetting) return;
    this.help?.close();
    this.reset?.modal.close();
    this.modal.close();
  }

  /** A button's world rect and whether it takes taps (for the checks). */
  view(): Record<string, { rect: Rect; enabled: boolean; selected: boolean }> & {
    helpOpen: boolean; helpFits: boolean;
    /** The 데이터 초기화 popup: up or not, its text inside its box, a wipe under way, a wipe that failed. */
    resetOpen: boolean; resetFits: boolean; resetting: boolean; resetFailed: boolean;
  } {
    const r = this.reset;
    const shown = [
      ...this.buttons,
      ...(this.help?.closeButton ? [['helpClose', this.help.closeButton] as const] : []),
      ...(r ? [['resetGo', r.go] as const] : []),
      ...(r?.modal.closeButton ? [['resetCancel', r.modal.closeButton] as const] : []),
    ];
    const out = Object.fromEntries(shown.map(([k, b]) => [k, { rect: b.bounds(), enabled: !b.disabled, selected: b.selected }]));
    return Object.assign(out, {
      helpOpen: this.help !== null, helpFits: this.help !== null && this.helpFits,
      resetOpen: r !== null, resetFits: r !== null && r.fits, resetting: this.resetting, resetFailed: this.resetFailed,
    });
  }

  /**
   * A step button: stores setting `key` as `v` at once. False (nothing happens, no tap sound) while
   * the menu closes or the 데이터 초기화 popup is up.
   */
  private set(key: keyof Settings, v: string): boolean {
    if (this.modal.closing || this.reset !== null) return false;
    const ctx = getCtx(this.scene);
    const next = { ...ctx.settings, [key]: v } as Settings;
    commitSettings(this.scene, next);
    this.paintSteps(next);
    this.opts.onSettings?.();
    this.opts.onChange?.();
    return true;
  }

  private paintSteps(s: Settings): void {
    for (const { key, steps } of ROWS) {
      for (const step of steps) this.buttons.get(`${key}-${step.id}`)?.setSelected(s[key] === step.id);
    }
  }

  /**
   * Row `i` with its top at `y` (the pager's coordinates): the label, then a button per step, the
   * one set now selected. Its buttons are listed while the row is in view.
   */
  private row(i: number, y: number): Phaser.GameObjects.GameObject[] {
    const scene = this.scene, t = this.theme, sp = t.space, { key, label, steps } = ROWS[i];
    const settings = getCtx(scene).settings;
    const name = addText(scene, t, 'cue', '', t.colors.paper).setOrigin(0, 0.5).setPosition(0, y + STEP.h / 2);
    fitText(name, label, { w: LABEL_W - sp[4], h: STEP.h }, 0.75);
    const items: Phaser.GameObjects.GameObject[] = [name];
    steps.forEach((s, k) => {
      const id = `${key}-${s.id}`;
      const b = new Button(scene, LABEL_W + k * (STEP.w + STEP.gap), y, {
        label: s.label, variant: 'secondary', width: STEP.w, height: STEP.h, theme: t, onTap: () => this.set(key, s.id),
      }).setName(id).setSelected(settings[key] === s.id);
      this.buttons.set(id, b);
      b.once(Phaser.GameObjects.Events.DESTROY, () => { if (this.buttons.get(id) === b) this.buttons.delete(id); });
      items.push(b);
    });
    return items;
  }

  /**
   * The screen's action tile: closes the menu, then runs the action. False (nothing happens, no tap
   * sound) while the menu closes or the 데이터 초기화 popup is up.
   */
  private act(run: () => void): boolean {
    if (this.modal.closing || this.reset !== null) return false;
    this.close();
    run();
    return true;
  }

  /**
   * 데이터 초기화: a popup over the menu with what a reset takes away and what it leaves, a Danger
   * button held to confirm (config dangerHoldMs) and 취소. False (nothing happens, no tap sound)
   * while it or the help is up (still closing, too) or the menu closes.
   */
  private openReset(): boolean {
    if (this.reset || this.help || this.modal.closing) return false;
    const t = this.theme, col = t.colors, sp = t.space, scene = this.scene, ctx = getCtx(scene);
    const modal = new Modal(scene, { ...RESET }, {
      title: RESET_TEXT.title, closeLabel: '취소', theme: t,
      onClose: () => { this.reset = null; this.resetFailed = false; this.opts.onChange?.(); },
    });
    const c = modal.contentRect();
    const body = addText(scene, t, 'body', RESET_TEXT.body, col.paper, { wrapWidth: c.w }).setPosition(c.x, c.y);
    const gone = addText(scene, t, 'caption', RESET_TEXT.gone, col.textDim, { wrapWidth: c.w }).setPosition(c.x, body.y + body.height + sp[5]);
    const kept = addText(scene, t, 'caption', RESET_TEXT.kept, col.textDim, { wrapWidth: c.w }).setPosition(c.x, gone.y + gone.height + sp[3]);
    const goY = c.y + c.h - RESET_GO.h;
    const go = new Button(scene, c.x, goY, {
      label: '초기화', variant: 'danger', width: RESET_GO.w, height: RESET_GO.h, theme: t, tuning: ctx.tuning, onTap: () => this.wipe(),
    }).setName('resetGo');
    const statusX = c.x + RESET_GO.w + sp[6];
    const status = addText(scene, t, 'caption', RESET_TEXT.hint, col.textDim, { wrapWidth: c.x + c.w - statusX }).setOrigin(0, 0.5).setPosition(statusX, goY + RESET_GO.h / 2);
    modal.panel.add([body, gone, kept, go, status]);
    this.reset = { modal, go, status, fits: kept.y + kept.height <= goY - sp[5] };
    modal.once(Modal.OPENED, () => this.opts.onChange?.());
    this.opts.onChange?.();
    return true;
  }

  /**
   * The completed hold: starts the wipe (runWipe). False (nothing happens, no tap sound) without the
   * popup, while a wipe is under way or while the popup closes (a hold that completes as 취소 closes it).
   */
  private wipe(): boolean {
    const r = this.reset;
    if (!r || this.resetting || r.modal.closing) return false;
    void this.runWipe(r);
    return true;
  }

  /** The wipe for popup `r`, then the page reloads (GameCtx.resetData); a failed one says so here. */
  private async runWipe(r: NonNullable<GameMenu['reset']>): Promise<void> {
    const col = this.theme.colors;
    this.resetting = true;
    this.resetFailed = false;
    r.go.setDisabled(true);
    r.modal.closeButton?.setDisabled(true);
    r.status.setText(RESET_TEXT.working).setColor(col.textDim);
    this.opts.onChange?.();
    const ok = await getCtx(this.scene).resetData();
    if (ok) return; // the page reloads
    this.resetting = false;
    this.resetFailed = true;
    if (this.reset === r && r.go.active) {
      r.go.setDisabled(false);
      r.modal.closeButton?.setDisabled(false);
      r.status.setText(RESET_TEXT.failed).setColor(col.danger);
    }
    this.opts.onChange?.();
  }

  /**
   * 도움말: the help popup over the menu. False (nothing happens, no tap sound) while it or the
   * 데이터 초기화 popup is up (still closing, too) or the menu closes.
   */
  private openHelp(): boolean {
    if (this.help || this.reset || this.modal.closing) return false;
    const t = this.theme, col = t.colors, sp = t.space, scene = this.scene;
    const m = this.help = new Modal(scene, { ...HELP }, { title: '도움말', theme: t, onClose: () => { this.help = null; this.opts.onChange?.(); } });
    const c = m.contentRect();
    let y = c.y;
    const tuning = getCtx(scene).tuning;
    for (const h of HELP_TEXT) {
      const head = addText(scene, t, 'label', h.head, col.gold).setPosition(c.x, y);
      const body = addText(scene, t, 'body', typeof h.body === 'string' ? h.body : h.body(tuning), col.text, { wrapWidth: c.w }).setPosition(c.x, head.y + head.height + sp[2]);
      m.panel.add([head, body]);
      this.helpFits = body.y + body.height <= c.y + c.h;
      y = body.y + body.height + sp[5];
    }
    this.opts.onChange?.();
    return true;
  }
}
