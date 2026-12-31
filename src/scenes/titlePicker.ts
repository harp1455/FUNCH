// The title picker (spec 2026-12-23 D7): a tap on the lobby's name plate opens it. At the top the
// name plate as a choice would show it (namePlate.ts); under it one row per choice — 칭호 없음, then
// every title the player has earned (core/titles.ts titleChoices) with the event that gave it, the
// one shown now tagged 사용 중 — paged when they do not fit (ui/RowPager.ts, the rows narrowed by
// its scroll bar's gutter), opened where the one shown now is in view. A tap picks a row; 적용
// saves the pick (Progress.title, core/titles.ts withTitle) and closes, 닫기 closes without it.
// Before any title is earned the note by 적용 says where titles come from.
// The honorific the scripts use ({{title}}, ctx.playerTitle) never changes here.
import type * as Phaser from 'phaser';
import { titleChoices, withTitle, type TitleChoice } from '../core/titles';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { SAFE, type Rect } from '../ui/layout';
import { drawCheck, drawMedal } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { RowPager } from '../ui/RowPager';
import { soundCue } from '../ui/soundCue';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { commitProgress, getCtx } from './ctx';
import { addPill, pillWidth } from './eventLook';
import { NAME_PLATE, addNamePlate, type NamePlate } from './namePlate';

/** The popup's left edge and width. */
const BOX = { x: 500, w: 920 } as const;
/** The preview well's height. */
const PREVIEW_H = 96;
/** A row: its pitch, the face's height in it, the medal's ring radius and the room before the text, and the pick mark's size. */
const ROW = { pitch: 100, h: 88, medal: 12, textX: 76, mark: 40 } as const;
/** The most rows shown at once (more page). */
const ROWS_MAX = 4;
/** 적용's width. */
const APPLY_W = 320;
/** What a row says under the title. */
const FROM_TEXT = (event: string): string => `${event} 보상`;
const NONE_LINE = '이름판에 칭호를 달지 않아요';
const OLD_LINE = '지난 시즌 보상';
/** The note left of 적용: where the title shows, or, before any is earned, where titles come from. */
const NOTE_TEXT = '고른 칭호는 로비의 이름판에 보여요';
const HINT_TEXT = '이벤트 보상으로 칭호를 얻을 수 있어요';
const IN_USE = '사용 중';

/** What the lobby publishes about the picker (window.game.state.lobby.titlePicker). */
export type TitlePickerView = {
  /** The rows in view, top to bottom. */
  rows: { title: string | null; text: string; from: string | null; current: boolean; picked: boolean; rect: Rect }[];
  /** How many rows there are in all, and the first one in view. */
  total: number;
  first: number;
  /** The scroll bar at the list's right edge while the rows overflow (world px), else null. */
  bar: Rect | null;
  /** The title the preview's chip shows (null: none). */
  preview: string | null;
  apply: { rect: Rect; enabled: boolean };
  close: { rect: Rect; enabled: boolean } | null;
};

/** The picker over the lobby. */
export class TitlePicker {
  readonly modal: Modal;
  private readonly scene: Phaser.Scene;
  private readonly theme: Theme;
  private readonly choices: TitleChoice[];
  private picked: string | null;
  private readonly pager: RowPager;
  private readonly apply: Button;
  private readonly previewAt: { x: number; y: number };
  private preview: NamePlate | null = null;
  /** Each row's world top-left, by its index, for the view. */
  private readonly listAt: { x: number; y: number; w: number };

  /**
   * Opens the picker over `scene` for the progress in the game context.
   * @param onApplied called after 적용 saved a different title (the lobby draws its plate again)
   * @param onChange called when the pick changes (the lobby publishes)
   * @param onClose called once the popup has closed
   * @example this.picker = new TitlePicker(this, theme, () => this.paintPlate(), () => this.publish(), () => { this.picker = null; });
   */
  constructor(scene: Phaser.Scene, theme: Theme, onApplied: () => void, private readonly onChange: () => void, onClose: () => void) {
    const t = this.theme = theme, col = t.colors, sp = t.space, ctx = getCtx(scene);
    this.scene = scene;
    this.choices = titleChoices(ctx.progress, ctx.pack);
    this.picked = this.choices.find((c) => c.current)?.title ?? null;
    const line = (k: keyof Theme['text']): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    const earned = this.choices.length > 1;
    const shown = Math.min(ROWS_MAX, this.choices.length);
    // The modal's head (Modal: padding, eyebrow, title), then the preview, the rows and 적용.
    const top = sp[6] + line('caption') + sp[2] + line('subheading') + sp[5];
    const body = line('caption') + sp[3] + PREVIEW_H + sp[6] + shown * ROW.pitch + sp[5] + t.sizes.buttonH;
    const h = top + body + sp[6];
    const rect = { x: BOX.x, y: Math.round((SAFE.h - h) / 2), w: BOX.w, h };
    this.modal = new Modal(scene, rect, { title: '칭호', eyebrow: '이름판', theme: t, onClose });
    this.modal.closeButton?.setName('title-close');
    const c = this.modal.contentRect(), panel = this.modal.panel;

    // The preview: the plate as the pick shows it, in a dark well.
    const label = addText(scene, t, 'caption', '미리 보기', col.textDim).setPosition(c.x, c.y);
    const wellY = c.y + line('caption') + sp[3];
    const well = scene.add.graphics()
      .fillStyle(hexToInt(col.ink), 0.9).fillRoundedRect(c.x, wellY, c.w, PREVIEW_H, t.radius)
      .lineStyle(t.shape.edge, hexToInt(col.paper), t.shape.frameLineAlpha).strokeRoundedRect(c.x, wellY, c.w, PREVIEW_H, t.radius);
    panel.add([label, well]);
    this.previewAt = { x: c.x + sp[5], y: wellY + (PREVIEW_H - NAME_PLATE.h) / 2 };

    // The rows.
    const listY = wellY + PREVIEW_H + sp[6];
    const area = { x: c.x, y: listY, w: c.w, h: shown * ROW.pitch };
    this.listAt = { x: rect.x + area.x, y: rect.y + area.y, w: area.w };
    this.pager = new RowPager(scene, panel, area, ROW.pitch, {
      theme: t, count: () => this.choices.length, render: (i, y, w) => this.row(i, y, w), onScroll: () => this.onChange(),
    }, { x: this.listAt.x, y: this.listAt.y });
    const y = listY + area.h + sp[5];

    // 적용 at the bottom right, and a note left of it.
    panel.add(addText(scene, t, 'caption', earned ? NOTE_TEXT : HINT_TEXT, col.textDim, { wrapWidth: c.w - APPLY_W - sp[6] })
      .setOrigin(0, 0.5).setPosition(c.x, y + t.sizes.buttonH / 2));
    // 적용 saves the pick and closes; false (nothing happens, no tap sound) while the popup closes or
    // with the title shown now picked.
    this.apply = new Button(scene, c.x + c.w - APPLY_W, y, {
      label: '적용', variant: 'primary', width: APPLY_W, theme: t,
      onTap: () => {
        if (this.modal.closing || !this.changed()) return false;
        void commitProgress(scene, withTitle(getCtx(scene).progress, this.picked));
        onApplied();
        this.modal.close();
        return true;
      },
    }).setName('title-apply');
    panel.add(this.apply);
    this.paint();
    // The title shown now is in view from the start, however far down the list it is.
    this.pager.reveal(this.choices.findIndex((c) => c.current));
  }

  /**
   * Picks a row: the preview and the marks follow; nothing is saved until 적용. False (nothing
   * happens) for the row picked already or while the popup closes.
   */
  private pick(title: string | null): boolean {
    if (this.modal.closing || title === this.picked) return false;
    this.picked = title;
    this.paint();
    this.onChange();
    return true;
  }

  /** True when the pick differs from the title shown now. */
  private changed(): boolean {
    return this.picked !== (this.choices.find((c) => c.current)?.title ?? null);
  }

  /** The preview, the rows' marks and 적용 drawn again for the pick. */
  private paint(): void {
    const ctx = getCtx(this.scene);
    this.preview?.box.destroy();
    this.preview = addNamePlate(this.scene, this.theme, this.previewAt.x, this.previewAt.y, {
      name: ctx.progress.playerName, honor: ctx.playerTitle, title: this.picked,
    });
    this.modal.panel.add(this.preview.box);
    this.pager.refresh();
    this.apply.setDisabled(!this.changed());
  }

  /** Row `i`: its face (lit when picked), the medal, the title and where it came from, 사용 중, and the pick mark. */
  private row(i: number, y: number, w: number): Phaser.GameObjects.GameObject[] {
    const scene = this.scene, t = this.theme, col = t.colors, sp = t.space, ch = this.choices[i];
    const on = ch.title === this.picked;
    const g = scene.add.graphics();
    g.fillStyle(hexToInt(on ? col.blue : col.panel), on ? 1 : 0.9).fillRoundedRect(0, y, w, ROW.h, t.radius);
    g.lineStyle(on ? 3 : t.shape.edge, hexToInt(on ? col.surge : col.paper), on ? 1 : 0.24).strokeRoundedRect(0, y, w, ROW.h, t.radius);
    const cy = y + ROW.h / 2;
    if (ch.title !== null) drawMedal(g, t, ROW.textX / 2, cy, ROW.medal, on ? col.gold : col.textDim);
    else g.lineStyle(t.shape.chevronStroke, hexToInt(col.textDim), 0.7).strokeCircle(ROW.textX / 2, cy, ROW.medal).lineBetween(ROW.textX / 2 - ROW.medal * 0.7, cy + ROW.medal * 0.7, ROW.textX / 2 + ROW.medal * 0.7, cy - ROW.medal * 0.7);
    // The pick mark at the right: a ring, filled with a check when picked.
    const mx = w - sp[5] - ROW.mark / 2;
    if (on) {
      g.fillStyle(hexToInt(col.surge)).fillCircle(mx, cy, ROW.mark / 2);
      drawCheck(g, t, mx - ROW.mark * 0.28, cy - ROW.mark * 0.16, ROW.mark * 0.56, col.bg);
    } else g.lineStyle(t.shape.edge, hexToInt(col.paper), 0.4).strokeCircle(mx, cy, ROW.mark / 2 - 1);
    const items: Phaser.GameObjects.GameObject[] = [g];
    const used = ch.current ? addPill(scene, t, 0, 0, IN_USE, col.accent2, 'solid') : null;
    const right = mx - ROW.mark / 2 - sp[4] - (used ? pillWidth(used) + sp[4] : 0);
    const name = addText(scene, t, 'labelSmall', '', ch.title === null ? col.textDim : on ? col.flare : col.text).setOrigin(0, 0.5).setPosition(ROW.textX, y + ROW.h * 0.36);
    fitText(name, ch.text, { w: right - ROW.textX, h: name.height }, 1);
    const sub = addText(scene, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(ROW.textX, y + ROW.h * 0.72);
    fitText(sub, ch.title === null ? NONE_LINE : ch.from ? FROM_TEXT(ch.from) : OLD_LINE, { w: right - ROW.textX, h: sub.height }, 1);
    items.push(name, sub);
    if (used) {
      const ph = used.getData('pillH') as number;
      items.push(used.setPosition(mx - ROW.mark / 2 - sp[4] - pillWidth(used), cy - ph / 2));
    }
    // A tap (not a drag of the rows) that picks another row sounds the button tap.
    const hit = scene.add.zone(0, y, w, ROW.h).setOrigin(0).setInteractive({ useHandCursor: true });
    hit.on('pointerup', (p: Phaser.Input.Pointer) => { if (p.getDistance() <= t.space[4] && this.pick(ch.title)) soundCue(scene, 'ui.tap'); });
    items.push(hit);
    return items;
  }

  /** What the lobby publishes. */
  view(): TitlePickerView {
    const rows = this.choices.slice(this.pager.first, this.pager.first + this.pager.fit).map((ch, k) => ({
      title: ch.title, text: ch.text, from: ch.from, current: ch.current, picked: ch.title === this.picked,
      rect: { x: this.listAt.x, y: this.listAt.y + k * ROW.pitch, w: this.pager.rowW, h: ROW.h },
    }));
    const close = this.modal.closeButton, bar = this.pager.barRect();
    return {
      rows, total: this.choices.length, first: this.pager.first, preview: this.preview?.chipText ?? null,
      bar: bar ? { ...bar, x: this.listAt.x + bar.x, y: this.listAt.y + bar.y } : null,
      apply: { rect: this.apply.bounds(), enabled: !this.apply.disabled && !this.modal.closing },
      close: close ? { rect: close.bounds(), enabled: !close.disabled && !this.modal.closing } : null,
    };
  }
}
