// Toast: a short note that comes in, holds for a moment and goes by itself (a claimed reward's
// "+120" and "칭호 「…」을 얻었어요"): by default centred under the top band, or where the screen
// places it (ToastPlace, e.g. the event hub's right column, over its call to action). It never
// takes a tap, so play goes on under it; a new toast replaces the one showing. A line of currency
// carries the coin before it.
import * as Phaser from 'phaser';
import { hexToInt } from './color';
import { SAFE } from './layout';
import { drawCoin } from './marks';
import { addText } from './text';
import type { Theme } from './theme';

/** One line of a toast: its text, and whether it is an amount of currency (the coin goes before it). */
export type ToastLine = { text: string; coin?: boolean };

/**
 * Where a toast stands (world px): centred on `cx` but kept inside `within` (from x, w wide), and
 * either its top at `top` (it comes down) or its foot at `bottom` (it comes up). Without one: centred
 * on the safe area, its top just under the top band.
 */
export type ToastPlace = { cx: number; within: { x: number; w: number } } & ({ top: number } | { bottom: number });

/** Above popups (1000), under the learn band (1500) and the screen wipe (2000). */
const TOAST_DEPTH = 1400;
/** Where the toast's top edge rests: just under the top band (world px). */
const TOAST_TOP = 104;
/** The coin's radius before a currency line. */
const COIN_R = 14;

/**
 * A toast with `lines` for `holdMs` (config eventToastMs), then gone: centred under the top band,
 * or at `place`. Any toast already showing in `scene` goes at once. Returns its container (its data
 * 'lines' holds the texts, for the checks).
 * @example showToast(this, theme, [{ text: '+120', coin: true }, { text: '칭호 「눈길 개척자」를 얻었어요' }], ctx.tuning.eventToastMs);
 * @example showToast(this, theme, lines, holdMs, { cx: 1508, within: { x: 0, w: 1848 }, bottom: 912 }) // over the hub's CTA
 */
export function showToast(scene: Phaser.Scene, theme: Theme, lines: readonly ToastLine[], holdMs: number, place?: ToastPlace): Phaser.GameObjects.Container {
  const t = theme, col = t.colors, sp = t.space;
  for (const o of scene.children.list.filter(o => o.data?.get('toast') === true)) o.destroy();
  const box = scene.add.container(0, 0).setDepth(TOAST_DEPTH);
  box.setData('toast', true).setData('lines', lines.map(l => l.text));
  const rows = lines.map(l => {
    const text = addText(scene, t, l.coin ? 'numberStat' : 'labelSmall', l.text, l.coin ? col.flare : col.text).setOrigin(0, 0.5);
    const coin = l.coin ? scene.add.graphics() : null;
    return { text, coin, w: text.width + (coin ? 2 * COIN_R + sp[3] : 0) };
  });
  const lineH = Math.max(t.text.numberStat.size, t.text.labelSmall.size) + sp[4];
  const w = Math.max(...rows.map(r => r.w), 0) + 2 * sp[6], h = rows.length * lineH + 2 * sp[4];
  const frame = scene.add.graphics()
    .fillStyle(hexToInt(col.panel), 0.97).fillRoundedRect(-w / 2, 0, w, h, t.radius)
    .lineStyle(t.shape.edge, hexToInt(col.accent2), 0.7).strokeRoundedRect(-w / 2, 0, w, h, t.radius);
  box.add(frame);
  rows.forEach((r, i) => {
    const cy = sp[4] + lineH * (i + 0.5), x0 = -r.w / 2;
    if (r.coin) {
      drawCoin(r.coin, t, x0 + COIN_R, cy, COIN_R, col.flare);
      box.add(r.coin);
    }
    box.add(r.text.setPosition(x0 + (r.coin ? 2 * COIN_R + sp[3] : 0), cy));
  });
  // Where it rests: centred on its place, kept inside it; it comes in from (and goes back toward) its own side.
  const within = place?.within ?? { x: SAFE.x, w: SAFE.w };
  const cx = Math.max(within.x + w / 2, Math.min(within.x + within.w - w / 2, place?.cx ?? SAFE.x + SAFE.w / 2));
  const up = place !== undefined && 'bottom' in place;
  const top = place === undefined ? TOAST_TOP : 'bottom' in place ? place.bottom - h : place.top;
  const from = up ? 1 : -1;
  box.setX(w > within.w ? within.x + within.w / 2 : cx);
  box.setData('rect', { x: box.x - w / 2, y: top, w, h });
  const m = t.motion;
  box.setAlpha(0).setY(top + from * sp[5]);
  scene.tweens.add({ targets: box, alpha: 1, y: top, duration: m.panelIn.ms, ease: m.panelIn.ease });
  scene.time.delayedCall(m.panelIn.ms + holdMs, () => {
    if (!box.active) return;
    scene.tweens.add({ targets: box, alpha: 0, y: top + from * sp[4], duration: m.panelOut.ms, ease: m.panelOut.ease, onComplete: () => box.destroy() });
  });
  return box;
}

/**
 * The world rect of the toast showing in `scene` where it rests (its frame), or null when none is.
 * @example publishState(this, 'event', { toastRect: toastBounds(this) });
 */
export function toastBounds(scene: Phaser.Scene): { x: number; y: number; w: number; h: number } | null {
  const box = scene.children.list.find(o => o.data?.get('toast') === true);
  return box ? (box.getData('rect') as { x: number; y: number; w: number; h: number }) : null;
}

/**
 * The lines of the toast showing in `scene`, or null when none is.
 * @example publishState(this, 'event', { toast: toastLines(this) });
 */
export function toastLines(scene: Phaser.Scene): string[] | null {
  const box = scene.children.list.find(o => o.data?.get('toast') === true);
  return box ? (box.getData('lines') as string[]) : null;
}
