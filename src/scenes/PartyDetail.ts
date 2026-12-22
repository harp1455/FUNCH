// The party screen's detail panel (docs/ui/ui-direction.md §3.6, R13; spec 2026-12-22-battle-break
// §5) and its upgrade popup. The panel shows one character, and the header over its top edge says
// whose it is: his name and level, two tabs, and two growth bars — how far the next level is and
// how many 강화 steps he has had, each with what it teaches him next.
//   능력치 · 강화  six stats in 3 columns x 2 rows of 400x120 cells: a stat mark, the stat's name,
//               its value, and — for a stat the pack sells an upgrade for — a 120x56 강화 button with
//               the price in gold under it, the level, and the rise the next level brings in
//               verdigris. A maxed stat shows MAX; a stat with no upgrade says so.
//   스킬 · 특성  LearnBoard: every skill and trait, the ones to come with when he learns them.
// The popup (Modal) confirms a purchase: the value before and after, the price and the wallet
// before and after; 강화 buys, 취소 closes.
import type * as Phaser from 'phaser';
import { levelView, nextLearns, trainedOf } from '../core/growth';
import { STAT_NAMES, characterName, formatStat } from '../core/labels';
import { statRows, type StatRow } from '../core/party';
import type { Progress } from '../core/progress';
import type { Tuning } from '../core/tuning';
import type { ContentPack, StatBlock } from '../core/types';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { SAFE, type Rect } from '../ui/layout';
import { drawBar } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { HAIRLINE, chevronPoints, slantOffset } from '../ui/shapes';
import { addText, fitText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { LearnBoard } from './LearnBoard';

/** §3.6 stat cell: 3 columns x 2 rows, each 400x120. */
const CELL = { w: 400, h: 120, cols: 3 } as const;
/** The stat mark (art kit icon slot, 48px). */
const ICON = 48;
/** §3.6: the cell's upgrade button (Secondary 120x56). */
const UPGRADE = { w: 120, h: 56 } as const;
/** The header over the panel's top edge: its height, the name's share, a tab's width, a tab's touch height. */
const HEAD = { h: 52, nameW: 268, tabW: 208, touch: 72 } as const;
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
/** Short marks on the placeholder stat icons. */
const STAT_MARK: Record<keyof StatBlock, string> = { hp: 'HP', atk: 'ATK', def: 'DEF', spd: 'SPD', crit: 'CRT', reflect: 'REF' };

/** One cell's moving parts. */
type Cell = {
  value: Phaser.GameObjects.Text;
  gain: Phaser.GameObjects.Text;
  level: Phaser.GameObjects.Text;
  cost: Phaser.GameObjects.Text;
  costMark: Phaser.GameObjects.Graphics;
  button: Button | null;
};

/** How the detail panel is built. */
export type PartyDetailOptions = {
  theme: Theme;
  /** The stats in cell order (STAT_KEYS: 3 per row). */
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
 * const detail = new PartyDetail(this, { x: 72, y: 736, w: 1264, h: 304 }, {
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
  private readonly plate: Phaser.GameObjects.Graphics;
  private readonly name: Phaser.GameObjects.Text;
  private readonly level: Phaser.GameObjects.Text;
  private readonly tabs = new Map<DetailTab, { face: Phaser.GameObjects.Graphics; label: Phaser.GameObjects.Text; rect: Rect }>();
  private readonly bars: { g: Phaser.GameObjects.Graphics; what: Phaser.GameObjects.Text; left: Phaser.GameObjects.Text; x: number; w: number }[] = [];
  private tab: DetailTab = 'stats';

  /** Makes the panel (empty until show()) and adds it to the scene. */
  constructor(scene: Phaser.Scene, rect: Rect, opts: PartyDetailOptions) {
    this.scene = scene;
    const t = this.theme = opts.theme, col = t.colors, sp = t.space;
    const { stats, sold, onUpgrade } = opts;
    this.panel = new Panel(scene, rect.x, rect.y, rect.w, rect.h, { variant: 'default', theme: t });
    const c = this.panel.content();
    this.statsBox = scene.add.container(0, 0);
    this.board = new LearnBoard(scene, t, { x: BOARD_PAD, y: BOARD_PAD, w: rect.w - 2 * BOARD_PAD, h: rect.h - 2 * BOARD_PAD });
    this.panel.add([this.statsBox, this.board.box]);
    stats.forEach((stat, i) => {
      const x = c.x + (i % CELL.cols) * CELL.w, y = c.y + Math.floor(i / CELL.cols) * CELL.h;
      this.cells.set(stat, this.makeCell(stat, x, y, sold.has(stat) ? () => onUpgrade(stat) : null));
    });

    // The header: a dark plate with a gold bar for the name and level, the two tabs, the two bars.
    this.plate = scene.add.graphics();
    this.name = addText(scene, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(sp[5], HEAD.h / 2);
    this.level = addText(scene, t, 'numberSmall', '', col.gold).setOrigin(0, 0.5);
    this.head = scene.add.container(rect.x, rect.y - HEAD.h, [this.plate, this.name, this.level]);
    const lean = slantOffset(HEAD.h, t.shape.slantDeg);
    this.plate.fillStyle(hexToInt(col.bg), t.shape.scrimAlpha)
      .fillPoints(vecs([{ x: 0, y: 0 }, { x: HEAD.nameW + lean, y: 0 }, { x: HEAD.nameW, y: HEAD.h }, { x: 0, y: HEAD.h }]), true)
      .fillStyle(hexToInt(col.gold)).fillRect(0, 0, sp[2] - sp[1] / 2, HEAD.h);
    TABS.forEach(([id, label], i) => {
      const x = HEAD.nameW + sp[3] + i * (HEAD.tabW + sp[2]);
      const face = scene.add.graphics(), word = addText(scene, t, 'caption', label, col.text).setOrigin(0.5).setPosition(x + (HEAD.tabW + lean) / 2, HEAD.h / 2);
      const hit = scene.add.zone(x, HEAD.h - HEAD.touch, HEAD.tabW + lean, HEAD.touch).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => {
        if (this.tab === id) return;
        this.setTab(id);
        opts.onTab?.(id);
      });
      this.head.add([face, word, hit]);
      this.tabs.set(id, { face, label: word, rect: { x: rect.x + x, y: rect.y - HEAD.touch, w: HEAD.tabW + lean, h: HEAD.touch } });
    });
    const from = HEAD.nameW + sp[3] + 2 * (HEAD.tabW + sp[2]) + lean + sp[4], w = (rect.w - from - sp[5]) / 2;
    for (const i of [0, 1]) {
      const x = from + i * (w + sp[5]);
      const g = scene.add.graphics(), what = addText(scene, t, 'caption', '', mix(col.gold, col.text, 0.25)).setOrigin(0, 0.5).setPosition(x, 19);
      const left = addText(scene, t, 'caption', '', col.textDim).setOrigin(1, 0.5).setPosition(x + w, 19);
      this.head.add([g, what, left]);
      this.bars.push({ g, what, left, x, w });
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
    const t = this.theme, col = t.colors, lean = slantOffset(HEAD.h, t.shape.slantDeg);
    this.tab = tab;
    this.statsBox.setVisible(tab === 'stats');
    this.board.box.setVisible(tab === 'learn');
    for (const [id, x] of this.tabs) {
      const on = id === tab, left = x.rect.x - this.head.x;
      x.face.clear()
        .fillStyle(hexToInt(on ? col.panelEdge : col.bg), on ? 1 : t.shape.scrimAlpha)
        .fillPoints(vecs([{ x: left + lean, y: 0 }, { x: left + x.rect.w, y: 0 }, { x: left + x.rect.w - lean, y: HEAD.h }, { x: left, y: HEAD.h }]), true);
      if (on) x.face.fillStyle(hexToInt(col.gold)).fillPoints(vecs([{ x: left + lean, y: 0 }, { x: left + x.rect.w, y: 0 }, { x: left + x.rect.w - 1, y: 4 }, { x: left + lean - 1, y: 4 }]), true);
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
    fitText(this.name, characterName(pack, char), { w: HEAD.nameW - 2 * sp[5] - 80, h: HEAD.h });
    this.level.setText(`LV ${lv.level}`).setPosition(this.name.x + this.name.displayWidth + sp[4], HEAD.h / 2);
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
      cell.gain.setText(r.gain === null ? '' : `+${formatStat(r.stat, r.gain)}`)
        .setPosition(cell.value.x + cell.value.width + sp[3], cell.value.y + cell.value.height / 2);
      cell.level.setText(r.maxLevel === null ? '' : `LV ${r.level} / ${r.maxLevel}`);
      if (!cell.button) continue;
      const maxed = r.cost === null;
      cell.button.setDisabled(!r.affordable);
      cell.cost.setText(maxed ? 'MAX' : formatNumber(r.cost!)).setColor(maxed ? col.textDim : r.affordable ? col.gold : col.danger);
      // The price's coin mark (a brass diamond, as on the wallet) sits left of it, centred as a pair.
      const b = cell.button, cx = b.x + b.faceW / 2, rad = sp[2] - sp[1] / 2;
      const left = cx - (cell.cost.width + (maxed ? 0 : 2 * rad + sp[2])) / 2;
      cell.costMark.clear();
      if (!maxed) {
        const my = cell.cost.y + cell.cost.height / 2;
        cell.costMark.fillStyle(hexToInt(r.affordable ? col.gold : col.danger)).fillPoints(vecs([
          { x: left + rad, y: my - rad }, { x: left + 2 * rad, y: my }, { x: left + rad, y: my + rad }, { x: left, y: my },
        ]), true);
      }
      cell.cost.setX(maxed ? left : left + 2 * rad + sp[2]);
    }
  }

  /** Growth bar `i`: what it teaches next, how far that is (`left`) and how full it is. */
  private bar(i: number, next: string, left: string, ratio: number): void {
    const t = this.theme, col = t.colors, b = this.bars[i];
    b.left.setText(left);
    fitText(b.what, next, { w: b.w - b.left.width - t.space[3], h: 34 });
    b.g.clear();
    drawBar(b.g, t, { x: b.x, y: HEAD.h - 14, w: b.w, h: 6 }, ratio, i === 0 ? col.gold : col.accent);
  }

  /** One cell at (x, y) in the panel: mark, name, value, rise, level; the button and price when sold. */
  private makeCell(stat: keyof StatBlock, x: number, y: number, onTap: (() => void) | null): Cell {
    const s = this.scene, t = this.theme, col = t.colors, sp = t.space;
    const g = s.add.graphics();
    const iconY = y + sp[3];
    g.fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRect(x, iconY, ICON, ICON);
    g.lineStyle(HAIRLINE, hexToInt(col.panelEdge)).strokeRect(x + HAIRLINE / 2, iconY + HAIRLINE / 2, ICON - HAIRLINE, ICON - HAIRLINE);
    const mark = addText(s, t, 'numberSmall', STAT_MARK[stat], col.textDim).setOrigin(0.5).setPosition(x + ICON / 2, iconY + ICON / 2);
    const textX = x + ICON + sp[4];
    const name = addText(s, t, 'caption', STAT_NAMES[stat], col.textDim).setPosition(textX, y + sp[1]);
    const value = addText(s, t, 'numberStat', '', col.text).setPosition(textX, name.y + name.height + sp[1]);
    const gain = addText(s, t, 'numberSmall', '', col.accent2).setOrigin(0, 0.5);
    const level = addText(s, t, 'numberSmall', '', col.textDim).setPosition(textX, value.y + value.height + sp[2]);
    const bx = x + CELL.w - sp[5] - UPGRADE.w, by = y + sp[3];
    const cost = addText(s, t, 'numberSmall', '', col.gold).setPosition(bx, by + UPGRADE.h + sp[2]);
    const costMark = s.add.graphics();
    let button: Button | null = null;
    const parts: Phaser.GameObjects.GameObject[] = [g, mark, name, value, gain, level, costMark, cost];
    if (onTap) {
      button = new Button(s, bx, by, { label: '강화', variant: 'secondary', width: UPGRADE.w, height: UPGRADE.h, theme: t, onTap })
        .setName(`upgrade-${stat}`);
      parts.push(button);
    } else {
      parts.push(addText(s, t, 'caption', '강화 없음', col.textDim).setOrigin(0.5).setPosition(bx + UPGRADE.w / 2, by + UPGRADE.h / 2));
    }
    this.statsBox.add(parts);
    return { value, gain, level, cost, costMark, button };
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
  const rad = sp[2];
  const mx = label.x + label.width + sp[4] + rad;
  g.fillStyle(hexToInt(col.gold)).fillPoints(vecs([
    { x: mx, y: costY - rad }, { x: mx + rad, y: costY }, { x: mx, y: costY + rad }, { x: mx - rad, y: costY },
  ]), true);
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
