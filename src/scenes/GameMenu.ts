// The top band's 메뉴 plate (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §4): a
// popup with the player's settings (글자 속도, 자동 진행 — stored at once, commitSettings), 도움말
// (how 피로도, 과열, 케어 and 결속 장면 work), the build's versions, and one screen action the caller
// gives (the lobby's 타이틀로, the story's 이야기 나가기). Every screen with the plate opens the same
// popup; it swallows taps under it like any Modal.
import * as Phaser from 'phaser';
import { BLOCK_ASSISTS, SPEEDS, type Settings } from '../core/settings';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { commitSettings, getCtx } from './ctx';

/** The popup's rect (world px). */
const BOX = { x: 420, y: 90, w: 1080, h: 900 } as const;
/** A speed step button. */
const STEP = { w: 216, h: 88, gap: 14 } as const;
/** The help popup. */
const HELP = { x: 240, y: 24, w: 1440, h: 1032 } as const;

/** The help text: one heading and its lines per system. */
const HELP_TEXT: readonly { head: string; body: string }[] = [
  { head: '약점과 협공', body: '적 이름 옆의 표시가 약점입니다. 같은 표시의 스킬로 때리면 체력 아래의 자세가 깎이고, 모두 깎으면 무너져 전원 협공을 부를 수 있습니다.' },
  { head: '열기와 막기', body: '기본 공격은 열기를 모으고 강한 스킬은 열기를 씁니다. 적이 힘을 모으면 다음 공격이 큽니다. 그 전에 무너뜨리거나, 고리가 겹칠 때 화면을 눌러 막으세요.' },
  { head: '피로도', body: '출격한 동료는 전투마다 피로도가 쌓입니다. 필살기를 쓰거나 쓰러지면 더 쌓입니다. 케어의 식사·휴식으로 덜어 줄 수 있습니다.' },
  { head: '과열', body: '피로도가 가득 차면 과열됩니다. 과열된 동료는 출격할 수 없고, 케어의 「과열 진정」으로만 가라앉습니다. 새로 해금된 결속 장면이 있으면 그 장면이 이어지며, 끝까지 봐야 가라앉습니다. 없으면 호감도만 오릅니다.' },
  { head: '케어', body: '토벌을 마치고 돌아올 때마다 케어 기회가 다시 채워집니다. 상담·식사 챙기기·휴식 지시·함께 훈련 가운데 골라 호감도를 올리고 피로도를 관리하세요.' },
  { head: '결속 장면', body: '조건을 채우면 해금되고, 처음 볼 때 그 동료의 능력치가 영구히 오릅니다. 본 장면은 회상에서 다시 볼 수 있습니다.' },
];

/** The settings' rows: the setting, its label and its three steps. */
const ROWS: readonly { key: keyof Settings; label: string; steps: readonly { id: string; label: string }[] }[] = [
  { key: 'textSpeed', label: '글자 속도', steps: SPEEDS },
  { key: 'autoSpeed', label: '자동 진행', steps: SPEEDS },
  { key: 'block', label: '막기 판정', steps: BLOCK_ASSISTS },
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
  /** The speed buttons by setting and step, and the action and help buttons (published for the checks). */
  readonly buttons = new Map<string, Button>();
  private help: Modal | null = null;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, private readonly opts: MenuOptions) {
    const t = theme, col = t.colors, sp = t.space, ctx = getCtx(scene);
    this.modal = new Modal(scene, { ...BOX }, { title: '메뉴', eyebrow: '읽기와 전투 설정', theme: t, onClose: () => opts.onClose?.() });
    const c = this.modal.contentRect(), panel = this.modal.panel;
    if (this.modal.closeButton) this.buttons.set('close', this.modal.closeButton);

    // 설정: a row of three steps each.
    let y = c.y;
    const row = ({ key, label, steps }: (typeof ROWS)[number]): void => {
      const name = addText(scene, t, 'cue', label, col.paper).setOrigin(0, 0.5).setPosition(c.x, y + STEP.h / 2);
      panel.add(name);
      steps.forEach((s, i) => {
        const b = new Button(scene, c.x + 260 + i * (STEP.w + STEP.gap), y, {
          label: s.label, variant: 'secondary', width: STEP.w, height: STEP.h, theme: t, onTap: () => this.set(key, s.id),
        }).setName(`${key}-${s.id}`);
        panel.add(b);
        this.buttons.set(`${key}-${s.id}`, b);
      });
      y += STEP.h + sp[5];
    };
    const head = addText(scene, t, 'caption', '설정', col.gold).setPosition(c.x, y);
    panel.add(head);
    y += head.height + sp[3];
    ROWS.forEach(row);
    this.paintSteps(ctx.settings);

    // A rule, then 도움말 and the screen's action side by side.
    const rule = scene.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(c.x, y + sp[2], c.w, t.shape.edge);
    panel.add(rule);
    y += sp[6];
    const help = new Button(scene, c.x, y, { label: '도움말', variant: 'secondary', width: 320, height: 96, caption: '전투 · 피로도 · 케어', theme: t, onTap: () => this.openHelp() }).setName('help');
    panel.add(help);
    this.buttons.set('help', help);
    if (opts.action) {
      const a = opts.action;
      const act = new Button(scene, c.x + 320 + sp[5], y, { label: a.label, variant: 'secondary', width: 320, height: 96, caption: ' ', theme: t, onTap: () => this.act(a.run) }).setName('action');
      panel.add(act);
      this.buttons.set('action', act);
    }

    // Versions, bottom left.
    const ver = addText(scene, t, 'numberSmall', `VER ${ctx.appVersion} · CONTENT ${ctx.pack.version}`, col.textDim)
      .setOrigin(0, 1).setPosition(c.x, c.y + c.h);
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
  view(): Record<string, { rect: Rect; enabled: boolean; selected: boolean }> & { helpOpen: boolean } {
    const shown = [...this.buttons, ...(this.help?.closeButton ? [['helpClose', this.help.closeButton] as const] : [])];
    const out = Object.fromEntries(shown.map(([k, b]) => [k, { rect: b.bounds(), enabled: !b.disabled, selected: b.selected }]));
    return Object.assign(out, { helpOpen: this.help !== null });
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

  private act(run: () => void): void {
    if (this.modal.closing) return;
    this.close();
    run();
  }

  private openHelp(): void {
    if (this.help || this.modal.closing) return;
    const t = this.theme, col = t.colors, sp = t.space, scene = this.scene;
    const m = this.help = new Modal(scene, { ...HELP }, { title: '도움말', eyebrow: 'HELP', theme: t, onClose: () => { this.help = null; this.opts.onChange?.(); } });
    const c = m.contentRect();
    let y = c.y;
    for (const h of HELP_TEXT) {
      const head = addText(scene, t, 'label', h.head, col.gold).setPosition(c.x, y);
      const body = addText(scene, t, 'body', h.body, col.text, { wrapWidth: c.w }).setPosition(c.x, head.y + head.height + sp[2]);
      m.panel.add([head, body]);
      y = body.y + body.height + sp[5];
    }
    this.opts.onChange?.();
  }
}
