// Augment — 증강 선택 between battles (docs/ui/ui-direction.md §3.9; spec §5: pick 1 of 3).
// Eye path: the middle card → compare left and right → 획득 bottom right. The cards come in the
// data's order (core offerAugments), never sorted by rarity.
//   title     "증강 선택" with the ember slash, "BATTLE n CLEAR" and what the pick does.
//   보유 증강   a ghost top right opens the descriptions of the augments taken so far.
//   over      the screen is drawn over the battle it follows (§3.9: the scrim over the battle):
//             BattleScene launches it with { over: 'Battle' } and waits paused underneath; this
//             screen stops that battle when it leaves. Opened alone (a dev address) it has its own
//             backdrop and wipe.
//   cards     the run's offer, 480×640 each: three at 168 · 720 · 1272, two at 444 · 996, one at
//             720 (rowXs). A card: the rarity band (common panelEdge / rare gold / epic ember) with
//             its tag chips on the band's right (R32: a tag the run already holds shows
//             "<tag> <count>" with a brass edge — no "/3" until synergy thresholds exist —, else
//             the tag alone), the crest, the name, the description, a rule and one row per stat
//             change, up to three rows inside the card (§3.9).
//             A tap selects a card (it lifts 24 with a gold edge; the others dim to 62%); a
//             second tap on the selected card takes it, as 획득 does.
//   rhythm    the scrim fades in (panelIn), the cards deal up from below one after another (cardDeal +
//             stagger), taps are ignored for motion skipGuard, the taken card flies off toward
//             the run's augment row (panelOut), then the run hub.
// The screen is never shown with nothing to pick: core onBattleEnd skips the pick when no
// augment is left (status 'battle'), and the battle goes to the run hub instead. Opened without a
// pick in progress (a dev address) it goes to the run hub.
import * as Phaser from 'phaser';
import { PACK_LIMITS } from '../core/content';
import { STAT_NAMES, formatStat, tagName } from '../core/labels';
import { pickAugment } from '../core/run';
import type { AugmentDef, StatBlock } from '../core/types';
import { addBackdrop } from '../ui/backdrop';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, rowXs, SAFE, slots, viewArea, type Rect } from '../ui/layout';
import { drawCrest } from '../ui/marks';
import type { Modal } from '../ui/Modal';
import { HAIRLINE, insetPolygon, slantOffset, tagPoints } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { rarityColor } from './AllyCard';
import { openAugmentInfo } from './augmentInfo';
import { getCtx } from './ctx';
import { publishState } from './hookState';
import { getRun, setRun, type RunSession } from './runSession';
import { uiBounds } from './uiBounds';

// §3.9 layout (world px).
const TITLE = { x: 72, y: 52 } as const;
const EMBER = { w: 56, h: 8 } as const;
const OWNED = { x: 1576, y: 64, w: 272, h: 64 } as const;
const CARD = { y: 216, w: 480, h: 640, gap: 72 } as const;
/** Inside a card (from its top-left). */
const BAND = { w: 456, h: 48 } as const;
const CREST = { x: 160, y: 88, size: 160 } as const;
const NAME = { x: 32, y: 280, w: 416, h: 56 } as const;
const DESC = { x: 40, y: 352, w: 400, h: 112 } as const;
const RULE_Y = 470;
/** Stat rows the card makes room for (§3.9); validatePack rejects an augment with more. */
const STAT_ROWS = PACK_LIMITS.augmentStats;
/**
 * The stat rows (§3.9): from y 492, STAT_ROWS of them fit above the card's bottom with the same
 * gap below the last row as between the rule and the first (22): a row step of 42.
 */
const STATS_Y = 492;
const STATS = { x: 40, y: STATS_Y, w: 400, pitch: (CARD.h - STATS_Y - (STATS_Y - RULE_Y)) / STAT_ROWS } as const;
/** §3.9: the selected card lifts this far; the others drop to this opacity. */
const LIFT = 24;
const DIM = 0.62;
const RARITY_LABEL: Record<AugmentDef['rarity'], string> = { common: 'COMMON', rare: 'RARE', epic: 'EPIC' };

/**
 * One card on screen: `box` moves (deal, lift, fly-off) and holds an opaque card-shaped backing
 * under `face`, which dims — so a dimmed card shows the night, never the battle under the scrim.
 */
type CardView = { id: string; box: Phaser.GameObjects.Container; face: Phaser.GameObjects.Container; edge: Phaser.GameObjects.Graphics; rect: Rect };

/** The augment pick. */
export class AugmentScene extends Phaser.Scene {
  private theme!: Theme;
  private session!: RunSession;
  private ready = false;
  private leaving = false;
  /** Taps are ignored until the cards have dealt and skipGuard has passed. */
  private armed = false;
  private selected: string | null = null;
  private cards: CardView[] = [];
  private cta!: Button;
  private owned!: Button;
  private modal: Modal | null = null;
  /** The scene drawn underneath (the paused battle), stopped when this screen leaves; null alone. */
  private over: string | null = null;

  constructor() { super('Augment'); }

  create(data?: { over?: string }): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    this.over = data?.over ?? null;
    if (this.over) {
      const under = this.over;
      this.events.once('shutdown', () => this.scene.stop(under));
    }
    this.ready = false;
    this.leaving = false;
    this.armed = false;
    this.selected = null;
    this.cards = [];
    this.modal = null;
    this.input.enabled = true;
    centerCamera(this);
    const session = getRun(this);
    if (!session || session.rs.status !== 'pick' || session.rs.offer.length === 0) {
      this.leaving = true;
      wipeTo(this, t, 'Run');
      return;
    }
    this.session = session;
    const rs = session.rs;

    // The scrim over the field (§3.9: the battle screen under 80% night). Opened alone, the
    // screen has no battle under it and draws the backdrop itself.
    if (!this.over) addBackdrop(this, t);
    const v = viewArea(this);
    const scrim = this.add.graphics().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRect(v.x, v.y, v.w, v.h);

    // Title group.
    const head = addText(this, t, 'heading', '증강 선택', col.text).setPosition(TITLE.x, TITLE.y);
    const barY = head.y + head.height + sp[2];
    const lean = slantOffset(EMBER.h, t.shape.slantDeg);
    const g = this.add.graphics().fillStyle(hexToInt(col.accent)).fillPoints(vecs([
      { x: TITLE.x, y: barY + EMBER.h }, { x: TITLE.x + lean, y: barY }, { x: TITLE.x + EMBER.w + lean, y: barY }, { x: TITLE.x + EMBER.w, y: barY + EMBER.h },
    ]), true);
    const clear = addText(this, t, 'numberSmall', `BATTLE ${rs.index} CLEAR`, col.gold).setOrigin(0, 0.5)
      .setPosition(TITLE.x + EMBER.w + lean + sp[4], barY + EMBER.h / 2);
    const note = addText(this, t, 'caption', '하나를 고르면 이번 토벌이 끝날 때까지 능력치가 오릅니다', col.textDim)
      .setPosition(TITLE.x, barY + EMBER.h + sp[3]);
    this.owned = new Button(this, OWNED.x, OWNED.y, {
      label: '보유 증강 보기', variant: 'ghost', width: OWNED.w, height: OWNED.h, theme: t, onTap: () => this.showOwned(),
    }).setName('owned');

    const xs = rowXs(rs.offer.length, CARD.w, CARD.gap, SAFE.w / 2);
    rs.offer.forEach((id, i) => this.cards.push(this.makeCard(id, xs[i])));
    const r = slots(t).cta;
    this.cta = new Button(this, r.x, r.y, { label: '획득', variant: 'primary', disabled: true, theme: t, onTap: () => this.take() }).setName('cta');

    // Rhythm: scrim and title in, then the cards deal from the left, then taps count. Building
    // this screen is a long frame (over the battle, in plain view): the tween clock moves at most
    // config fxTweenLagSkipMs across it, so the scrim's fade starts from the start instead of
    // jumping (battle feel findings P5).
    const knobs = ctx.tuning.battle;
    this.tweens.setLagSmooth(knobs.tweenMaxLagMs, knobs.tweenLagSkipMs);
    const mo = t.motion;
    for (const o of [scrim, head, g, clear, note]) {
      o.setAlpha(0);
      this.tweens.add({ targets: o, alpha: 1, duration: mo.panelIn.ms, ease: mo.panelIn.ease });
    }
    this.cards.forEach((c, i) => {
      c.box.setAlpha(0).setY(c.rect.y + c.rect.h / 2 + sp[8]);
      this.tweens.add({
        targets: c.box, alpha: 1, y: c.rect.y + c.rect.h / 2, duration: mo.cardDeal.ms, ease: mo.cardDeal.ease,
        delay: mo.panelIn.ms + i * mo.stagger.ms,
      });
    });
    const dealt = mo.panelIn.ms + (this.cards.length - 1) * mo.stagger.ms + mo.cardDeal.ms;
    this.time.delayedCall(Math.max(dealt, mo.skipGuard.ms), () => { this.armed = true; this.ready = true; this.publish(); });
    // Over the battle the scrim's fade is the entrance; alone, the screen wipes in.
    if (!this.over) wipeIn(this, t);
    this.publish();
  }

  // --- building ------------------------------------------------------------------------------

  /** One card at x: band + tags, crest, name, description, rule, stat rows; a tap selects it. */
  private makeCard(id: string, x: number): CardView {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, sh = t.shape;
    const a = ctx.pack.augments[id];
    const rect = { x, y: CARD.y, w: CARD.w, h: CARD.h };
    // The container sits at the card's centre so the press scales from the middle.
    const box = this.add.container(x + CARD.w / 2, CARD.y + CARD.h / 2);
    const at = (px: number, py: number): { x: number; y: number } => ({ x: px - CARD.w / 2, y: py - CARD.h / 2 });
    const edge = this.add.graphics();
    const face = this.add.graphics();
    const outer = tagPoints(CARD.w, CARD.h, sh.tagCut).map(p => at(p.x, p.y));
    face.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
    // The rarity band, its right end leaning like the blade, and the rarity word on it.
    const rc = rarityColor(t, a.rarity), lean = slantOffset(BAND.h, sh.slantDeg);
    const o = at(sh.edge, sh.edge);
    face.fillStyle(hexToInt(rc)).fillPoints(vecs([
      { x: o.x + sh.tagCut, y: o.y }, { x: o.x + BAND.w, y: o.y }, { x: o.x + BAND.w - lean, y: o.y + BAND.h }, { x: o.x, y: o.y + BAND.h }, { x: o.x, y: o.y + sh.tagCut },
    ]), true);
    const ink = a.rarity === 'common' ? col.text : col.bg;
    const rarity = addText(this, t, 'numberSmall', RARITY_LABEL[a.rarity], ink).setOrigin(0, 0.5).setPosition(o.x + sp[6], o.y + BAND.h / 2);
    // Tag chips on the band, right-aligned; a tag the run holds shows its count with a brass edge.
    const chips: Phaser.GameObjects.GameObject[] = [];
    let right = o.x + BAND.w - lean - sp[3];
    for (const tag of [...a.tags].reverse()) {
      const have = this.session.rs.augments.filter(h => ctx.pack.augments[h]?.tags.includes(tag)).length;
      const label = addText(this, t, 'caption', have > 0 ? `${tagName(tag)} ${have}` : tagName(tag), have > 0 ? col.gold : col.text);
      const cw = label.width + 2 * sp[3], chH = BAND.h - 2 * sp[2];
      const cg = this.add.graphics();
      cg.fillStyle(hexToInt(col.bg), sh.scrimAlpha).fillRect(right - cw, o.y + sp[2], cw, chH);
      if (have > 0) cg.lineStyle(sh.edge, hexToInt(col.gold)).strokeRect(right - cw, o.y + sp[2], cw, chH);
      label.setOrigin(0.5).setPosition(right - cw / 2, o.y + BAND.h / 2);
      chips.push(cg, label);
      right -= cw + sp[2];
    }
    const crest = this.add.graphics();
    const c0 = at(CREST.x, CREST.y);
    drawCrest(crest, t, c0.x, c0.y, CREST.size, rc);
    const n0 = at(NAME.x, NAME.y), d0 = at(DESC.x, DESC.y);
    const name = addText(this, t, 'subheading', a.name, col.text).setOrigin(0.5, 0).setPosition(n0.x + NAME.w / 2, n0.y);
    const desc = addText(this, t, 'body', a.text, col.textDim, { wrapWidth: DESC.w, align: 'center' }).setOrigin(0.5, 0).setPosition(d0.x + DESC.w / 2, d0.y);
    const rule = this.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(at(STATS.x, RULE_Y).x, at(0, RULE_Y).y, STATS.w, HAIRLINE);
    const rows: Phaser.GameObjects.GameObject[] = [];
    (Object.entries(a.mods) as [keyof StatBlock, number][]).forEach(([k, val], i) => {
      const p = at(STATS.x, STATS.y + i * STATS.pitch + STATS.pitch / 2);
      rows.push(addText(this, t, 'body', STAT_NAMES[k], col.text).setOrigin(0, 0.5).setPosition(p.x, p.y));
      rows.push(addText(this, t, 'numberStat', `${val >= 0 ? '+' : ''}${formatStat(k, val)}`, col.accent2).setOrigin(1, 0.5).setPosition(p.x + STATS.w, p.y));
    });
    const hit = this.add.zone(0, 0, CARD.w, CARD.h).setInteractive({ useHandCursor: true });
    hit.on('pointerup', () => this.tapCard(id));
    const backing = this.add.graphics().fillStyle(hexToInt(col.bg)).fillPoints(vecs(outer), true);
    const front = this.add.container(0, 0, [edge, face, rarity, ...chips, crest, name, desc, rule, ...rows]);
    box.add([backing, front, hit]);
    const view = { id, box, face: front, edge, rect };
    this.paintEdge(view);
    return view;
  }

  /** A card's edge: gold when selected, else the plain edge. */
  private paintEdge(c: CardView): void {
    const t = this.theme;
    const outer = tagPoints(CARD.w, CARD.h, t.shape.tagCut).map(p => ({ x: p.x - CARD.w / 2, y: p.y - CARD.h / 2 }));
    c.edge.clear().fillStyle(hexToInt(this.selected === c.id ? t.colors.gold : t.colors.panelEdge)).fillPoints(vecs(outer), true);
  }

  // --- actions -------------------------------------------------------------------------------

  /** First tap selects (lift + gold edge, the rest dim); a tap on the selected card takes it. */
  private tapCard(id: string): void {
    if (!this.armed || this.leaving || this.modal) return;
    if (this.selected === id) return this.take();
    this.selected = id;
    const m = this.theme.motion.tapUp;
    for (const c of this.cards) {
      const on = c.id === id;
      this.paintEdge(c);
      this.tweens.killTweensOf([c.box, c.face]);
      this.tweens.add({ targets: c.box, y: c.rect.y + c.rect.h / 2 - (on ? LIFT : 0), duration: m.ms, ease: m.ease });
      this.tweens.add({ targets: c.face, alpha: on ? 1 : DIM, duration: m.ms, ease: m.ease });
    }
    this.cta.setDisabled(false);
    this.publish();
  }

  /** 획득: core pickAugment, the card flies off toward the run's augment row, then the run hub. */
  private take(): void {
    if (!this.armed || this.leaving || this.modal || !this.selected) return;
    const ctx = getCtx(this), t = this.theme;
    const rs = pickAugment(this.session.rs, this.selected, ctx.pack);
    setRun(this, { ...this.session, rs });
    this.leaving = true;
    this.publish();
    const card = this.cards.find(c => c.id === this.selected)!;
    const out = t.motion.panelOut;
    this.tweens.killTweensOf([card.box, card.face]);
    this.tweens.add({
      targets: card.box, x: t.space[9], y: t.space[11], scale: t.shape.disabledAlpha, alpha: 0, duration: out.ms, ease: out.ease,
      onComplete: () => wipeTo(this, t, 'Run'),
    });
  }

  private showOwned(): void {
    if (this.leaving || this.modal) return;
    const ctx = getCtx(this);
    this.modal = openAugmentInfo(this, this.theme, '보유 증강', this.session.rs.augments.map(id => ctx.pack.augments[id]), () => {
      this.modal = null;
      this.publish();
    });
    this.publish();
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const rs = (getRun(this) ?? this.session).rs;
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    publishState(this, 'augment', {
      ready: this.ready && !this.leaving,
      index: this.session.rs.index,
      candidates: [...this.session.rs.offer],
      selected: this.selected,
      owned: [...rs.augments],
      cards: this.cards.map(c => ({ ...c.rect })),
      statRows: this.cards.map(c => ({
        x: c.rect.x + STATS.x, y: c.rect.y + STATS.y, w: STATS.w,
        h: Object.keys(getCtx(this).pack.augments[c.id].mods).length * STATS.pitch,
      })),
      over: this.over,
      cta: btn(this.cta),
      ownedButton: btn(this.owned),
      modal: this.modal ? 'owned' : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
