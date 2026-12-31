// Augment — 증강 선택 before the first battle and between battles (docs/ui/ui-direction.md §3.9; spec
// 2026-12-22-battle-break §4, §9: pick 1 of 3). Eye path: the middle card → compare left and right →
// 획득 bottom right. The cards come in the data's order (core offerAugments), never sorted by rarity.
//   title     "증강 선택" with the ember slash, which battle was just won (출격 준비 before the
//             first) and what the pick does.
//   보유 증강   a ghost top right opens the descriptions of the augments taken so far.
//   body      「누구의 몸에」 left of it (통합 할 일 12; spec 2026-12-30-augment-body-design §1): the
//             effects reach the whole party, the body change (and the 히트 it leaves, config
//             augmentHeat per augment) one companion. Before the run's first card, a button per party
//             member, the chosen one lit (at first the party's first member, core run.ts bodyOwner),
//             his 히트 under each as the run would leave it now; a tap chooses (chooseBody, saved at
//             once). From the first card on, the settled one alone, a gold tag that takes no taps,
//             with how many he holds. The note
//             under the title says which way each goes.
//   sets      bottom left, the body regions the run's augments add up to, a diamond per augment.
//   다시 뽑기   left of 획득: deals other cards, as often as the run has rerolls (config augmentRerolls).
//   over      after a won battle the screen is drawn over it (§3.9: the scrim over the battle):
//             BattleScene launches it with { over: 'Battle' } as its 승리 band starts; the screen is
//             built a frame's budget at a time while the band plays (config fxBuildBudgetMs; battle
//             feel findings P5: built in one frame it froze the battle 100-200 ms on a slow phone),
//             hidden and taking no taps, and the battle opens it (open()) when the band has passed
//             and waits paused underneath; this screen stops that battle when it leaves. Opened
//             alone (the opening pick, a dev address) it is built at once, over the run's place.
//   cards     the run's offer, 480×640 each: three at 168 · 720 · 1272, two at 444 · 996, one at
//             720 (rowXs). A card: the picture of the body part it grows with the rarity's plate, the
//             name, the description, one row per thing it changes with the amount (core effectRows,
//             up to three), and one line per body region it belongs to: how many the run would hold,
//             and the set step that switches on (gold) or comes next (dim).
//             A tap selects a card (it lifts 24 with a gold edge; the others dim to 62%); a
//             second tap on the selected card takes it, as 획득 does.
//   rhythm    the scrim fades in (panelIn), the cards deal up from below one after another (cardDeal +
//             stagger), taps are ignored until the last has landed (skipGuard at the least), timed
//             on the tweens' clock the deals run on, the taken card flies off toward the run's
//             augment row (panelOut), then the run hub.
//   sound     (통합 할 일 13 PR 3, spec rule 12; data/sounds.json sfx) each card as its deal starts
//             (augment.deal), the take (augment.take; 획득 sounds no tap of its own), and the button
//             tap (ui.tap) on a tap the screen takes: the first on a card, 다시 뽑기, a 「누구의 몸에」
//             choice of another companion, 보유 증강 보기. A tap it ignores (the cards still dealing,
//             보유 증강 open, the taken card flying off, the companion chosen already) is silent.
// The screen is never shown with nothing to pick: core onBattleEnd skips the pick when no
// augment is left (status 'battle'), and the battle goes to the run hub instead. Opened without a
// pick in progress (a dev address) it goes to the run hub.
import * as Phaser from 'phaser';
import { PACK_LIMITS } from '../core/content';
import { cueNames } from '../core/sound';
import { fatigueOf, heatLevel } from '../core/care';
import { characterName, effectRows } from '../core/labels';
import { AUGMENT_SETS, setViews, tagCount } from '../core/perks';
import { bodyOwner, chooseBody, pickAugment, rerollOffer, rerollsLeft } from '../core/run';
import { BAKE } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, rowXs, SAFE, slots, viewArea, type Rect } from '../ui/layout';
import { addStateTag, drawDiamond, HEAT_TONE } from '../ui/marks';
import type { Modal } from '../ui/Modal';
import { HAIRLINE, insetPolygon, slantOffset, tagPoints } from '../ui/shapes';
import { soundCue } from '../ui/soundCue';
import { addVeiledStage } from '../ui/stage';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { openAugmentInfo } from './augmentInfo';
import { augmentPicture, RARITY_NAMES, rarityColor } from './augmentLook';
import { BuildQueue } from './buildQueue';
import { getCtx } from './ctx';
import { publishState } from './hookState';
import { getRun, setRun, type RunSession } from './runSession';
import { uiBounds } from './uiBounds';

// §3.9 layout (world px).
const TITLE = { x: 72, y: 52 } as const;
const EMBER = { w: 56, h: 8 } as const;
const OWNED = { x: 1576, y: 64, w: 272, h: 64 } as const;
/**
 * 「누구의 몸에」: its label, then a button per companion ending at `right`, `chipW` wide at most
 * (narrower so they fit from `left`), the line under each (his 히트, or how many he holds) at `subY`.
 */
const BODY = { left: 560, right: OWNED.x - 32, y: 60, h: 56, chipW: 168, gap: 12, labelGap: 20, subY: 136 } as const;
const CARD = { y: 208, w: 480, h: 692, gap: 72 } as const;
/** The cards' cut corner. */
const CUT = 6;
/** Inside a card (from its top-left): the picture (16:9), then the words. */
const PIC_H = 268;
const NAME_Y = 306, DESC = { x: 32, y: 342, w: 416 } as const;
const RULE_Y = 442;
/** The rows of what it changes (§3.9): as many as validatePack lets an augment's stats have. */
const EFFECT_ROWS = PACK_LIMITS.augmentStats;
const EFFECTS = { x: 32, y: 450, w: 416, pitch: 42 } as const;
/** The lines of the body regions it belongs to: a card has room for two under full rows. */
const SET_LINES = { x: 14, y: 588, w: 452, h: 44, pitch: 48, max: 2 } as const;
/** The run's sets along the screen's foot. */
const SETS = { x: 72, y: 936, w: 240, h: 104, gap: 16 } as const;
/** How dark the run's place is behind the opening pick. */
const VEIL = 0.75;
/** §3.9: the selected card lifts this far; the others drop to this opacity. */
const LIFT = 24;
const DIM = 0.62;

/**
 * One card on screen: `box` moves (deal, lift, fly-off) and holds an opaque card-shaped backing
 * under `face`, which dims — so a dimmed card shows the night, never the battle under the scrim.
 */
type CardView = { id: string; box: Phaser.GameObjects.Container; face: Phaser.GameObjects.Container; edge: Phaser.GameObjects.Graphics; rect: Rect };

/**
 * One companion in 「누구의 몸에」 and the line under it: a button before the run's first card, a
 * gold tag (no taps) once that card has settled him.
 */
type BodyChip = { id: string; button: Button | null; rect: Rect; sub: string };

/** The augment pick. */
export class AugmentScene extends Phaser.Scene {
  private theme!: Theme;
  private session!: RunSession;
  private ready = false;
  private leaving = false;
  /** Taps are ignored until the cards have dealt and skipGuard has passed. */
  private armed = false;
  /**
   * The counter tween that arms the pick once the cards have dealt, while it runs (dealIn: it keeps
   * the last card's delay and length). It runs on the tweens' clock, as the deals do, not the
   * scene's: the scene clock runs ahead of the lag-smoothed tweens on slow frames (config
   * fxTweenMaxLagMs, main.ts), and a timer on it took taps and said ready before the last card had
   * started dealing, its augment.deal not yet asked.
   */
  private arming: Phaser.Tweens.Tween | null = null;
  private selected: string | null = null;
  private cards: CardView[] = [];
  private cta!: Button;
  private owned!: Button;
  private reroll: Button | null = null;
  /** 「누구의 몸에」: a button per companion before the first card, the settled one after it; none without one. */
  private bodyChips: BodyChip[] = [];
  /** The note under the title, once built (published as drawn). */
  private note: Phaser.GameObjects.Text | null = null;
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
    this.arming = null;
    this.selected = null;
    this.cards = [];
    this.modal = null;
    this.reroll = null;
    this.bodyChips = [];
    this.note = null;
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
    // The pick's effects (the deal, the take) and the tap, read again (after 끄기, when 소리 comes back).
    ctx.sound.prepare(cueNames(['augment']));

    // The scrim over the field (§3.9: the battle screen under 80% night). Opened alone, the
    // screen has no battle under it and draws the backdrop itself.
    if (!this.over) addVeiledStage(this, t, ctx.pack.runs[rs.runId].stage ?? 'gym', VEIL);
    const v = viewArea(this);
    this.scrim = this.add.graphics().fillStyle(hexToInt(col.bg), this.over ? t.shape.scrimAlpha : 0.3).fillRect(v.x, v.y, v.w, v.h);
    this.titleBox = this.add.container(0, 0);
    this.queueTitle(rs.index);
    this.dealCards();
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
    this.dealIn();
  }

  /** The cards of the run's offer, side by side, still to be built (the queue) and dealt in. */
  private dealCards(): void {
    const { offer } = this.session.rs, xs = rowXs(offer.length, CARD.w, CARD.gap, SAFE.w / 2);
    this.cards = offer.map((id, i) => this.makeCard(id, xs[i]));
  }

  /**
   * The cards deal up from below one after another, each sounding as it starts (augment.deal), after
   * it is drawn (queue.finish: drawing can take a slow phone's frame, and a sound starts at once, so
   * the other way round it would come ahead of its card); taps count from the frame the last card
   * lands, every card at rest (`arming`, on the last card's schedule by the tweens' clock), and not
   * before skipGuard has passed since the deal began.
   */
  private dealIn(): void {
    const mo = this.theme.motion, sp = this.theme.space;
    this.cards.forEach((c, i) => {
      c.box.setAlpha(0).setY(c.rect.y + c.rect.h / 2 + sp[8]);
      this.tweens.add({
        targets: c.box, alpha: 1, y: c.rect.y + c.rect.h / 2, duration: mo.cardDeal.ms, ease: mo.cardDeal.ease,
        delay: mo.panelIn.ms + i * mo.stagger.ms,
        onStart: () => {
          this.queue.finish(c);
          soundCue(this, 'augment.deal');
        },
      });
    });
    // The counter keeps the last card's own schedule (its delay, then cardDeal; longer only to see
    // skipGuard out): Phaser drops the time of the frame a tween's start delay ends in and the
    // frame its data's delay ends in, so a counter with no delay, as long as the whole deal, ended a
    // frame before the last card on 25-33 ms frames, and a tap in that frame (killTweensOf) left
    // the card short of rest. Added after the cards' tweens, it runs after the last card's in the
    // frame that one lands, and no earlier card lands after it while a frame moves the tweens less
    // than a stagger (lag smoothing caps it near config fxTweenMaxLagMs). A scene that leaves
    // destroys it with its tweens (no callback); a new deal comes only once armed.
    const last = mo.panelIn.ms + (this.cards.length - 1) * mo.stagger.ms;
    this.arming?.stop();
    this.arming = this.tweens.addCounter({
      from: 0, to: 1, delay: last, duration: Math.max(mo.cardDeal.ms, mo.skipGuard.ms - last),
      onComplete: () => {
        this.arming = null;
        this.queue.finish();
        this.armed = true;
        this.ready = true;
        this.publish();
      },
    });
  }

  // --- building ------------------------------------------------------------------------------

  /**
   * The parts outside the cards as build steps ('title'): "증강 선택" with the ember slash, which
   * battle was won and the note (into titleBox, which fades in as one), the run's sets, then
   * 보유 증강 보기, 다시 뽑기 and 획득.
   */
  private queueTitle(battleIndex: number): void {
    const t = this.theme, col = t.colors, sp = t.space, box = this.titleBox, ctx = getCtx(this);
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
    this.queue.add(() => box.add(addText(this, t, 'caption', battleIndex === 0 ? '출격 준비' : `${battleIndex}번째 전투 승리`, col.gold).setOrigin(0, 0.5)
      .setPosition(TITLE.x + EMBER.w + lean + sp[4], barY + EMBER.h / 2)), 'title');
    this.queue.add(() => box.add(this.note = addText(this, t, 'caption', this.noteText(), col.textDim)
      .setPosition(TITLE.x, barY + EMBER.h + sp[3])), 'title');
    this.queue.add(() => this.makeBody(), 'title');
    this.queue.add(() => {
      // The run's sets: the region's name over a diamond per augment its last step asks for.
      const g = this.add.graphics(), views = setViews(this.session.rs.augments, ctx.pack);
      box.add(g);
      views.forEach((v, i) => {
        const x = SETS.x + i * (SETS.w + SETS.gap), on = v.steps.filter(s => s.on), top = v.steps[v.steps.length - 1]?.at ?? 0;
        g.fillStyle(hexToInt(col.bg), 0.7).fillRect(x, SETS.y, SETS.w, SETS.h).fillStyle(hexToInt(on.length ? col.gold : col.panelEdge)).fillRect(x, SETS.y, 4, SETS.h);
        const name = addText(this, t, 'labelSmall', v.name, on.length ? col.text : col.textDim).setOrigin(0, 0.5).setPosition(x + sp[5], SETS.y + 32);
        for (let k = 0; k < top; k++) drawDiamond(g, t, x + SETS.w - sp[5] - (top - 1 - k) * 28, SETS.y + 32, 10, k < v.have ? col.gold : col.panelEdge, k < v.have);
        const step = on[on.length - 1] ?? v.steps[0], words = addText(this, t, 'caption', '', on.length ? col.gold : col.textDim).setOrigin(0, 0.5).setPosition(x + sp[5], SETS.y + 74);
        fitText(words, step?.text ?? '', { w: SETS.w - 2 * sp[4], h: 50 }, 0.8);
        box.add([name, words]);
      });
    }, 'title');
    this.queue.add(() => {
      // Its tap is sounded by showOwned, only when the list opens.
      this.owned = new Button(this, OWNED.x, OWNED.y, {
        label: '보유 증강 보기', variant: 'ghost', width: OWNED.w, height: OWNED.h, theme: t, cue: null, onTap: () => this.showOwned(),
      }).setName('owned');
    }, 'title');
    if (rerollsLeft(this.session.rs, ctx.tuning) > 0) this.queue.add(() => {
      const r = slots(t).ctaSecondary, left = rerollsLeft(this.session.rs, ctx.tuning);
      this.reroll = new Button(this, r.x, r.y, { label: `다시 뽑기 ${left}`, variant: 'secondary', theme: t, cue: null, onTap: () => this.dealAgain() }).setName('reroll');
    }, 'title');
    this.queue.add(() => {
      const r = slots(t).cta;
      // 획득 sounds the take (take()), not a tap as well.
      this.cta = new Button(this, r.x, r.y, { label: '획득', variant: 'primary', disabled: true, theme: t, cue: null, onTap: () => this.take() }).setName('cta');
    }, 'title');
  }

  /**
   * The note under the title: what a card does and for how long, and (once the run has a body
   * companion, bodyOwner) that its effects reach everyone and its body change, with the 히트 it leaves
   * (config augmentHeat), the chosen companion.
   */
  private noteText(): string {
    const ctx = getCtx(this), rs = this.session.rs, who = bodyOwner(rs);
    if (who === null) return '하나를 고르면 이번 토벌이 끝날 때까지 이어집니다';
    const to = rs.augments.length > 0 ? characterName(ctx.pack, who) : '고른 동료';
    const heat = ctx.tuning.augmentHeat > 0 ? ` · 증강마다 히트 +${ctx.tuning.augmentHeat}` : '';
    return `효과는 모두에게, 몸 변화는 ${to}에게${heat}`;
  }

  /**
   * 「누구의 몸에」 (a build step of the title group): the label, then before the run's first card a
   * button per party member, the chosen one lit and his 히트 under each as it would stand if the run
   * ended now (the save's, plus what the run has left so far, up to overheatAt), the tone of its
   * level; from the first card on the settled companion alone, as a gold tag that takes no taps,
   * with how many augments he holds.
   * Nothing for a run with no body companion (bodyOwner null).
   */
  private makeBody(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, rs = this.session.rs, who = bodyOwner(rs);
    if (who === null) return;
    const locked = rs.augments.length > 0, chars = locked ? [who] : rs.party, n = chars.length;
    const label = addText(this, t, 'labelSmall', '누구의 몸에', col.text).setOrigin(1, 0.5);
    const w = Math.min(BODY.chipW, Math.floor((BODY.right - BODY.left - label.width - BODY.labelGap - (n - 1) * BODY.gap) / n));
    const x0 = BODY.right - n * w - (n - 1) * BODY.gap;
    this.titleBox.add(label.setPosition(x0 - BODY.labelGap, BODY.y + BODY.h / 2));
    chars.forEach((id, i) => {
      const x = x0 + i * (w + BODY.gap), rect = { x, y: BODY.y, w, h: BODY.h };
      let sub: string, tone: string, button: Button | null = null;
      if (locked) {
        this.titleBox.add(addStateTag(this, t, rect, characterName(ctx.pack, id), col.gold).setName(`body-${id}`));
        sub = `지금까지 ${rs.augments.length}개`;
        tone = col.textDim;
      } else {
        button = new Button(this, x, BODY.y, {
          label: characterName(ctx.pack, id), variant: 'secondary', width: w, height: BODY.h, theme: t, cue: null, onTap: () => this.pickBody(id),
        }).setName(`body-${id}`).setSelected(id === who);
        const now = Math.min(ctx.tuning.overheatAt, fatigueOf(ctx.progress, id) + (rs.fatigue?.[id] ?? 0));
        sub = `히트 ${now}`;
        tone = col[HEAT_TONE[heatLevel({ ...ctx.progress, fatigue: { ...ctx.progress.fatigue, [id]: now } }, id, ctx.tuning)]];
      }
      this.titleBox.add(addText(this, t, 'caption', sub, tone).setOrigin(0.5).setPosition(x + w / 2, BODY.subY));
      this.bodyChips.push({ id, button, rect, sub });
    });
  }

  /**
   * One card at x; a tap selects it. Its shell (backing, edge, the tap zone) is made now; what is
   * on it — picture and rarity, name, description, the rows of what it changes, the regions — is
   * queued as build steps of the card, added to its face in that order.
   */
  private makeCard(id: string, x: number): CardView {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, sh = t.shape;
    const a = ctx.pack.augments[id];
    const rect = { x, y: CARD.y, w: CARD.w, h: CARD.h };
    // The container sits at the card's centre so the press scales from the middle.
    const box = this.add.container(x + CARD.w / 2, CARD.y + CARD.h / 2);
    const at = (px: number, py: number): { x: number; y: number } => ({ x: px - CARD.w / 2, y: py - CARD.h / 2 });
    const edge = this.add.graphics();
    const outer = tagPoints(CARD.w, CARD.h, CUT).map(p => at(p.x, p.y));
    const hit = this.add.zone(0, 0, CARD.w, CARD.h).setInteractive({ useHandCursor: true });
    hit.on('pointerup', () => this.tapCard(id));
    const backing = this.add.graphics().fillStyle(hexToInt(col.bg)).fillPoints(vecs(outer), true);
    const front = this.add.container(0, 0, [edge]);
    box.add([backing, front, hit]);
    const view: CardView = { id, box, face: front, edge, rect };
    this.paintEdge(view);
    const step = (run: () => void): void => this.queue.add(run, view);
    const rc = rarityColor(t, a.rarity), e = sh.edge * 2, o = at(e, e), w = CARD.w - 2 * e;

    // The picture on the card's face, its cut corner and foot in the rarity's colour.
    step(() => {
      const face = this.add.graphics().fillStyle(hexToInt(mix(col.panel, rc, 0.07))).fillPoints(vecs(insetPolygon(outer, e)), true);
      front.add([face, this.add.image(o.x, o.y, augmentPicture(this, t, a, w, PIC_H - e)).setOrigin(0).setScale(1 / BAKE)]);
    });
    step(() => {
      const word = addText(this, t, 'labelSmall', RARITY_NAMES[a.rarity], a.rarity === 'common' ? col.text : col.bg).setOrigin(0.5);
      const pw = word.width + 2 * sp[5], ph = 44, lean = slantOffset(ph, sh.slantDeg), g = this.add.graphics(), c0 = at(0, 0), foot = at(0, PIC_H);
      g.fillStyle(hexToInt(rc)).fillPoints(vecs([c0, { x: c0.x + CUT + 5, y: c0.y }, { x: c0.x, y: c0.y + CUT + 5 }]), true).fillRect(foot.x, foot.y - 2, CARD.w, 4)
        .fillPoints(vecs([{ x: o.x + w - pw + lean, y: o.y }, { x: o.x + w, y: o.y }, { x: o.x + w, y: o.y + ph }, { x: o.x + w - pw, y: o.y + ph }]), true);
      front.add([g, word.setPosition(o.x + w - pw / 2 + lean / 2, o.y + ph / 2)]);
      this.paintEdge(view);
    });
    step(() => {
      const name = addText(this, t, 'subheading', '', col.paper).setOrigin(0, 0.5).setPosition(at(DESC.x, 0).x, at(0, NAME_Y).y);
      fitText(name, a.name, { w: DESC.w, h: 56 }, 0.7);
      front.add(name);
    });
    step(() => {
      const text = addText(this, t, 'body', a.text, col.textDim, { wrapWidth: DESC.w, align: 'left' }).setOrigin(0, 0).setPosition(at(DESC.x, 0).x, at(0, DESC.y).y);
      front.add([text, this.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(at(EFFECTS.x, 0).x, at(0, RULE_Y).y, EFFECTS.w, HAIRLINE)]);
    });
    effectRows(a).slice(0, EFFECT_ROWS).forEach((r, i) => {
      const p = at(EFFECTS.x, EFFECTS.y + i * EFFECTS.pitch + EFFECTS.pitch / 2);
      step(() => front.add(this.add.graphics().fillStyle(hexToInt(col.ice), 0.1).fillRoundedRect(p.x - 10, p.y - 19, EFFECTS.w + 20, 38, 4)));
      step(() => front.add(addText(this, t, 'body', r.label, col.text).setOrigin(0, 0.5).setPosition(p.x, p.y)));
      step(() => front.add(addText(this, t, 'cue', r.value, col.ice).setOrigin(1, 0.5).setPosition(p.x + EFFECTS.w, p.y)));
    });
    // The regions it belongs to, at the card's foot.
    const sets = AUGMENT_SETS.filter(s => a.tags.includes(s.tag)).slice(0, SET_LINES.max);
    sets.forEach((s, i) => step(() => {
      const have = tagCount(this.session.rs.augments, s.tag, ctx.pack) + 1, on = s.steps.find(x => x.at === have), next = on ?? s.steps.find(x => x.at > have);
      const y = SET_LINES.y + (SET_LINES.max - sets.length + i) * SET_LINES.pitch, p = at(SET_LINES.x, y), g = this.add.graphics(), cy = p.y + SET_LINES.h / 2;
      g.fillStyle(hexToInt(on ? col.gold : col.bg), on ? 1 : 0.55).fillPoints(vecs(tagPoints(SET_LINES.w, SET_LINES.h, 10).map(q => ({ x: q.x + p.x, y: q.y + p.y }))), true);
      const ink = on ? col.bg : col.textDim, name = addText(this, t, 'caption', `${s.name} ${have}`, on ? col.bg : col.text).setOrigin(0, 0.5).setPosition(p.x + sp[4], cy);
      const words = addText(this, t, 'caption', '', ink).setOrigin(1, 0.5).setPosition(p.x + SET_LINES.w - sp[4], cy);
      fitText(words, !next ? '모두 켜짐' : on ? next.text : `${next.at}개면 ${next.text}`, { w: SET_LINES.w - 3 * sp[4] - name.width, h: 34 }, 0.7);
      front.add([g, name, words]);
    }));
    return view;
  }

  /** A card's edge: gold when selected, else its rarity's colour. */
  private paintEdge(c: CardView): void {
    const t = this.theme, on = this.selected === c.id, a = getCtx(this).pack.augments[c.id];
    const outer = tagPoints(CARD.w, CARD.h, CUT).map(p => ({ x: p.x - CARD.w / 2, y: p.y - CARD.h / 2 }));
    c.edge.clear();
    if (on) c.edge.fillStyle(hexToInt(t.colors.gold), 0.3).fillPoints(vecs(insetPolygon(outer, -8)), true);
    c.edge.fillStyle(hexToInt(on ? t.colors.gold : rarityColor(t, a.rarity))).fillPoints(vecs(outer), true);
  }

  // --- actions -------------------------------------------------------------------------------

  /**
   * First tap selects (lift + gold edge, the rest dim) and sounds the tap; a tap on the selected
   * card takes it. One before the cards have dealt, while leaving or under 보유 증강 does nothing.
   */
  private tapCard(id: string): void {
    if (!this.armed || this.leaving || this.modal) return;
    if (this.selected === id) return this.take();
    soundCue(this, 'ui.tap');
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

  /**
   * A companion's button in 「누구의 몸에」: before the first card he takes the body change (core
   * chooseBody, saved at once), and the button sounds its tap (silent when nothing changed: before
   * the cards have dealt, or the one chosen already, by a tap or lit as the party's first member).
   * The lit first member is not written: the first card settles bodyOf from bodyOwner (pickAugment).
   */
  private pickBody(id: string): void {
    if (!this.armed || this.leaving || this.modal || bodyOwner(this.session.rs) === id) return;
    const rs = chooseBody(this.session.rs, id);
    if (rs === this.session.rs) return;
    soundCue(this, 'ui.tap');
    this.session = { ...this.session, rs };
    setRun(this, this.session);
    for (const c of this.bodyChips) c.button?.setSelected(c.id === id);
    this.publish();
  }

  /**
   * 다시 뽑기: the cards drop away and others are dealt (core rerollOffer), while the run has rerolls;
   * the button sounds its tap only then (not before the cards have dealt).
   */
  private dealAgain(): void {
    const ctx = getCtx(this);
    if (!this.armed || this.leaving || this.modal || rerollsLeft(this.session.rs, ctx.tuning) === 0) return;
    soundCue(this, 'ui.tap');
    this.armed = false;
    this.ready = false;
    this.selected = null;
    this.cta.setDisabled(true);
    this.session = { ...this.session, rs: rerollOffer(this.session.rs, ctx.pack, ctx.rng, ctx.tuning) };
    setRun(this, this.session);
    this.reroll?.destroy();
    this.reroll = null;
    const left = rerollsLeft(this.session.rs, ctx.tuning), r = slots(this.theme).ctaSecondary;
    if (left > 0) this.reroll = new Button(this, r.x, r.y, { label: `다시 뽑기 ${left}`, variant: 'secondary', theme: this.theme, cue: null, onTap: () => this.dealAgain() }).setName('reroll');
    const old = this.cards, m = this.theme.motion;
    this.cards = [];
    old.forEach((c, i) => {
      this.tweens.killTweensOf([c.box, c.face]);
      this.tweens.add({ targets: c.box, y: c.rect.y + c.rect.h, alpha: 0, angle: (i - (old.length - 1) / 2) * 6, duration: m.panelOut.ms, ease: m.panelOut.ease, delay: i * m.staggerTight.ms, onComplete: () => c.box.destroy() });
    });
    this.dealCards();
    this.dealIn();
    this.publish();
  }

  /**
   * 획득 (or a second tap on the selected card): core pickAugment, its sound (augment.take), the
   * card flies off toward the run's augment row, then the run hub.
   */
  private take(): void {
    if (!this.armed || this.leaving || this.modal || !this.selected) return;
    soundCue(this, 'augment.take');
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

  /**
   * 보유 증강 보기: the descriptions of the augments taken so far (also while the cards still deal),
   * with the button's tap; nothing, silently, while the screen leaves or the list is open.
   */
  private showOwned(): void {
    if (this.leaving || this.modal) return;
    soundCue(this, 'ui.tap');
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
        x: c.rect.x + EFFECTS.x, y: c.rect.y + EFFECTS.y, w: EFFECTS.w,
        h: Math.min(EFFECT_ROWS, effectRows(getCtx(this).pack.augments[c.id]).length) * EFFECTS.pitch,
      })),
      reroll: this.reroll ? { ...btn(this.reroll), left: rerollsLeft(rs, getCtx(this).tuning) } : null,
      over: this.over,
      cta: btn(this.cta),
      ownedButton: btn(this.owned),
      note: this.note?.text ?? null,
      modal: this.modal ? 'owned' : null,
      body: this.bodyChips.length === 0 ? null : {
        chars: this.bodyChips.map(c => c.id),
        chosen: bodyOwner(rs),
        locked: rs.augments.length > 0,
        chips: this.bodyChips.map(c => c.rect),
        subs: this.bodyChips.map(c => c.sub),
        // Drawn as the chosen one: a button's gold edge, or the settled one's gold tag.
        lit: this.bodyChips.map(c => c.button?.selected ?? true),
      },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
