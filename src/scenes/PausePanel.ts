// The pause panel (spec docs/superpowers/specs/2026-12-26-battle-teaching-design.md §4): over the
// pause veil, under the top-band controls (the pause plate still resumes). 계속; the setting 막기
// 판정 (직접 / 넉넉하게 / 자동, the menu's own value: a change counts from the next ring); 전투
// 도움말 (every guide's rule, openGuideHelp); this run's augments (their names; a tap opens the
// augment descriptions); 토벌 포기, held like the run hub's. Built once with the battle, hidden.
import type * as Phaser from 'phaser';
import { GUIDES } from '../core/battleGuide';
import { BLOCK_ASSISTS, type BlockAssist } from '../core/settings';
import type { Tuning } from '../core/tuning';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The panel's place (world px): centred, clear of the enemies' middle and the skill cells' row; its height follows its rows. */
const PANEL = { x: 580, y: 132, w: 760 } as const;

/**
 * What the panel's buttons do. Each returns whether the battle took the tap: false (nothing
 * happened: a popup still closing, the 막기 판정 in use already, the battle over) and the button
 * sounds no tap.
 */
export type PauseActions = {
  resume: () => boolean;
  block: (assist: BlockAssist) => boolean;
  help: () => boolean;
  augments: () => boolean;
  forfeit: () => boolean;
};

/** The pause panel's objects, for the veil to hold, and the readouts it updates. */
export class PausePanel {
  /** Everything it draws, in draw order (the veil container takes them). */
  readonly parts: Phaser.GameObjects.GameObject[];
  private readonly assists: { id: BlockAssist; button: Button }[];
  private readonly owned: Button;
  private readonly forfeitButton: Button;
  private readonly resumeButton: Button;
  private readonly helpButton: Button;
  /** The panel's height (world px), from its rows. */
  private readonly h: number;

  constructor(scene: Phaser.Scene, theme: Theme, tuning: Tuning, act: PauseActions) {
    const t = theme, col = t.colors, sp = t.space, pad = sp[6], inner = PANEL.w - 2 * pad, x0 = PANEL.x + pad;
    const frame = scene.add.graphics();
    // A tap on the panel between its buttons lands nowhere (not on the field under it).
    const blocker = scene.add.zone(PANEL.x, PANEL.y, PANEL.w, 1).setOrigin(0).setInteractive();
    const title = addText(scene, t, 'heading', '일시정지', col.text).setOrigin(0.5, 0).setPosition(PANEL.x + PANEL.w / 2, PANEL.y + pad);
    let y = title.y + title.height + sp[5];
    this.resumeButton = new Button(scene, 0, y, { label: '계속', variant: 'primary', theme: t, onTap: act.resume }).setName('pause-resume');
    this.resumeButton.setX(PANEL.x + (PANEL.w - this.resumeButton.faceW) / 2);
    y += this.resumeButton.faceH + sp[6];
    const blockLabel = addText(scene, t, 'labelSmall', '막기 판정', col.textDim).setPosition(x0, y);
    y += blockLabel.height + sp[3];
    const third = (inner - 2 * sp[3]) / 3;
    this.assists = BLOCK_ASSISTS.map((a, i) => ({
      id: a.id,
      button: new Button(scene, x0 + i * (third + sp[3]), y, { label: a.label, variant: 'secondary', width: third, theme: t, onTap: () => act.block(a.id) }).setName(`pause-block-${a.id}`),
    }));
    y += this.assists[0].button.faceH + sp[6];
    const half = (inner - sp[3]) / 2;
    this.helpButton = new Button(scene, x0, y, { label: '전투 도움말', caption: GUIDES.filter(g => g.id !== 'auto').map(g => g.title.split(' ')[0]).join(' · '), variant: 'secondary', width: half, theme: t, onTap: act.help }).setName('pause-help');
    this.owned = new Button(scene, x0 + half + sp[3], y, { label: '이번 토벌 증강', caption: ' ', variant: 'secondary', width: half, theme: t, onTap: act.augments }).setName('pause-augments');
    y = Math.max(y + this.helpButton.faceH, y + this.owned.faceH) + sp[6];
    this.forfeitButton = new Button(scene, 0, y, { label: '토벌 포기', variant: 'danger', theme: t, tuning, onTap: act.forfeit }).setName('pause-forfeit');
    this.forfeitButton.setX(PANEL.x + (PANEL.w - this.forfeitButton.faceW) / 2);
    this.h = y + this.forfeitButton.faceH + pad - PANEL.y;
    frame.fillStyle(hexToInt(col.panel), 0.97).fillRoundedRect(PANEL.x, PANEL.y, PANEL.w, this.h, t.radius)
      .lineStyle(t.shape.edge, hexToInt(col.panelEdge), 1).strokeRoundedRect(PANEL.x, PANEL.y, PANEL.w, this.h, t.radius);
    blocker.setSize(PANEL.w, this.h);
    this.parts = [frame, blocker, title, this.resumeButton, blockLabel, ...this.assists.map(a => a.button), this.helpButton, this.owned, this.forfeitButton];
  }

  /** The panel's rect (world px). */
  get rect(): Rect { return { ...PANEL, h: this.h }; }

  /** Shows the setting 막기 판정 as `block` is, and the run's augments by name (none: '아직 없음'; past two, how many more). */
  show(block: BlockAssist, augments: readonly string[]): void {
    for (const a of this.assists) a.button.setSelected(a.id === block);
    const named = augments.slice(0, 2).join(' · '), more = augments.length - 2;
    this.owned.setCaption(augments.length === 0 ? '아직 없음' : more > 0 ? `${named} 외 ${more}` : named);
  }

  /** Ends any press on its buttons without firing (the panel goes away under a held finger). */
  cancelPresses(): void {
    for (const b of [this.resumeButton, ...this.assists.map(a => a.button), this.helpButton, this.owned, this.forfeitButton]) b.cancel();
  }

  /** Its buttons' rects and states, for the checks. */
  targets(): Record<string, { rect: Rect; enabled: boolean; selected?: boolean }> {
    const of = (b: Button) => ({ rect: b.bounds(), enabled: !b.disabled });
    return {
      resume: of(this.resumeButton),
      ...Object.fromEntries(this.assists.map(a => [`block-${a.id}`, { ...of(a.button), selected: a.button.selected }])),
      help: of(this.helpButton), augments: of(this.owned), forfeit: of(this.forfeitButton),
    };
  }
}

/**
 * The battle help (전투 도움말): every guide's name and rule (core battleGuide GUIDES), the AUTO one
 * last, in a popup over the pause panel. `onClose` runs once it has closed.
 * @example this.modal = openGuideHelp(this, theme, () => { this.modal = null; });
 */
export function openGuideHelp(scene: Phaser.Scene, theme: Theme, onClose: () => void): Modal {
  const t = theme, col = t.colors, sp = t.space, w = 1180, textW = w - 2 * sp[6];
  const rows = GUIDES.map(g => ({
    name: addText(scene, t, 'labelSmall', g.title, col.gold),
    rule: addText(scene, t, 'body', g.rule, col.text).setWordWrapWidth(textW, true),
  }));
  const head = 2 * sp[6] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5];
  const body = rows.reduce((sum, r) => sum + r.name.height + sp[2] + r.rule.height + sp[4], 0);
  const h = Math.min(SAFE.h - 2 * sp[5], head + body);
  const modal = new Modal(scene, { x: Math.round((SAFE.w - w) / 2), y: Math.round((SAFE.h - h) / 2), w, h }, { title: '전투 도움말', theme: t, onClose });
  modal.closeButton?.setName('help-close');
  const b = modal.contentRect();
  let y = b.y;
  for (const r of rows) {
    modal.panel.add(r.name.setPosition(b.x, y));
    y += r.name.height + sp[2];
    modal.panel.add(r.rule.setPosition(b.x, y));
    y += r.rule.height + sp[4];
  }
  return modal;
}
