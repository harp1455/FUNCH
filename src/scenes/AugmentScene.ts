// Augment — 증강 선택 between battles (docs/ui/ui-direction.md §3.9; spec §5: pick 1 of 3).
// Eye path: the middle card → compare left and right → 획득 bottom right. The cards come in the
// data's order (core offerAugments), never sorted by rarity.
//   title     "증강 선택" with the ember slash, "BATTLE n CLEAR" and what the pick does.
//   보유 증강   a ghost top right opens the descriptions of the augments taken so far.
//   over      the screen is drawn over the battle it follows (§3.9: the scrim over the battle):
//             BattleScene launches it with { over: 'Battle' } as its 승리 band starts; the screen is
//             built a frame's budget at a time while the band plays (config fxBuildBudgetMs; battle
//             feel findings P5: built in one frame it froze the battle 100-200 ms on a slow phone),
//             hidden and taking no taps, and the battle opens it (open()) when the band has passed
//             and waits paused underneath; this screen stops that battle when it leaves. Opened
//             alone (a dev address) it is built at once, with its own backdrop and wipe.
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
import { BuildQueue } from './buildQueue';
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
  /** Over the battle, until open(): built step by step while hidden, taking no taps, unpublished. */
  private held = false;
  /** The build steps still to run: the title group's ('title') and each card's parts (the card). */
  private queue!: BuildQueue<CardView | 'title'>;
  private scrim!: Phaser.GameObjects.Graphics;
  /** The title group: "증강 선택", the ember slash, "BATTLE n CLEAR" and the note (built in steps). */
  private titleBox!: Phaser.GameObjects.Container;
  /** The frame the scene started or opened in: no build step runs in it. */
  private restFrame = false;

  constructor() { super('Augment'); }

  create(data?: { over?: string }): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors;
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
    this.held = false;
    this.restFrame = false;
    this.queue = new BuildQueue(() => performance.now());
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
    this.scrim = this.add.graphics().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRect(v.x, v.y, v.w, v.h);
    this.titleBox = this.add.container(0, 0);
    this.queueTitle(rs.index);
    const xs = rowXs(rs.offer.length, CARD.w, CARD.gap, SAFE.w / 2);
    rs.offer.forEach((id, i) => this.cards.push(this.makeCard(id, xs[i])));
    // A long frame moves the tween clock at most config fxTweenLagSkipMs, so a fade starts from
    // its start instead of jumping (battle feel findings P5).
    const knobs = ctx.tuning.battle;
    this.tweens.setLagSmooth(knobs.tweenMaxLagMs, knobs.tweenLagSkipMs);
    if (this.over) {
      // Over the battle: the 승리 band is playing. Built step by step (update), hidden, until the
      // battle opens it (open()).
      this.held = true;
      this.restFrame = true;
      this.sys.setVisible(false);
      this.input.enabled = false;
      return;
    }
    // Opened alone: built at once, under its wipe.
    this.queue.finish();
    this.enter();
    wipeIn(this, t);
    this.publish();
  }

  /**
   * While the screen is being built: the next steps, within config fxBuildBudgetMs this frame
   * (none in the frame the scene started in or opened in, which already carry that work).
   */
  update(): void {
    if (this.restFrame) {
      this.restFrame = false;
      return;
    }
    if (this.queue.left > 0) this.queue.run(getCtx(this).tuning.battle.buildBudgetMs);
  }

  /**
   * Opens the pick built over the battle (BattleScene calls it when its 승리 band has passed): it
   * shows, takes taps and plays its entrance. A card not fully built yet is finished as it deals in.
   */
  open(): void {
    if (!this.held || this.leaving) return;
    this.held = false;
    this.restFrame = true; // this frame shows the screen; the build goes on from the next
    this.queue.finish('title');
    this.sys.setVisible(true);
    this.input.enabled = true;
    this.enter();
    this.publish();
  }

  /**
   * The entrance: the scrim and the title fade in (panelIn), the cards deal up from below one
   * after another (cardDeal + stagger; each is finished building as it starts), then taps count
   * (after skipGuard at the earliest).
   */
  private enter(): void {
    const mo = this.theme.motion, sp = this.theme.space;
    for (const o of [this.scrim, this.titleBox]) {
      o.setAlpha(0);
      this.tweens.add({ targets: o, alpha: 1, duration: mo.panelIn.ms, ease: mo.panelIn.ease });
    }
    this.cards.forEach((c, i) => {
      c.box.setAlpha(0).setY(c.rect.y + c.rect.h / 2 + sp[8]);
      this.tweens.add({
        targets: c.box, alpha: 1, y: c.rect.y + c.rect.h / 2, duration: mo.cardDeal.ms, ease: mo.cardDeal.ease,
        delay: mo.panelIn.ms + i * mo.stagger.ms, onStart: () => this.queue.finish(c),
      });
    });
    const dealt = mo.panelIn.ms + (this.cards.length - 1) * mo.stagger.ms + mo.cardDeal.ms;
    this.time.delayedCall(Math.max(dealt, mo.skipGuard.ms), () => {
      this.queue.finish();
      this.armed = true;
      this.ready = true;
      this.publish();
    });
  }

  // --- building ------------------------------------------------------------------------------

  /**
   * The parts outside the cards as build steps ('title'): "증강 선택" with the ember slash, "BATTLE n
   * CLEAR" and the note (into titleBox, which fades in as one), then 보유 증강 보기 and 획득.
   */
  private queueTitle(battleIndex: number): void {
    const t = this.theme, col = t.colors, sp = t.space, box = this.titleBox;
    const lean = slantOffset(EMBER.h, t.shape.slantDeg);
    let barY = 0;
    this.queue.add(() => {
      const head = addText(this, t, 'heading', '증강 선택', col.text).setPosition(TITLE.x, TITLE.y);
      barY = head.y + head.height + sp[2];
      const g = this.add.graphics().fillStyle(hexToInt(col.accent)).fillPoints(vecs([
        { x: TITLE.x, y: barY + EMBER.h }, { x: TITLE.x + lean, y: barY }, { x: TITLE.x + EMBER.w + lean, y: barY }, { x: TITLE.x + EMBER.w, y: barY + EMBER.h },
      ]), true);
      box.add([head, g]);
    }, 'title');
    this.queue.add(() => box.add(addText(this, t, 'numberSmall', `BATTLE ${battleIndex} CLEAR`, col.gold).setOrigin(0, 0.5)
      .setPosition(TITLE.x + EMBER.w + lean + sp[4], barY + EMBER.h / 2)), 'title');
    this.queue.add(() => box.add(addText(this, t, 'caption', '하나를 고르면 이번 토벌이 끝날 때까지 능력치가 오릅니다', col.textDim)
      .setPosition(TITLE.x, barY + EMBER.h + sp[3])), 'title');
    this.queue.add(() => {
      this.owned = new Button(this, OWNED.x, OWNED.y, {
        label: '보유 증강 보기', variant: 'ghost', width: OWNED.w, height: OWNED.h, theme: t, onTap: () => this.showOwned(),
      }).setName('owned');
    }, 'title');
    this.queue.add(() => {
      const r = slots(t).cta;
      this.cta = new Button(this, r.x, r.y, { label: '획득', variant: 'primary', disabled: true, theme: t, onTap: () => this.take() }).setName('cta');
    }, 'title');
  }

  /**
   * One card at x; a tap selects it. Its shell (backing, edge, the tap zone) is made now; what is
   * on it — band + tags, crest, name, description, rule, stat rows — is queued as build steps of
   * the card, one text each, added to its face in that order.
   */
  private makeCard(id: string, x: number): CardView {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, sh = t.shape;
    const a = ctx.pack.augments[id];
    const rect = { x, y: CARD.y, w: CARD.w, h: CARD.h };
    // The container sits at the card's centre so the press scales from the middle.
    const box = this.add.container(x + CARD.w / 2, CARD.y + CARD.h / 2);
    const at = (px: number, py: number): { x: number; y: number } => ({ x: px - CARD.w / 2, y: py - CARD.h / 2 });
    const edge = this.add.graphics();
    const outer = tagPoints(CARD.w, CARD.h, sh.tagCut).map(p => at(p.x, p.y));
    const hit = this.add.zone(0, 0, CARD.w, CARD.h).setInteractive({ useHandCursor: true });
    hit.on('pointerup', () => this.tapCard(id));
    const backing = this.add.graphics().fillStyle(hexToInt(col.bg)).fillPoints(vecs(outer), true);
    const front = this.add.container(0, 0, [edge]);
    box.add([backing, front, hit]);
    const view: CardView = { id, box, face: front, edge, rect };
    this.paintEdge(view);
    const step = (run: () => void): void => this.queue.add(run, view);

    // The rarity band, its right end leaning like the blade, and the rarity word on it.
    const rc = rarityColor(t, a.rarity), lean = slantOffset(BAND.h, sh.slantDeg);
    const o = at(sh.edge, sh.edge);
    step(() => {
      const face = this.add.graphics();
      face.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
      face.fillStyle(hexToInt(rc)).fillPoints(vecs([
        { x: o.x + sh.tagCut, y: o.y }, { x: o.x + BAND.w, y: o.y }, { x: o.x + BAND.w - lean, y: o.y + BAND.h }, { x: o.x, y: o.y + BAND.h }, { x: o.x, y: o.y + sh.tagCut },
      ]), true);
      const ink = a.rarity === 'common' ? col.text : col.bg;
      front.add([face, addText(this, t, 'numberSmall', RARITY_LABEL[a.rarity], ink).setOrigin(0, 0.5).setPosition(o.x + sp[6], o.y + BAND.h / 2)]);
    });
    // Tag chips on the band, right-aligned; a tag the run holds shows its count with a brass edge.
    let right = o.x + BAND.w - lean - sp[3];
    for (const tag of [...a.tags].reverse()) step(() => {
      const have = this.session.rs.augments.filter(h => ctx.pack.augments[h]?.tags.includes(tag)).length;
      const label = addText(this, t, 'caption', have > 0 ? `${tagName(tag)} ${have}` : tagName(tag), have > 0 ? col.gold : col.text);
      const cw = label.width + 2 * sp[3], chH = BAND.h - 2 * sp[2];
      const cg = this.add.graphics();
      cg.fillStyle(hexToInt(col.bg), sh.scrimAlpha).fillRect(right - cw, o.y + sp[2], cw, chH);
      if (have > 0) cg.lineStyle(sh.edge, hexToInt(col.gold)).strokeRect(right - cw, o.y + sp[2], cw, chH);
      label.setOrigin(0.5).setPosition(right - cw / 2, o.y + BAND.h / 2);
      front.add([cg, label]);
      right -= cw + sp[2];
    });
    step(() => {
      const crest = this.add.graphics();
      const c0 = at(CREST.x, CREST.y), n0 = at(NAME.x, NAME.y);
      drawCrest(crest, t, c0.x, c0.y, CREST.size, rc);
      front.add([crest, addText(this, t, 'subheading', a.name, col.text).setOrigin(0.5, 0).setPosition(n0.x + NAME.w / 2, n0.y)]);
    });
    step(() => {
      const d0 = at(DESC.x, DESC.y);
      front.add(addText(this, t, 'body', a.text, col.textDim, { wrapWidth: DESC.w, align: 'center' }).setOrigin(0.5, 0).setPosition(d0.x + DESC.w / 2, d0.y));
      front.add(this.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(at(STATS.x, RULE_Y).x, at(0, RULE_Y).y, STATS.w, HAIRLINE));
    });
    (Object.entries(a.mods) as [keyof StatBlock, number][]).forEach(([k, val], i) => {
      const p = at(STATS.x, STATS.y + i * STATS.pitch + STATS.pitch / 2);
      step(() => front.add(addText(this, t, 'body', STAT_NAMES[k], col.text).setOrigin(0, 0.5).setPosition(p.x, p.y)));
      step(() => front.add(addText(this, t, 'numberStat', `${val >= 0 ? '+' : ''}${formatStat(k, val)}`, col.accent2).setOrigin(1, 0.5).setPosition(p.x + STATS.w, p.y)));
    });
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
    if (this.held) return; // not on screen yet: the battle is still the screen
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
