// The party screen's detail panel (docs/ui/ui-direction.md §3.6, R13; spec 2026-12-22-battle-break
// §5) and its upgrade popup. The panel shows one character. The header over its top edge says whose
// it is (name, level, 전투력) and holds two tabs; the foot of the panel has two growth bars — how far
// the next level is and how many 강화 steps he has had, each with what it teaches him next.
//   능력치 · 강화  a row for each stat the pack sells an upgrade for: its glyph, name and value, the
//               rise the next level brings in mint, a lamp for every level (lit: bought) and one
//               강화 button with the price in it. A maxed stat's button reads MAX. The stats with no
//               upgrade share a strip under the rows.
//   스킬 · 특성  LearnBoard: every skill and trait, the ones to come with when he learns them.
// The popup (Modal) confirms a purchase: the value before and after, the price and the wallet
// before and after; 강화 buys, 취소 closes.
import type * as Phaser from 'phaser';
import { levelView, nextLearns, trainedOf } from '../core/growth';
import { STAT_NAMES, characterName, formatStat } from '../core/labels';
import { combatPower, statRows, type StatRow } from '../core/party';
import type { Progress } from '../core/progress';
import { effectiveStats } from '../core/stats';
import type { Tuning } from '../core/tuning';
import type { ContentPack, StatBlock } from '../core/types';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { SAFE, type Rect } from '../ui/layout';
import { drawBar, drawCoin } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { chevronPoints } from '../ui/shapes';
import { addGlyph } from '../ui/statIcons';
import { addText, fitText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { LearnBoard } from './LearnBoard';

/** §3.6: a stat's row inside the panel: its height (less when the pack sells more than four), the first one's top, and the glyph's tile. */
const ROW = { h: 98, top: 14, tile: 56, glyph: 30 } as const;
/** The value ends here and the rise follows it; the lamps end where the value does (from the panel's left edge). */
const VALUE_X = 372;
/** The row's button, on its right end. */
const UPGRADE = { w: 168, h: 68 } as const;
/** The strip of the stats with no upgrade, under the rows. */
const STRIP = { h: 76, gap: 14 } as const;
/** The foot of the panel, with the growth bars. */
const FOOT_H = 92;
/** The header over the panel's top edge: its height, the name's share, a tab's width, a tab's touch height. */
const HEAD = { h: 174, nameW: 420, tabW: 222, touch: 88 } as const;
/** The board's margin inside the panel. */
const BOARD_PAD = 16;
/** The two tabs, in order. */
const TABS = [['stats', '능력치 · 강화'], ['learn', '스킬 · 특성']] as const;
/** Which tab the panel shows. */
export type DetailTab = (typeof TABS)[number][0];
/** §3.2: a popup's primary button is 360 wide. */
const POPUP_PRIMARY_W = 360;
/** The upgrade popup's width. */
const POPUP_W = 800;
/** One stat's moving parts. */
type Cell = {
  value: Phaser.GameObjects.Text;
  gain: Phaser.GameObjects.Text;
  level: Phaser.GameObjects.Text;
  lamps: Phaser.GameObjects.Graphics;
  /** The middle of the row (the panel's own coordinates). */
  y: number;
  button: Button | null;
};

/** How the detail panel is built. */
export type PartyDetailOptions = {
  theme: Theme;
  /** The stats in row order. */
  stats: readonly (keyof StatBlock)[];
  /** The stats the pack sells an upgrade for: only these get a 강화 button. */
  sold: ReadonlySet<keyof StatBlock>;
  /** A tap on a cell's 강화. */
  onUpgrade: (stat: keyof StatBlock) => void;
  /** A tap on the other tab, once the panel shows it. */
  onTab?: (tab: DetailTab) => void;
};

/**
 * The detail panel at `rect` (world px), its header just above it. show() fills it for a character;
 * a tap on a cell's 강화 calls `onUpgrade` with that stat.
 * @example
 * const detail = new PartyDetail(this, { x: 1190, y: 300, w: 658, h: 616 }, {
 *   theme, stats: STAT_KEYS, sold: new Set(pack.upgrades.map(u => u.stat)), onUpgrade: stat => this.openUpgrade(stat),
 * });
 */
export class PartyDetail {
  /** The frame; everything else of the panel is inside it, except the header. */
  readonly panel: Panel;
  /** The header over the frame's top edge: name, level, tabs, growth bars. */
  readonly head: Phaser.GameObjects.Container;

  private readonly scene: Phaser.Scene;
  private readonly theme: Theme;
  private readonly cells = new Map<keyof StatBlock, Cell>();
  private readonly statsBox: Phaser.GameObjects.Container;
  private readonly board: LearnBoard;
  private readonly name: Phaser.GameObjects.Text;
  private readonly level: Phaser.GameObjects.Text;
  private readonly power: Phaser.GameObjects.Text;
  private readonly powerLabel: Phaser.GameObjects.Text;
  private readonly tabs = new Map<DetailTab, { face: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text; rect: Rect }>();
  private readonly bars: { g: Phaser.GameObjects.Graphics; what: Phaser.GameObjects.Text; left: Phaser.GameObjects.Text; x: number; y: number; w: number }[] = [];
  private tab: DetailTab = 'stats';

  /** Makes the panel (empty until show()) and adds it to the scene. */
  constructor(scene: Phaser.Scene, rect: Rect, opts: PartyDetailOptions) {
    this.scene = scene;
    const t = this.theme = opts.theme, col = t.colors, sp = t.space;
    const { stats, sold, onUpgrade } = opts;
    this.panel = new Panel(scene, rect.x, rect.y, rect.w, rect.h, { variant: 'default', theme: t });
    this.statsBox = scene.add.container(0, 0);
    const foot = rect.h - FOOT_H, pad = sp[5];
    this.board = new LearnBoard(scene, t, { x: BOARD_PAD, y: BOARD_PAD / 2, w: rect.w - 2 * BOARD_PAD, h: foot - BOARD_PAD });
    this.panel.add([this.statsBox, this.board.box]);
    const grown = stats.filter(x => sold.has(x)), fixed = stats.filter(x => !sold.has(x));
    const rows = scene.add.graphics(), strip = fixed.length ? STRIP.h + 8 : 0;
    const rowH = Math.min(ROW.h, (foot - ROW.top - strip) / Math.max(1, grown.length));
    this.statsBox.add(rows);
    grown.forEach((stat, i) => {
      const y = ROW.top + i * rowH;
      if (i > 0) rows.fillStyle(hexToInt(col.panelEdge), 0.56).fillRect(pad, y, rect.w - 2 * pad, 1);
      this.cells.set(stat, this.makeRow(stat, y + rowH / 2, rect.w, () => onUpgrade(stat)));
    });
    const top = ROW.top + grown.length * rowH + (grown.length ? 4 : 0), w = (rect.w - 2 * pad - (fixed.length - 1) * STRIP.gap) / Math.max(1, fixed.length);
    fixed.forEach((stat, i) => this.cells.set(stat, this.makeTile(stat, { x: pad + i * (w + STRIP.gap), y: top, w, h: STRIP.h }, rows)));

    this.name = addText(scene, t, 'heading', '', col.paper).setOrigin(0, 0.5).setPosition(0, 29);
    this.level = addText(scene, t, 'numberStat', '', col.flare).setOrigin(0, 0.5);
    this.power = addText(scene, t, 'numberLarge', '', col.paper).setOrigin(1, 0.5).setPosition(rect.w, 30);
    this.powerLabel = addText(scene, t, 'caption', '전투력', col.textDim).setOrigin(1, 0.5);
    this.head = scene.add.container(rect.x, rect.y - HEAD.h, [this.name, this.level, this.power, this.powerLabel]);
    const lean = 0;
    TABS.forEach(([id, label], i) => {
      const x = i * (HEAD.tabW + sp[2]);
      const face = scene.add.graphics(), word = addText(scene, t, 'labelSmall', label, col.text).setOrigin(0.5).setPosition(x + (HEAD.tabW + lean) / 2, HEAD.h - 42);
      const hit = scene.add.zone(x, HEAD.h - HEAD.touch, HEAD.tabW + lean, HEAD.touch).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => {
        if (this.tab === id) return;
        this.setTab(id);
        opts.onTab?.(id);
      });
      this.head.add([face, word, hit]);
      this.tabs.set(id, { face, label: word, rect: { x: rect.x + x, y: rect.y - HEAD.touch, w: HEAD.tabW + lean, h: HEAD.touch } });
    });
    const line = scene.add.graphics().fillStyle(hexToInt(col.bg), 0.5).fillRect(2, foot, rect.w - 4, FOOT_H - 2)
      .fillStyle(hexToInt(col.panelEdge)).fillRect(2, foot, rect.w - 4, 1);
    this.panel.add(line);
    const half = (rect.w - 2 * pad - sp[6]) / 2;
    for (const i of [0, 1]) {
      const x = pad + i * (half + sp[6]), y = foot + 36;
      const g = scene.add.graphics(), what = addText(scene, t, 'caption', '', mix(col.gold, col.text, 0.25)).setOrigin(0, 0.5).setPosition(x, y);
      const left = addText(scene, t, 'caption', '', col.textDim).setOrigin(1, 0.5).setPosition(x + half, y);
      this.panel.add([g, what, left]);
      this.bars.push({ g, what, left, x, y: y + 24, w: half });
    }
    this.setTab('stats');
  }

  /** The tab it shows, each tab's touch rect, and the skill board's contents (for the checks). */
  view(): { tab: DetailTab; tabs: Record<DetailTab, Rect>; learns: { id: string; learned: boolean }[]; level: string; next: string[] } {
    return {
      tab: this.tab, tabs: Object.fromEntries([...this.tabs].map(([id, x]) => [id, x.rect])) as Record<DetailTab, Rect>,
      learns: this.board.view(), level: this.level.text, next: this.bars.map(b => `${b.what.text} · ${b.left.text}`),
    };
  }

  /** Shows `tab`: its contents, and its face joined to the panel under a gold edge. */
  setTab(tab: DetailTab): void {
    const t = this.theme, col = t.colors;
    this.tab = tab;
    this.statsBox.setVisible(tab === 'stats');
    this.board.box.setVisible(tab === 'learn');
    for (const [id, x] of this.tabs) {
      const on = id === tab, left = x.rect.x - this.head.x;
      x.face.clear();
      if (on) x.face.fillStyle(hexToInt(col.surge)).fillRect(left + 12, HEAD.h - 9, x.rect.w - 24, 5);
      x.label.setColor(on ? col.text : col.textDim);
    }
  }

  /** The 강화 button of each stat that has one (for the checks). */
  buttons(): Map<keyof StatBlock, Button> {
    const out = new Map<keyof StatBlock, Button>();
    for (const [stat, cell] of this.cells) if (cell.button) out.set(stat, cell.button);
    return out;
  }

  /** The value text of a stat (where an upgrade's rise pops from). */
  valueText(stat: keyof StatBlock): Phaser.GameObjects.Text | undefined {
    return this.cells.get(stat)?.value;
  }

  /** Shows `char` as `p` has him: the header, his stats (danger when a price is out of reach) and his skill board. */
  show(char: string, p: Progress, pack: ContentPack, tuning: Tuning): void {
    const t = this.theme, col = t.colors, sp = t.space;
    const lv = levelView(p.exp[char] ?? 0, tuning), trained = trainedOf(p, char), next = nextLearns(char, p, pack, tuning);
    this.power.setText(formatNumber(combatPower(effectiveStats(char, p, pack), tuning.powerWeights)));
    this.powerLabel.setPosition(this.power.x - this.power.width - sp[3], 36);
    fitText(this.name, characterName(pack, char), { w: HEAD.nameW - 2 * sp[5] - 80, h: HEAD.h });
    this.level.setText(`LV ${lv.level}`).setPosition(this.name.x + this.name.displayWidth + sp[4], 36);
    this.board.show(char, p, pack, tuning);
    // The bars: experience toward the next level, 강화 steps toward the next thing they teach.
    const step = next.trained?.at.trained ?? 0;
    this.bar(0, next.level ? `레벨 ${next.level.at.level} ${next.level.name}` : '레벨', lv.need ? `다음 ${lv.need - lv.have}` : '최고', lv.need ? lv.have / lv.need : 1);
    this.bar(1, next.trained ? `강화 ${step} ${next.trained.name}` : '강화', step ? `${trained} / ${step}` : `${trained}단계`, step ? trained / step : 1);

    const rows = statRows(char, p, pack);
    for (const r of rows) {
      const cell = this.cells.get(r.stat);
      if (!cell) continue;
      cell.value.setText(formatStat(r.stat, r.value));
      if (!cell.button) continue;
      const maxed = r.cost === null;
      cell.gain.setText(r.gain === null ? '' : `+${formatStat(r.stat, r.gain)}`);
      cell.level.setText(r.maxLevel === null ? '' : `${r.level}/${r.maxLevel}`);
      this.paintLamps(cell, r.level, r.maxLevel ?? 0);
      cell.button.setPrice(maxed ? 'MAX' : '강화', maxed ? null : formatNumber(r.cost!), !maxed && !r.affordable).setDisabled(!r.affordable);
    }
  }

  /** The levels bought (`have` of `max`) as a row of lamps under the stat's name, ending where the count begins; one bar when there are too many to tell apart. */
  private paintLamps(cell: Cell, have: number, max: number): void {
    const col = this.theme.colors, x = this.theme.space[5] + ROW.tile + this.theme.space[4], w = VALUE_X - x - 64, gap = 4, each = (w - (max - 1) * gap) / Math.max(1, max);
    cell.lamps.clear();
    if (each < 2 * gap) {
      if (max > 0) drawBar(cell.lamps, this.theme, { x, y: cell.y + 20, w, h: 8 }, have / max, col.surge);
      return;
    }
    for (let i = 0; i < max; i++) cell.lamps.fillStyle(hexToInt(i < have ? col.surge : col.text), i < have ? 1 : 0.18).fillRoundedRect(x + i * (each + gap), cell.y + 20, each, 8, 2);
  }

  /** Growth bar `i`: what it teaches next, how far that is (`left`) and how full it is. */
  private bar(i: number, next: string, left: string, ratio: number): void {
    const t = this.theme, col = t.colors, b = this.bars[i];
    b.left.setText(left);
    fitText(b.what, next, { w: b.w - b.left.width - t.space[3], h: 34 });
    b.g.clear();
    drawBar(b.g, t, { x: b.x, y: b.y, w: b.w, h: 8 }, ratio, i === 0 ? col.gold : col.accent2);
  }

  /** The row of a stat that can be raised, its middle at `cy` in a panel `w` wide. */
  private makeRow(stat: keyof StatBlock, cy: number, w: number, onTap: () => void): Cell {
    const s = this.scene, t = this.theme, col = t.colors, sp = t.space, x = sp[5];
    const textX = x + ROW.tile + sp[4];
    const glyph = addGlyph(s, t, stat, x + ROW.tile / 2, cy, ROW.glyph, col.flare, ROW.tile);
    const name = addText(s, t, 'labelSmall', STAT_NAMES[stat], col.text).setOrigin(0, 0.5).setPosition(textX, cy - 14);
    const value = addText(s, t, 'numberStat', '', col.paper).setOrigin(1, 0.5).setPosition(VALUE_X, cy - 14);
    const gain = addText(s, t, 'numberSmall', '', col.accent2).setOrigin(0, 0.5).setPosition(VALUE_X + sp[3], cy - 13);
    const level = addText(s, t, 'caption', '', col.textDim).setOrigin(1, 0.5).setPosition(VALUE_X, cy + 24);
    const lamps = s.add.graphics();
    const button = new Button(s, w - sp[5] - UPGRADE.w, cy - UPGRADE.h / 2, { label: '강화', variant: 'secondary', price: '', width: UPGRADE.w, height: UPGRADE.h, theme: t, onTap })
      .setName(`upgrade-${stat}`);
    this.statsBox.add([glyph, name, value, gain, level, lamps, button]);
    return { value, gain, level, lamps, y: cy, button };
  }

  /** The tile of a stat with no upgrade in the strip under the rows, its face drawn on `g`. */
  private makeTile(stat: keyof StatBlock, r: Rect, g: Phaser.GameObjects.Graphics): Cell {
    const s = this.scene, t = this.theme, col = t.colors, sp = t.space, cy = r.y + r.h / 2;
    g.fillStyle(hexToInt(col.bg), 0.5).fillRoundedRect(r.x, r.y, r.w, r.h, t.radius);
    const glyph = addGlyph(s, t, stat, r.x + sp[4] + 14, cy, 28, col.textDim);
    const name = addText(s, t, 'caption', STAT_NAMES[stat], col.textDim).setOrigin(0, 0.5).setPosition(r.x + sp[4] + 28 + sp[3], cy);
    const value = addText(s, t, 'numberStat', '', col.text).setOrigin(1, 0.5).setPosition(r.x + r.w - sp[4], cy);
    const none = addText(s, t, 'caption', '', col.textDim), lamps = s.add.graphics();
    this.statsBox.add([glyph, name, value, none, lamps]);
    return { value, gain: none, level: none, lamps, y: cy, button: null };
  }
}

/** What the upgrade popup shows. */
export type UpgradeOffer = {
  /** The character's name. */
  name: string;
  /** The row being bought (has a cost and a gain). */
  row: StatRow;
  /** The wallet now. */
  currency: number;
};

/**
 * Opens the purchase confirmation for one stat level. `onConfirm` runs on 강화; 취소 (or the
 * caller) closes it, then `onClose` runs.
 * @example const { modal, confirm } = openUpgrade(this, theme, { name: '카이', row, currency }, () => this.buy(row.stat), () => this.publish());
 */
export function openUpgrade(scene: Phaser.Scene, theme: Theme, offer: UpgradeOffer, onConfirm: () => void, onClose: () => void): { modal: Modal; confirm: Button } {
  const t = theme, col = t.colors, sp = t.space, r = offer.row;
  const line = (k: 'numberSmall' | 'subheading' | 'numberLarge' | 'numberStat'): number => Math.round(t.text[k].size * t.text[k].lineHeight);
  const h = 2 * sp[6] + line('numberSmall') + sp[2] + line('subheading') + sp[5]
    + line('numberLarge') + sp[5] + line('numberStat') + sp[6] + t.sizes.buttonH;
  const modal = new Modal(scene, { x: (SAFE.w - POPUP_W) / 2, y: Math.round((SAFE.h - h) / 2), w: POPUP_W, h }, {
    title: `${offer.name} ${STAT_NAMES[r.stat]} 강화`, eyebrow: `LV ${r.level} → ${r.level + 1}`, closeLabel: '취소', theme: t, onClose,
  });
  const b = modal.contentRect();
  const g = scene.add.graphics();
  const add = (o: Phaser.GameObjects.GameObject): void => { modal.panel.add(o); };
  add(g);

  // Before → after, the rise in verdigris.
  const rowY = b.y + line('numberLarge') / 2;
  const now = addText(scene, t, 'numberLarge', formatStat(r.stat, r.value), col.text).setOrigin(0, 0.5).setPosition(b.x, rowY);
  const tipX = now.x + now.width + sp[6] + t.shape.chevron;
  g.lineStyle(t.shape.chevronStroke, hexToInt(col.textDim)).strokePoints(vecs(chevronPoints(tipX, rowY, t.shape.chevron, 'right')), false);
  const next = addText(scene, t, 'numberLarge', formatStat(r.stat, r.value + (r.gain ?? 0)), col.accent2).setOrigin(0, 0.5).setPosition(tipX + sp[5], rowY);
  const rise = addText(scene, t, 'numberStat', `+${formatStat(r.stat, r.gain ?? 0)}`, col.accent2).setOrigin(0, 0.5).setPosition(next.x + next.width + sp[4], rowY);
  [now, next, rise].forEach(add);

  // The price, and the wallet before and after.
  const costY = b.y + line('numberLarge') + sp[5] + line('numberStat') / 2;
  const label = addText(scene, t, 'caption', '비용', col.textDim).setOrigin(0, 0.5).setPosition(b.x, costY);
  const rad = 13, mx = label.x + label.width + sp[4] + rad;
  drawCoin(g, t, mx, costY, rad, col.gold);
  const cost = r.cost ?? 0;
  add(label);
  add(addText(scene, t, 'numberStat', formatNumber(cost), col.gold).setOrigin(0, 0.5).setPosition(mx + rad + sp[2], costY));
  const after = addText(scene, t, 'numberSmall', `${formatNumber(offer.currency)} → ${formatNumber(offer.currency - cost)}`, col.text)
    .setOrigin(1, 0.5).setPosition(b.x + b.w, costY);
  add(after);
  add(addText(scene, t, 'caption', '보유', col.textDim).setOrigin(1, 0.5).setPosition(after.x - after.width - sp[3], costY));

  const confirm = new Button(scene, b.x + b.w - POPUP_PRIMARY_W, b.y + b.h - t.sizes.buttonH, {
    label: '강화', variant: 'primary', width: POPUP_PRIMARY_W, theme: t, onTap: onConfirm,
  }).setName('upgrade-confirm');
  add(confirm);
  return { modal, confirm };
}
