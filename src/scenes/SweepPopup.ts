// The party screen's 소탕 popups (통합 할 일 15의 2; spec 2026-12-30-sweep-design, 화면):
//   confirm   a hunt whose record holds every medal: 「소탕할까요?」, that it ends the hunt without its
//             battles and keeps the best and the medals, what it pays (경험치 +n EXP and 히트 +n for
//             each member, 재화 +n), in blood who it would leave overheated, that affection and 케어
//             기회 do not rise, then 취소 (the modal's ghost) and 소탕.
//   locked    one cleared but not yet: 「아직 소탕할 수 없어요」, that every medal opens it, and the run's
//             medals each with its star (ui/marks.ts drawStar, filled gold when the record holds it)
//             and name; 닫기 alone.
// The screen owns the modal; the popup only draws it and calls back.
import type * as Phaser from 'phaser';
import { josa } from '../core/format';
import type { SweepPay } from '../core/sweep';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { SAFE } from '../ui/layout';
import { drawCoin, drawStar } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { addText, fitText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The popups' width and their primary's (§3.2: a popup's primary is 360, as the 강화 popup's). */
const POPUP = { w: 800, primaryW: 360 } as const;
/** A pay row's height and a medal row's (popup px). */
const ROW_H = { pay: 56, medal: 64 } as const;
/** A medal row's star: its radius. */
const STAR_R = 20;
/** The lines the confirm popup says (spec 2026-12-30-sweep-design, 화면). */
export const SWEEP_LINES = {
  title: '소탕할까요?',
  what: '전투 없이 이 토벌을 끝내요. 최고 기록과 메달은 그대로예요.',
  without: '호감도와 케어 기회는 오르지 않아요.',
  lockedTitle: '아직 소탕할 수 없어요',
  locked: '이 토벌의 메달을 모두 따면 전투 없이 끝낼 수 있어요.',
} as const;

/** What the confirm popup shows: the hunt's title, what one sweep pays, and who it would leave overheated (names). */
export type SweepOffer = { title: string; pay: SweepPay; overheat: string[] };

/** "강태호가", "강태호와 백이준이", "A, B와 C가": who the warning names. */
export function overheatLine(names: readonly string[]): string {
  if (names.length === 0) return '';
  const who = names.length === 1 ? names[0]
    : `${names.slice(0, -2).map(n => `${n}, `).join('')}${josa(names[names.length - 2], '과와')} ${names[names.length - 1]}`;
  return `${josa(who, '이가')} 과열돼요`;
}

/**
 * Opens the confirm popup for `offer`: `onSweep` runs on 소탕 (false: the screen did not take the tap,
 * e.g. the popup closing, and 소탕 sounds no tap); 취소 (or the caller) closes it, then `onClose` runs.
 * @example const { modal, confirm } = openSweep(this, theme, offer, () => this.sweep(), () => this.publish());
 */
export function openSweep(scene: Phaser.Scene, theme: Theme, offer: SweepOffer, onSweep: () => void | boolean, onClose: () => void): { modal: Modal; confirm: Button; warn: string } {
  const t = theme, col = t.colors, sp = t.space, inner = POPUP.w - 2 * sp[6];
  const what = addText(scene, t, 'body', SWEEP_LINES.what, col.textDim, { wrapWidth: inner });
  const warn = overheatLine(offer.overheat);
  const warnText = warn ? addText(scene, t, 'body', warn, col.danger) : null;
  const without = addText(scene, t, 'caption', SWEEP_LINES.without, col.textDim);
  const head = 2 * sp[6] + Math.round(t.text.caption.size * t.text.caption.lineHeight) + sp[2] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5];
  const body = what.height + sp[4] + 3 * ROW_H.pay + (warnText ? sp[3] + warnText.height : 0) + sp[4] + without.height;
  const h = head + body + sp[6] + t.sizes.buttonH;
  const modal = new Modal(scene, { x: (SAFE.w - POPUP.w) / 2, y: Math.round((SAFE.h - h) / 2), w: POPUP.w, h }, {
    title: SWEEP_LINES.title, eyebrow: offer.title, closeLabel: '취소', theme: t, onClose,
  });
  const b = modal.contentRect(), g = scene.add.graphics();
  const add = (o: Phaser.GameObjects.GameObject): void => { modal.panel.add(o); };
  add(g);
  what.setPosition(b.x, b.y);
  add(what);

  // What one sweep pays: a label on the left, the amount on the right, a hairline under each row.
  let y = b.y + what.height + sp[4];
  const row = (label: string, value: string, color: string, coin = false): void => {
    const cy = y + ROW_H.pay / 2;
    add(addText(scene, t, 'caption', label, col.textDim).setOrigin(0, 0.5).setPosition(b.x, cy));
    const num = addText(scene, t, 'numberStat', value, color).setOrigin(1, 0.5).setPosition(b.x + b.w, cy);
    add(num);
    if (coin) drawCoin(g, t, num.x - num.width - sp[3] - 13, cy, 13, col.gold);
    g.fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha * 2).fillRect(b.x, y + ROW_H.pay - 1, b.w, 1);
    y += ROW_H.pay;
  };
  row('경험치 · 모두', `+${formatNumber(offer.pay.exp)} EXP`, col.accent2);
  row('재화', `+${formatNumber(offer.pay.currency)}`, col.gold, true);
  row('히트 · 모두', `+${formatNumber(offer.pay.heat)}`, col.text);
  if (warnText) {
    y += sp[3];
    add(warnText.setPosition(b.x, y));
    y += warnText.height;
  }
  add(without.setPosition(b.x, y + sp[4]));

  const confirm = new Button(scene, b.x + b.w - POPUP.primaryW, b.y + b.h - t.sizes.buttonH, {
    label: '소탕', variant: 'primary', width: POPUP.primaryW, theme: t, onTap: onSweep,
  }).setName('sweep-confirm');
  add(confirm);
  return { modal, confirm, warn };
}

/**
 * Opens the locked popup for hunt `title`: its medals, each `{ name, has }` (has: the record holds
 * it). 닫기 closes it, then `onClose` runs.
 * @example openSweepLocked(this, theme, '[머슬팩토리] 토벌', medals, () => this.publish());
 */
export function openSweepLocked(scene: Phaser.Scene, theme: Theme, title: string, medals: readonly { name: string; has: boolean }[], onClose: () => void, hint?: string): Modal {
  const t = theme, col = t.colors, sp = t.space, inner = POPUP.w - 2 * sp[6];
  const what = addText(scene, t, 'body', SWEEP_LINES.locked, col.textDim, { wrapWidth: inner });
  const tip = hint ? addText(scene, t, 'body', hint, col.text, { wrapWidth: inner }) : null;
  const intro = what.height + (tip ? sp[3] + tip.height : 0);
  const head = 2 * sp[6] + Math.round(t.text.caption.size * t.text.caption.lineHeight) + sp[2] + Math.round(t.text.subheading.size * t.text.subheading.lineHeight) + sp[5];
  const h = head + intro + sp[4] + medals.length * ROW_H.medal + sp[6];
  const modal = new Modal(scene, { x: (SAFE.w - POPUP.w) / 2, y: Math.round((SAFE.h - h) / 2), w: POPUP.w, h }, {
    title: SWEEP_LINES.lockedTitle, eyebrow: title, theme: t, onClose,
  });
  const b = modal.contentRect(), g = scene.add.graphics();
  modal.panel.add([g, what.setPosition(b.x, b.y)]);
  if (tip) modal.panel.add(tip.setPosition(b.x, b.y + what.height + sp[3]));
  medals.forEach((m, i) => {
    const cy = b.y + intro + sp[4] + i * ROW_H.medal + ROW_H.medal / 2;
    drawStar(g, t, b.x + STAR_R, cy, STAR_R, m.has ? col.gold : col.panelEdge, m.has);
    const name = addText(scene, t, 'labelSmall', '', m.has ? col.text : col.textDim).setOrigin(0, 0.5).setPosition(b.x + 2 * STAR_R + sp[4], cy);
    fitText(name, m.name, { w: b.w / 2, h: ROW_H.medal });
    const state = addText(scene, t, 'caption', m.has ? '땄어요' : '아직', m.has ? col.gold : col.textDim).setOrigin(1, 0.5).setPosition(b.x + b.w, cy);
    modal.panel.add([name, state]);
  });
  return modal;
}
