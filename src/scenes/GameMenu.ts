// The top band's 메뉴 plate (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §4): a
// popup with the player's settings (글자 속도, 자동 진행, 막기 판정, 잠긴 장면 예고 — stored at once,
// commitSettings), 도움말 (how 열기, 히트, 과열, 케어 and 결속 장면 work), the build's versions, and one
// screen action the caller gives (the lobby's 타이틀로, the story's 이야기 나가기). Every screen with
// the plate opens the same popup; it swallows taps under it like any Modal.
// Layout (통합 할 일 5): the popup fills the help's rect. The settings rows (ROWS, a plain list that
// later rows are appended to) run down the left column in a RowPager, which pages them a row at a
// time once they outgrow it; the 도움말 and action tiles stand at the top of the right column and
// the versions at its foot.
import * as Phaser from 'phaser';
import { CARE_ACTIONS } from '../core/care';
import { careHelpText } from '../core/careLead';
import { BLOCK_ASSISTS, LOCKED_PREVIEWS, SPEEDS, type Settings } from '../core/settings';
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
/** The right column: its tiles' size (도움말, the screen's action). */
const TILE = { w: 320, h: 96 } as const;

/** The help text: one heading and its lines per system. */
const HELP_TEXT: readonly { head: string; body: string }[] = [
  { head: '약점과 협공', body: '적 이름 옆의 표시가 약점입니다. 같은 표시의 스킬로 때리면 체력 아래의 자세가 깎이고, 모두 깎으면 무너져 전원 협공을 부를 수 있습니다.' },
  { head: '열기와 막기', body: '열기는 전투 안에서 팀이 함께 모으고 쓰는 힘입니다. 기본 공격은 열기를 모으고 강한 스킬은 열기를 씁니다. 적이 힘을 모으면 다음 공격이 크니, 그 전에 무너뜨리거나 고리가 겹칠 때 화면을 눌러 막기 신호를 주세요.' },
  { head: '히트', body: '동료는 힘을 쓰거나 다치면 히트가 쌓입니다. 출격하면 전투마다 쌓이고, 필살기를 쓰거나 쓰러지면 더 쌓이며, 함께 훈련해도 오릅니다. 식히거나 쉬게 해서는 빠지지 않고, 풀어 줘야만 빠집니다.' },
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
      blocked: () => this.help !== null || this.modal.closing, onScroll: () => this.opts.onChange?.(),
    }, { x: BOX.x + area.x, y: BOX.y + area.y });

    // A rule between the columns; 도움말 and the screen's action at the top of the right one.
    const ruleX = side - sp[7] / 2;
    panel.add(scene.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(ruleX, top, t.shape.edge, area.h));
    const help = new Button(scene, side, top, { label: '도움말', variant: 'secondary', width: TILE.w, height: TILE.h, caption: '전투 · 히트 · 케어', theme: t, onTap: () => this.openHelp() }).setName('help');
    panel.add(help);
    this.buttons.set('help', help);
    if (opts.action) {
      const a = opts.action;
      const act = new Button(scene, side, top + TILE.h + sp[5], { label: a.label, variant: 'secondary', width: TILE.w, height: TILE.h, caption: ' ', theme: t, onTap: () => this.act(a.run) }).setName('action');
      panel.add(act);
      this.buttons.set('action', act);
    }

    // Versions, at the foot of the right column.
    const ver = addText(scene, t, 'numberSmall', '', col.textDim).setOrigin(0, 1).setPosition(side, c.y + c.h);
    fitText(ver, `VER ${ctx.appVersion} · CONTENT ${ctx.pack.version}`, { w: TILE.w, h: ver.height }, 0.75);
    panel.add(ver);
  }

  /** True while the help popup is up over the menu. */
  get helpOpen(): boolean { return this.help !== null; }

  /** The menu's world rect. */
  bounds(): Rect { return this.modal.bounds(); }

  /** Closes the help popup (if up) and the menu. */
  close(): void {
    this.help?.close();
    this.modal.close();
  }

  /** A button's world rect and whether it takes taps (for the checks). */
  view(): Record<string, { rect: Rect; enabled: boolean; selected: boolean }> & { helpOpen: boolean; helpFits: boolean } {
    const shown = [...this.buttons, ...(this.help?.closeButton ? [['helpClose', this.help.closeButton] as const] : [])];
    const out = Object.fromEntries(shown.map(([k, b]) => [k, { rect: b.bounds(), enabled: !b.disabled, selected: b.selected }]));
    return Object.assign(out, { helpOpen: this.help !== null, helpFits: this.help !== null && this.helpFits });
  }

  private set(key: keyof Settings, v: string): void {
    if (this.modal.closing) return;
    const ctx = getCtx(this.scene);
    const next = { ...ctx.settings, [key]: v } as Settings;
    commitSettings(this.scene, next);
    this.paintSteps(next);
    this.opts.onSettings?.();
    this.opts.onChange?.();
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

  private act(run: () => void): void {
    if (this.modal.closing) return;
    this.close();
    run();
  }

  private openHelp(): void {
    if (this.help || this.modal.closing) return;
    const t = this.theme, col = t.colors, sp = t.space, scene = this.scene;
    const m = this.help = new Modal(scene, { ...HELP }, { title: '도움말', theme: t, onClose: () => { this.help = null; this.opts.onChange?.(); } });
    const c = m.contentRect();
    let y = c.y;
    for (const h of HELP_TEXT) {
      const head = addText(scene, t, 'label', h.head, col.gold).setPosition(c.x, y);
      const body = addText(scene, t, 'body', h.body, col.text, { wrapWidth: c.w }).setPosition(c.x, head.y + head.height + sp[2]);
      m.panel.add([head, body]);
      this.helpFits = body.y + body.height <= c.y + c.h;
      y = body.y + body.height + sp[5];
    }
    this.opts.onChange?.();
  }
}
