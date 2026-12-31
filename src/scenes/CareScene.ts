import { openRoster, rosterOpen } from './RosterPicker';
// Care — 케어 (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §3). The dormitory's
// care room: pick a member, then a care action, and he answers. Behind it the lounge, or the seen CG
// the album's 배경으로 picked while 공공장소 가리기 is off (scenes/stageBackdrop.ts).
//   top band  back plate, title, the 케어 기회 left (diamonds and "n / careMax") and the menu plate.
//   members   the roster down the left (400 x 132 cards): face, name, 호감도, a 히트 bar (the gauge
//             Progress.fatigue, coloured by his state, core/care.ts heatLevel and ui/marks.ts HEAT_TONE
//             as in the lobby: accent2 안정, accent 달아오름, danger 과열), and
//             a blood 과열 tag on the overheated (or what keeps his care closed). A tap selects.
//   standing  the selected member in the middle, cut by the screen's bottom edge.
//   status    top right: name, his state (안정 / 달아오름 / 과열; tuning heatWarm), 호감도, 히트 / overheatAt with its
//             bar (in his state's colour, as on his card), and his next 결속 장면 (core/bond.ts nextBond, 통합 할 일 5): its title, a bar of
//             how far along he is over every condition (not affection alone, critique 새4), and up to
//             two unmet conditions; 지금 볼 수 있어요 with 지금 보기 (bond-play) when it can be played and
//             he is not overheated (과열 진정으로 볼 수 있어요 while he is); 다음 결속 준비 중 when none
//             is left. When a care action opens one of his scenes, the block flashes and a pop says
//             so (never a popup: play goes on).
//   actions   the care actions of data/care_actions.json (applyCare): each one spends a 케어 기회 and
//             adds affection; 함께 훈련 also raises 히트, and none lowers it; closed with no chance
//             left, while his chapter care node is locked (careLock), or while he is overheated.
//   과열 진정  for an overheated member the actions give way to a note and the primary 과열 진정
//             (calmOverheat, no chance spent: his 히트 is released to 0): when a new adult scene of his is unlocked (bondScene;
//             a season scene only while its event is open, at ctx.clock.now()) it plays and the
//             story comes back here; otherwise, when he has seen one (core/bond.ts replayable), a
//             popup asks how (calmChoice.ts: 다시 보기, 빨리 보기, 스킵하기, all the same release); with
//             none seen, the calm is saved at once and his calm_<char> line is shown; his 히트 goes
//             to 0 and the affection rises.
//   answer    after an action his reaction (care_<action>_<char>) types out in the dialogue window
//             over a dim; a tap finishes it, the next closes it. The gain pops off the readouts.
//             Reactions and calm lines keep away from the lines this device showed lately
//             (lineRecall.ts freshPoolLine, critique 28).
//   안내      (spec 2026-12-26-chapter-advance-design §5, critique 55) the first visit once the
//             care guide is due (core/careLead.ts careGuideDue: config careLead's condition, 「첫
//             과열」, holds, this device has not seen it and guides are on): the battle's guide card
//             (GuideCard) with 태호's line (guide_care) and the rule line (careCardRule, from
//             data/care_actions.json), lighting the care actions and 과열 진정 (shown for the card's
//             while, off unless he is overheated); closing it stores the care guide as seen
//             (seenGuides.ts), and 안내 끄기 stores every guide.
// A button's tap the room refuses (blocked(): not yet uncovered, leaving, an answer, the menu, the
// 과열 진정 choice or the guide up or still closing) does nothing and sounds no tap. 뒤로 is the
// exception: it leaves, with its tap, while blocked too; only a tap once the room is leaving is silent.
import * as Phaser from 'phaser';
import { bondsOpened, nextBond, replayable, type BondGoal } from '../core/bond';
import { BOND_TEXT, bondMissing } from '../core/bondView';
import { CARE_ACTIONS, HEAT_WORDS, applyCare, bondScene, calmOverheat, careLock, fatigueOf, heatLevel, isOverheated, type CareAction } from '../core/care';
import { CARE_GUIDE, CARE_GUIDE_POOL, careCardRule, careGuideDue } from '../core/careLead';
import { castOf } from '../core/content';
import { josa, signed } from '../core/format';
import { characterName, formatCondition } from '../core/labels';
import { pickLine, poolId } from '../core/lines';
import { keepQuotesWhole, personalizeLine } from '../core/text';
import type { ScriptLine } from '../core/types';
import { faceArt, portraitKey, textureResolver } from '../ui/art';
import { addCoverArt } from '../ui/artImage';
import { addFigure } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { DialogueBox } from '../ui/DialogueBox';
import { centerCamera, slots, viewArea, type Rect } from '../ui/layout';
import { HEAT_TONE, drawBar, drawDiamond } from '../ui/marks';
import { Panel } from '../ui/Panel';
import { soundCue } from '../ui/soundCue';
import { addVeiledStage } from '../ui/stage';
import { dressStage, stageView } from './stageBackdrop';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { showToast, toastLines } from '../ui/Toast';
import { wipeIn, wipeTo } from '../ui/wipe';
import { CalmChoice, type CalmPick } from './calmChoice';
import { commitProgress, getCtx, statsOf, type GameCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { GameMenu } from './GameMenu';
import { GuideCard, type GuideView } from './GuideCard';
import { publishState } from './hookState';
import { freshPoolLine } from './lineRecall';
import { EVERY_GUIDE, guidesOn, seenGuides, seenGuidesNow } from './seenGuides';
import { uiBounds } from './uiBounds';

/** What starts the care room: the member to select first (the lobby's featured one). */
export type CareData = { char?: string };

/** The care guide card (spec 2026-12-26-chapter-advance-design §5): its name over it, and its draw order (over all). */
const GUIDE = { title: '케어', depth: 70 } as const;
/** The care room's own place behind it (협회 숙소 라운지). */
const CARE_PLACE = 'dorm';

// Layout (world px).
const BACK = { x: 72, y: 16 } as const;
const TITLE = { x: 184, cy: 48 } as const;
const CHANCES = { right: 1752, cy: 48 } as const;
const LIST = { x: 38, y: 120, w: 378, h: 132, gap: 16, face: 94 } as const;
const STANDING = { cx: 834, top: 12, w: 1040 } as const;
const STATUS = { x: 1272, y: 120, w: 576, h: 344 } as const;
const ACTION = { x: 1272, y: 488, w: 576, h: 100, pitch: 112 } as const;
/**
 * The status panel's rows (panel px from its top): the centres of 호감도, 히트 and the bond block's
 * title row, the rule over that block, the top of its first condition line, and 지금 보기's top.
 */
const ROWS = { affection: 112, fatigue: 156, rule: 188, bond: 214, lines: 240, play: 236 } as const;
/** Where the status bars start, right of the numbers' left edge. */
const BAR_X = 168;
/** 지금 보기's width. */
const PLAY_W = 200;
/** Draw order: the reaction's dim and window over everything but the menu; the bond block's flash shines through the dim. */
const DEPTH = { dim: 50, flash: 55, box: 60 } as const;

/**
 * A care action's caption under its button, and its answer when no line pool has one: what it
 * does, then what it adds (호감도, and 히트 for 함께 훈련). The 히트 is the one applyCare adds: a
 * negative `fatigue` in the data is not applied (no care lowers 히트), so it is not promised either.
 * @example actionLine(CARE_ACTIONS[3]) // '훈련을 같이 뛴다  ·  호감도 +4  히트 +10'
 */
function actionLine(a: CareAction): string {
  const heat = Math.max(0, a.fatigue);
  return `${a.text}  ·  호감도 ${signed(a.affection)}${heat !== 0 ? `  히트 ${signed(heat)}` : ''}`;
}

type Card = { panel: Panel; content: Phaser.GameObjects.Container; id: string };

/** The care room. */
export class CareScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private selected = '';
  private cards: Card[] = [];
  private standing!: Phaser.GameObjects.Container;
  /** The room's backdrop: a seen CG's copy stands in it when the album picked one (stageBackdrop.ts). */
  private backdrop!: Phaser.GameObjects.Image;
  private standingArt: string | null = null;
  private status!: {
    name: Phaser.GameObjects.Text; affection: Phaser.GameObjects.Text; fatigue: Phaser.GameObjects.Text; state: Phaser.GameObjects.Text;
    bars: Phaser.GameObjects.Graphics;
    /** The bond block: the goal's title, its met / total, its unmet conditions or 지금 볼 수 있어요, 지금 보기, and the flash. */
    bondTitle: Phaser.GameObjects.Text; bondCount: Phaser.GameObjects.Text; bondLines: Phaser.GameObjects.Text[];
    play: Button; flash: Phaser.GameObjects.Graphics;
  };
  /** The selected member's next 결속 장면 as last painted (null: none left), and the conditions the block lists. */
  private goal: BondGoal | null = null;
  private missing: string[] = [];
  /** The scenes the last care action opened for him (the flash and the pop), and how many flashes played. */
  private opened: string[] = [];
  private flashes = 0;
  /** The 과열 진정 choice while it is open. */
  private calmChoice: CalmChoice | null = null;
  private chances!: { marks: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text };
  private actions = new Map<string, Button>();
  /** Each action's caption as last painted (its text and gains, or the condition it waits on). */
  private captions = new Map<string, string>();
  private note!: Phaser.GameObjects.Text;
  /** The night behind the actions and the note: a greyed button or bare words over the room are hard to read. */
  private backing!: Phaser.GameObjects.Graphics;
  private calm!: Button;
  private back!: Button;
  private menu!: Button;
  private gameMenu: GameMenu | null = null;
  private dim!: Phaser.GameObjects.Graphics;
  private dimZone!: Phaser.GameObjects.Zone;
  private box!: DialogueBox;
  /** The answer on screen, or null when none is up. */
  private answer: ScriptLine | null = null;
  /** Draws for the answers: care lines are not game rules, so Math.random is fine here. */
  private readonly rng = (): number => Math.random();
  /** The care guide card (built hidden each visit), and what it shows while it is up (null: down). */
  private guideCard!: GuideCard;
  private guide: Pick<GuideView, 'speaker' | 'line' | 'rule'> | null = null;
  /** Counts the visits (create calls), so a seen-guides read that comes after the room was left or built again does nothing. */
  private visit = 0;

  constructor() { super('Care'); }

  create(data?: CareData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors;
    screenMusic(this, 'care');
    this.ready = false;
    this.leaving = false;
    this.cards = [];
    this.actions = new Map();
    this.captions = new Map();
    this.gameMenu = null;
    this.answer = null;
    this.goal = null;
    this.missing = [];
    this.opened = [];
    this.flashes = 0;
    this.calmChoice = null;
    this.guide = null;
    this.input.enabled = true;
    const visit = ++this.visit;
    const roster = this.roster(ctx);
    this.selected = data?.char && roster.includes(data.char) ? data.char : roster[0] ?? '';
    centerCamera(this);
    // The room, or the seen CG the album's 배경으로 picked once its copy is ready (stageBackdrop.ts).
    this.backdrop = addVeiledStage(this, t, CARE_PLACE, 0.15);
    dressStage(this, this.backdrop, CARE_PLACE, () => this.publish());

    this.standing = this.add.container(STANDING.cx, 1080);
    this.makeTopBand(ctx);
    roster.slice(0, 5).forEach((id, i) => this.cards.push(this.makeCard(id, i)));
    // 전체 명단: false (nothing, no tap sound) while the room refuses taps or the list is up already.
    new Button(this, LIST.x, 878, {
      variant: 'secondary', width: LIST.w, height: 92, theme: t, label: '전체 명단  +',
      onTap: () => {
        if (this.blocked() || rosterOpen(this)) return false;
        openRoster(this, roster, this.selected, id => this.select(id, true));
        return true;
      },
    });
    this.makeStatus();
    this.backing = this.add.graphics();
    CARE_ACTIONS.forEach((a, i) => {
      const b = new Button(this, ACTION.x, ACTION.y + i * ACTION.pitch, {
        label: a.label, variant: 'secondary', width: ACTION.w, height: ACTION.h, caption: ' ', theme: t, onTap: () => this.act(a.id),
      }).setName(`care-${a.id}`);
      this.actions.set(a.id, b);
    });
    this.note = addText(this, t, 'body', '', col.text, { wrapWidth: ACTION.w - 2 * t.space[5] }).setPosition(ACTION.x + t.space[5], ACTION.y);
    const cta = slots(t).cta;
    this.calm = new Button(this, cta.x, cta.y, { label: '과열 진정', variant: 'primary', theme: t, onTap: () => this.calmDown() }).setName('calm');

    // The answer: a dim over the room and the dialogue window; any tap goes to the window.
    this.dim = this.add.graphics().setDepth(DEPTH.dim).setVisible(false);
    this.dimZone = this.add.zone(0, 0, 1, 1).setOrigin(0).setDepth(DEPTH.dim).setInteractive();
    this.dimZone.input!.enabled = false;
    this.dimZone.on('pointerdown', () => this.box.advance());
    const fit = (): void => {
      const v = viewArea(this);
      this.dim.clear().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha / 2).fillRect(v.x, v.y, v.w, v.h);
      this.dimZone.setPosition(v.x, v.y).setSize(v.w, v.h);
    };
    fit();
    this.scale.on('resize', fit);
    this.events.once('shutdown', () => this.scale.off('resize', fit));
    this.box = new DialogueBox(this, t, { tuning: ctx.tuning, controls: false, onNext: () => this.closeAnswer() }).setDepth(DEPTH.box).setVisible(false);
    this.guideCard = new GuideCard(this, t, textureResolver(this.textures), GUIDE.depth);

    this.select(this.selected, false);
    wipeIn(this, t, () => { this.ready = true; this.teach(visit); this.publish(); });
    let complete = false;
    const watch = (): void => { if (this.answer && this.box.complete !== complete) { complete = this.box.complete; this.publish(); } };
    this.events.on('update', watch);
    this.events.once('shutdown', () => this.events.off('update', watch));
    this.publish();
  }

  // --- drawing -------------------------------------------------------------------------------

  private roster(ctx: GameCtx = getCtx(this)): string[] {
    return ctx.progress.roster.filter(id => id in ctx.pack.characters);
  }

  private makeTopBand(ctx: GameCtx): void {
    const t = this.theme, col = t.colors;
    this.back = new Button(this, BACK.x, BACK.y, { label: '뒤로', variant: 'plate', icon: 'back', theme: t, onTap: () => this.go('Lobby') }).setName('back');
    addText(this, t, 'subheading', '케어', col.text).setOrigin(0, 0.5).setPosition(TITLE.x, TITLE.cy);
    const text = addText(this, t, 'numberStat', '', col.text).setOrigin(1, 0.5).setPosition(CHANCES.right, CHANCES.cy);
    const marks = this.add.graphics();
    this.chances = { marks, text };
    const m = slots(t).menu;
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, theme: t, onTap: () => this.openMenu(),
    }).setName('menu');
    void ctx;
  }

  /** A member card: face, name, 호감도, 히트 bar and tag (painted by paintCard); a tap the room takes selects him and sounds the button tap. */
  private makeCard(id: string, i: number): Card {
    const t = this.theme;
    const panel = new Panel(this, LIST.x, LIST.y + i * (LIST.h + LIST.gap), LIST.w, LIST.h, { variant: 'default', theme: t });
    const content = this.add.container(0, 0);
    panel.add(content);
    const hit = this.add.zone(0, 0, LIST.w, LIST.h).setOrigin(0).setInteractive({ useHandCursor: true });
    hit.on('pointerup', () => {
      if (this.blocked()) return;
      this.select(id, true);
      soundCue(this, 'ui.tap');
    });
    panel.add(hit);
    return { panel, content, id };
  }

  private paintCard(c: Card, ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, p = ctx.progress;
    c.content.removeAll(true);
    c.panel.setSelected(c.id === this.selected);
    const face = faceArt(textureResolver(this.textures), c.id);
    const well = { x: sp[4], y: (LIST.h - LIST.face) / 2, w: LIST.face, h: LIST.face };
    const g = this.add.graphics().fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.12))).fillRect(well.x, well.y, well.w, well.h);
    c.content.add(g);
    if (face) c.content.add(addCoverArt(this, face, well));
    else c.content.add(addFigure(this, t, c.id, well.x, well.y, well.w, well.h));
    const x = well.x + well.w + sp[4];
    const name = addText(this, t, 'label', characterName(ctx.pack, c.id), col.text).setPosition(x, well.y);
    const aff = addText(this, t, 'caption', `호감도 ${p.affection[c.id] ?? 0}`, col.gold).setOrigin(1, 0).setPosition(LIST.w - sp[4], well.y + 4);
    const max = ctx.tuning.overheatAt, f = fatigueOf(p, c.id), level = heatLevel(p, c.id, ctx.tuning), hot = level === 'over';
    const bar = this.add.graphics();
    const barR = { x, y: well.y + well.h - sp[5], w: LIST.w - x - sp[4] - 64, h: sp[2] };
    drawBar(bar, t, barR, f / max, col[HEAT_TONE[level]]);
    const num = addText(this, t, 'numberSmall', `${f}`, hot ? col.danger : col.textDim).setOrigin(1, 0.5).setPosition(LIST.w - sp[4], barR.y + barR.h / 2);
    const label = addText(this, t, 'caption', hot ? '과열' : '히트', hot ? col.danger : col.textDim).setPosition(x, barR.y - sp[2] - t.text.caption.size);
    c.content.add([name, aff, bar, num, label]);
  }

  private makeStatus(): void {
    const t = this.theme, col = t.colors, sp = t.space, r = STATUS;
    const panel = new Panel(this, r.x, r.y, r.w, r.h, { variant: 'default', theme: t });
    const c = panel.content();
    const name = addText(this, t, 'subheading', '', col.text).setPosition(c.x, c.y);
    const state = addText(this, t, 'caption', '', col.textDim).setOrigin(1, 0).setPosition(c.x + c.w, c.y + sp[2]);
    const la = addText(this, t, 'caption', '호감도', col.gold).setOrigin(0, 0.5).setPosition(c.x, ROWS.affection);
    const affection = addText(this, t, 'numberStat', '', col.text).setOrigin(0, 0.5).setPosition(c.x + 96, ROWS.affection);
    const lf = addText(this, t, 'caption', '히트', col.textDim).setOrigin(0, 0.5).setPosition(c.x, ROWS.fatigue);
    const fatigue = addText(this, t, 'numberStat', '', col.text).setOrigin(0, 0.5).setPosition(c.x + 96, ROWS.fatigue);
    const bars = this.add.graphics();
    // The bond block under a rule: the next 결속 장면's title, its bar and met / total, then its unmet
    // conditions (or 지금 볼 수 있어요 beside 지금 보기).
    const flash = this.add.graphics().setDepth(DEPTH.flash).setAlpha(0);
    const bondTitle = addText(this, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(c.x, ROWS.bond);
    const bondCount = addText(this, t, 'numberSmall', '', col.textDim).setOrigin(1, 0.5).setPosition(c.x + c.w, ROWS.bond);
    const lineH = Math.round(t.text.caption.size * t.text.caption.lineHeight);
    const bondLines = [0, 1].map(i => addText(this, t, 'caption', '', col.textDim).setPosition(c.x, ROWS.lines + i * lineH));
    const play = new Button(this, c.x + c.w - PLAY_W, ROWS.play, {
      label: '지금 보기', variant: 'secondary', width: PLAY_W, height: t.sizes.touchMin, theme: t, onTap: () => this.playBond(),
    }).setName('bond-play');
    panel.add([name, state, la, affection, lf, fatigue, bars, bondTitle, bondCount, ...bondLines, play]);
    this.status = { name, affection, fatigue, state, bars, bondTitle, bondCount, bondLines, play, flash };
  }

  // --- state ---------------------------------------------------------------------------------

  /** Selects a member: his standing slides in and every readout follows. */
  private select(id: string, animate: boolean): void {
    this.selected = id;
    if (id && this.cards.length === 5 && !this.cards.some(c => c.id === id)) {
      this.cards.pop()!.panel.destroy();
      this.cards.push(this.makeCard(id, 4));
    }
    this.dressStanding(animate);
    this.refresh();
    this.publish();
  }

  private dressStanding(animate: boolean): void {
    const t = this.theme, col = t.colors, sp = t.space;
    this.tweens.killTweensOf(this.standing);
    this.standing.removeAll(true);
    this.standingArt = this.selected ? textureResolver(this.textures)('care_' + this.selected) ?? textureResolver(this.textures)(portraitKey(this.selected)) : null;
    if (this.standingArt) {
      const img = this.add.image(0, STANDING.top - 1080, this.standingArt).setOrigin(0.5, 0);
      if (img.width > img.height) {
        img.setPosition(960 - STANDING.cx, -1080).setScale(Math.max(2400 / img.width, 1080 / img.height));
      } else img.setScale(STANDING.w / img.width);
      this.standing.add(img);
    } else if (this.selected) {
      const g = addFigure(this, t, this.selected, -STANDING.w / 2, STANDING.top - 1080, STANDING.w, 1080 - STANDING.top);
      this.standing.add(g);
    }
    if (animate) {
      this.standing.setAlpha(0).setX(STANDING.cx - sp[5]);
      this.tweens.add({ targets: this.standing, alpha: 1, x: STANDING.cx, duration: t.motion.panelIn.ms, ease: t.motion.panelIn.ease });
    }
  }

  /** Re-reads progress into the cards, the status panel, the chances and the actions. */
  private refresh(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, p = ctx.progress, id = this.selected;
    for (const c of this.cards) this.paintCard(c, ctx);
    // 케어 기회: one diamond a chance, filled while left.
    const g = this.chances.marks.clear(), r = sp[2] + 2;
    this.chances.text.setText(`${p.careLeft} / ${ctx.tuning.careMax}`);
    const x0 = this.chances.text.x - this.chances.text.width - sp[4] - ctx.tuning.careMax * (2 * r + sp[2]);
    for (let i = 0; i < ctx.tuning.careMax; i++) drawDiamond(g, t, x0 + r + i * (2 * r + sp[2]), CHANCES.cy, r, i < p.careLeft ? col.gold : col.panelEdge, i < p.careLeft);
    if (!id) return;

    const s = this.status, max = ctx.tuning.overheatAt, f = fatigueOf(p, id), level = heatLevel(p, id, ctx.tuning), hot = level === 'over';
    s.name.setText(characterName(ctx.pack, id));
    const tone = HEAT_TONE[level];
    s.state.setText(HEAT_WORDS[level]).setColor(col[tone]);
    s.affection.setText(String(p.affection[id] ?? 0));
    s.fatigue.setText(`${f} / ${max}`).setColor(hot ? col.danger : col.text);
    // Both bars start after the wider number (64 / 100) and end at the panel's right edge.
    const bx = s.fatigue.x + BAR_X, right = s.bondCount.x;
    s.bars.clear();
    // His 히트 bar takes his state's colour, as his member card's bar does.
    drawBar(s.bars, t, { x: bx, y: s.fatigue.y - sp[1], w: right - bx, h: sp[2] }, f / max, col[tone]);
    this.paintBond(ctx, id, hot, bx);

    // Actions, or the 과열 note and 과열 진정.
    const lock = careLock(ctx.pack, p, statsOf(ctx), id);
    for (const a of CARE_ACTIONS) {
      const b = this.actions.get(a.id)!;
      const caption = lock ? formatCondition(lock) : actionLine(a);
      this.captions.set(a.id, caption);
      b.setVisible(!hot).setCaption(caption);
      b.setDisabled(hot || lock !== null || p.careLeft < 1);
    }
    const noChance = !hot && lock === null && p.careLeft < 1;
    this.note.setText(hot
      ? `${josa(characterName(ctx.pack, id), '은는')} 과열 상태입니다. 진정시키기 전에는 출격할 수 없습니다.\n과열 진정은 케어 기회를 쓰지 않습니다.`
      : noChance ? '케어 기회를 다 썼습니다. 토벌을 다녀오면 다시 채워집니다(소탕 제외).' : '')
      .setY((hot ? ACTION.y : ACTION.y + CARE_ACTIONS.length * ACTION.pitch) + sp[4]);
    this.backing.clear().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha);
    if (!hot) CARE_ACTIONS.forEach((_, i) => this.backing.fillRect(ACTION.x, ACTION.y + i * ACTION.pitch, ACTION.w, ACTION.h));
    if (this.note.text) this.backing.fillRect(ACTION.x, this.note.y - sp[4], ACTION.w, this.note.height + 2 * sp[4]);
    this.calm.setVisible(hot).setDisabled(!hot);
  }

  /**
   * His next 결속 장면 in the status panel (core/bond.ts nextBond over every condition): its title, a
   * bar filled to how far along he is, met / total, then his first unmet conditions (bondView.ts
   * bondMissing), or 지금 볼 수 있어요 with 지금 보기 while he is not overheated, or 다음 결속 준비 중
   * over an empty bar when none is left. The bar starts where the 히트 bar does (`bx`).
   */
  private paintBond(ctx: GameCtx, id: string, hot: boolean, bx: number): void {
    const t = this.theme, col = t.colors, sp = t.space, s = this.status;
    // Overheated, the block names the scene 과열 진정 will play: with the calm's affection counted
    // (calmDown picks with it), one that opens then goes before the goal of now.
    const now = ctx.clock.now(), calmed = hot ? nextBond(ctx.pack, calmOverheat(ctx.progress, id, ctx.tuning), statsOf(ctx), id, now) : null;
    const goal = this.goal = calmed?.ready ? calmed : nextBond(ctx.pack, ctx.progress, statsOf(ctx), id, now);
    this.missing = goal === null || goal.ready ? [] : bondMissing(ctx.pack, goal);
    const room = bx - sp[4] - s.bondTitle.x;
    s.bondTitle.setColor(goal === null ? col.textDim : col.text);
    fitText(s.bondTitle, goal === null ? BOND_TEXT.none : goal.title, { w: room, h: s.bondTitle.height }, 1);
    s.bondCount.setText(goal !== null && goal.total > 0 ? `${goal.met}/${goal.total}` : '');
    const end = s.bondCount.x - (s.bondCount.text ? s.bondCount.width + sp[4] : 0);
    const ready = goal?.ready === true;
    // The rule over the block, then its bar: full and green when it can be played, empty when none is left.
    const c = { x: s.bondTitle.x, w: s.bondCount.x - s.bondTitle.x };
    s.bars.fillStyle(hexToInt(col.text), t.shape.frameLineAlpha).fillRect(c.x, ROWS.rule, c.w, 1);
    drawBar(s.bars, t, { x: bx, y: ROWS.bond - sp[1], w: end - bx, h: sp[2] }, goal === null ? 0 : goal.ratio, ready ? col.accent2 : col.gold);
    const lines = ready ? [hot ? BOND_TEXT.calmReady : BOND_TEXT.ready] : this.missing;
    s.bondLines.forEach((l, i) => {
      l.setColor(ready ? col.accent2 : col.textDim);
      if (ready && i === 0) l.setY(ROWS.play + (t.sizes.touchMin - l.height) / 2);
      else l.setY(ROWS.lines + i * Math.round(t.text.caption.size * t.text.caption.lineHeight));
      fitText(l, lines[i] ?? '', { w: ready && !hot ? c.w - PLAY_W - sp[4] : c.w, h: l.height }, 1);
    });
    s.play.setVisible(ready && !hot).setDisabled(!ready || hot);
    // The flash sits over the block, in world px (it shines through the answer's dim).
    s.flash.clear().fillStyle(hexToInt(col.accent2), t.shape.bondFlashAlpha)
      .fillRoundedRect(STATUS.x + sp[4], STATUS.y + ROWS.rule + sp[1], STATUS.w - 2 * sp[4], STATUS.h - ROWS.rule - sp[4], t.radius);
  }

  private blocked(): boolean {
    return !this.ready || this.leaving || this.answer !== null || this.gameMenu !== null || this.calmChoice !== null || this.guide !== null;
  }

  // --- the care guide ------------------------------------------------------------------------

  /**
   * As the room is ready on visit `visit`: the care guide card, when guides are on and it is due
   * (showGuide; the seen guides are read first the first time a launch asks; a read that comes
   * after the room was left does nothing).
   */
  private teach(visit: number): void {
    if (!guidesOn()) return;
    const now = seenGuidesNow(this);
    if (now) this.showGuide(now);
    else void seenGuides(this).then(seen => { if (this.visit === visit && this.ready && !this.leaving) this.showGuide(seen); });
  }

  /**
   * Opens the care guide card while it is due (core/careLead.ts careGuideDue: before 「첫 과열」
   * the room neither teaches nor stores it, so the lobby's call still comes after): a line of
   * guide_care (who says it: his face and name; none with an empty pool, the rule alone), the rule
   * line from the care actions (careCardRule: only the calm sentence while he is overheated, none
   * of it his line says already), and the actions (while they show) and 과열 진정 lit; 과열 진정
   * shows for the card's while, off unless he is overheated. Closing it stores the care guide as
   * seen; 안내 끄기 stores every guide, as it does in battle.
   */
  private showGuide(seen: { ids(): readonly string[]; add(...ids: string[]): void }): void {
    if (this.guide || !this.selected) return;
    const ctx = getCtx(this);
    if (!careGuideDue(ctx.tuning.careLead, ctx.progress, statsOf(ctx), seen.ids(), guidesOn())) return;
    const raw = pickLine(ctx.pack, CARE_GUIDE_POOL.room, this.rng);
    const who = raw?.speaker ? castOf(ctx.pack)[raw.speaker] : undefined;
    const speaker = who && Object.hasOwn(ctx.pack.characters, who) ? { id: who, name: characterName(ctx.pack, who) } : null;
    const line = raw ? personalizeLine(raw, { name: ctx.progress.playerName, title: ctx.playerTitle }).text : '';
    const hot = isOverheated(ctx.progress, this.selected, ctx.tuning);
    const guide = this.guide = { speaker, line, rule: careCardRule(CARE_ACTIONS, { overheated: hot, said: line }) };
    this.calm.setVisible(true);
    // One lit place: the actions' column (while they show) and 과열 진정 under it, as one box.
    const calm = this.calm.bounds();
    const column = !hot && CARE_ACTIONS.length > 0 ? { x: ACTION.x, y: ACTION.y, w: ACTION.w, h: (CARE_ACTIONS.length - 1) * ACTION.pitch + ACTION.h } : calm;
    const x = Math.min(column.x, calm.x), y = Math.min(column.y, calm.y);
    const focus: Rect[] = [{ x, y, w: Math.max(column.x + column.w, calm.x + calm.w) - x, h: Math.max(column.y + column.h, calm.y + calm.h) - y }];
    // A name in 「…」 (「과열 진정」) is never split by the card's word wrap.
    this.guideCard.show({ title: GUIDE.title, speaker, line: keepQuotesWhole(line), rule: keepQuotesWhole(guide.rule), focus }, () => {
      seen.add(CARE_GUIDE);
      this.guide = null;
      if (this.leaving) return;
      this.refresh();
      this.publish();
    }, () => seen.add(...EVERY_GUIDE));
    this.publish();
  }

  // --- actions -------------------------------------------------------------------------------

  /**
   * A care action on the selected member: saved, the answer types out, the gains pop. False when
   * the room refuses the tap or the care cannot be given (applyCare's error): nothing happens, and
   * the action sounds no tap.
   */
  private act(actionId: string): boolean {
    if (this.blocked()) return false;
    const ctx = getCtx(this), id = this.selected;
    const r = applyCare(ctx.progress, id, actionId, ctx.tuning);
    if ('error' in r) return false;
    void commitProgress(this, r.progress);
    // A scene of his this action opened: the bond block flashes and a pop says so (bond.ts bondsOpened).
    this.opened = bondsOpened(ctx.pack, ctx.progress, getCtx(this).progress, ctx.clock.now(), id).map(e => e.id);
    this.refresh();
    this.pop(`호감도 +${r.action.affection}`);
    if (this.opened.length > 0) this.celebrate();
    const line = freshPoolLine(this, ctx.pack, poolId.care(actionId, id), this.rng) ?? { text: `${r.action.label} — ${actionLine(r.action)}` };
    this.showAnswer(line);
    return true;
  }

  /** A scene just opened: the bond block flashes (rewardReveal) and a pop says so, over the answer; neither takes a tap. */
  private celebrate(): void {
    const t = this.theme, m = t.motion.rewardReveal, f = this.status.flash;
    this.flashes++;
    this.tweens.killTweensOf(f);
    f.setAlpha(0);
    this.tweens.add({ targets: f, alpha: 1, duration: m.ms, ease: m.ease, yoyo: true, hold: t.motion.panelIn.ms });
    this.tweens.add({ targets: this.status.bondTitle, scale: t.shape.bondPulseScale, duration: m.ms / 2, ease: m.ease, yoyo: true });
    // Over the standing, between the roster and the status column: nothing there takes a tap.
    const left = LIST.x + LIST.w;
    showToast(this, t, [{ text: BOND_TEXT.opened }], getCtx(this).tuning.eventToastMs, {
      cx: STANDING.cx, within: { x: left, w: STATUS.x - left }, top: STATUS.y,
    });
  }

  /**
   * 지금 보기: his next 결속 장면, now open and unseen, plays, and the story comes back here (no calm).
   * False when the room refuses the tap, he is overheated or no scene is ready (nothing happens,
   * no tap sound).
   */
  private playBond(): boolean {
    if (this.blocked()) return false;
    const ctx = getCtx(this), id = this.selected;
    if (isOverheated(ctx.progress, id, ctx.tuning)) return false;
    const goal = nextBond(ctx.pack, ctx.progress, statsOf(ctx), id, ctx.clock.now());
    if (!goal?.ready) return false;
    return this.go('Story', { sceneId: goal.sceneId, from: 'Care', char: id });
  }

  /**
   * 과열 진정: with a new scene of his, that scene plays and the calm is saved at its end (StoryScene
   * `calm`; leaving it midway saves nothing); else, when he has seen one, the choice asks how
   * (다시 보기, 빨리 보기, 스킵하기); else the calm is saved at once and his calm line shows. False
   * when the room refuses the tap or he is not overheated (nothing happens, no tap sound).
   */
  private calmDown(): boolean {
    if (this.blocked()) return false;
    const ctx = getCtx(this), id = this.selected;
    if (!isOverheated(ctx.progress, id, ctx.tuning)) return false;
    const next = calmOverheat(ctx.progress, id, ctx.tuning);
    // The scene is picked with the calm's affection counted; the calm itself is saved when the
    // scene is seen to its end (StoryScene `calm`), so leaving it midway leaves him overheated.
    const scene = bondScene(ctx.pack, next, statsOf(ctx), id, ctx.clock.now());
    if (scene) return this.go('Story', { sceneId: scene.id, from: 'Care', char: id, calm: id });
    const seen = replayable(ctx.pack, ctx.progress, id);
    if (seen.length > 0) {
      this.calmChoice = new CalmChoice(this, this.theme, ctx.pack, {
        scenes: seen, affection: ctx.tuning.overheatAffection,
        onPick: pick => this.calmPicked(id, pick),
        onChange: () => this.publish(),
        onClose: () => { this.calmChoice = null; this.publish(); },
      });
      this.publish();
      return true;
    }
    this.calmNow(id);
    return true;
  }

  /**
   * The choice's pick: 다시 보기 and 빨리 보기 play the scene again with the calm saved at its end (as a
   * new scene's would be; a replay records nothing else), 스킵하기 calms him at once.
   */
  private calmPicked(id: string, pick: CalmPick): void {
    if (pick.kind === 'skip') {
      this.calmChoice?.close();
      this.calmChoice = null;
      this.calmNow(id);
      return;
    }
    this.go('Story', { sceneId: pick.sceneId, from: 'Care', char: id, calm: id, ...(pick.kind === 'fast' ? { fast: true } : {}) });
  }

  /** The calm saved at once: 히트 released to 0 and the calm's affection, and his calm line. */
  private calmNow(id: string): void {
    const ctx = getCtx(this);
    if (!isOverheated(ctx.progress, id, ctx.tuning)) return;
    void commitProgress(this, calmOverheat(ctx.progress, id, ctx.tuning));
    this.refresh();
    this.pop(`호감도 +${ctx.tuning.overheatAffection}`);
    this.showAnswer(freshPoolLine(this, ctx.pack, poolId.calm(id), this.rng) ?? { text: '달아오른 열을 끝까지 풀어 주자, 거칠던 숨이 천천히 가라앉았다.' });
  }

  private showAnswer(raw: ScriptLine): void {
    const ctx = getCtx(this);
    this.answer = personalizeLine(raw, { name: ctx.progress.playerName, title: ctx.playerTitle });
    this.dim.setVisible(true);
    this.dimZone.input!.enabled = true;
    this.box.setTuning(ctx.tuning).setVisible(true).show(this.answer);
    this.publish();
  }

  private closeAnswer(): void {
    if (!this.answer) return;
    this.answer = null;
    this.dim.setVisible(false);
    this.dimZone.input!.enabled = false;
    this.box.setVisible(false);
    this.publish();
  }

  /** The gain rising off the status panel. */
  private pop(text: string): void {
    const t = this.theme, m = t.motion.damagePop, a = this.status.affection;
    const pop = addText(this, t, 'numberStat', text, t.colors.accent2).setOrigin(0, 1).setPosition(STATUS.x + 300, STATUS.y + a.y).setDepth(DEPTH.dim - 1);
    this.tweens.add({ targets: pop, y: pop.y - t.space[7], alpha: 0, duration: m.ms, ease: m.ease, onComplete: () => pop.destroy() });
  }

  /** The menu popup; false when the room refuses the tap (nothing happens, the 메뉴 plate sounds no tap). */
  private openMenu(): boolean {
    if (this.blocked()) return false;
    this.gameMenu = new GameMenu(this, this.theme, {
      onSettings: () => { this.box.setTuning(getCtx(this).tuning); dressStage(this, this.backdrop, CARE_PLACE, () => this.publish()); },
      onChange: () => this.publish(),
      onClose: () => { this.gameMenu = null; this.publish(); },
    });
    this.publish();
    return true;
  }

  /** Leaves for `key`; false when the room is leaving already (nothing happens, no tap sound). */
  private go(key: 'Lobby' | 'Story', data?: object): boolean {
    if (this.leaving) return false;
    this.leaving = true;
    this.gameMenu?.close();
    this.publish();
    wipeTo(this, this.theme, key, data);
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const ctx = getCtx(this), p = ctx.progress;
    const btn = (b: Button): { rect: Rect; enabled: boolean; visible: boolean } => ({ rect: b.bounds(), enabled: !b.disabled, visible: b.visible });
    publishState(this, 'care', {
      ready: this.ready && !this.leaving,
      backdrop: stageView(this, this.backdrop),
      selected: this.selected,
      art: this.standingArt,
      careLeft: p.careLeft,
      heatState: this.selected ? this.status.state.text : '',
      heatTone: this.selected ? HEAT_TONE[heatLevel(p, this.selected, ctx.tuning)] : '',
      members: this.cards.map(c => ({
        id: c.id, rect: { x: LIST.x, y: c.panel.y, w: LIST.w, h: LIST.h }, fatigue: fatigueOf(p, c.id),
        overheated: isOverheated(p, c.id, ctx.tuning), affection: p.affection[c.id] ?? 0,
        tone: HEAT_TONE[heatLevel(p, c.id, ctx.tuning)],
      })),
      actions: Object.fromEntries([...this.actions].map(([k, b]) => [k, { ...btn(b), caption: this.captions.get(k) ?? '' }])),
      calm: btn(this.calm),
      calmChoice: this.calmChoice ? this.calmChoice.view() : null,
      bond: this.goal ? {
        sceneId: this.goal.sceneId, title: this.goal.title, ready: this.goal.ready, met: this.goal.met, total: this.goal.total,
        ratio: this.goal.ratio, missing: [...this.missing],
      } : null,
      play: btn(this.status.play),
      opened: [...this.opened],
      flashes: this.flashes,
      toast: toastLines(this),
      note: this.note.text,
      answer: this.answer ? { speaker: this.answer.speaker ?? null, text: this.answer.text, complete: this.box.complete, dialogue: this.box.bounds() } : null,
      back: btn(this.back),
      menu: btn(this.menu),
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
      guide: this.guide && this.guideCard.rect ? {
        title: GUIDE.title, speaker: this.guide.speaker?.id ?? null, line: this.guide.line, rule: this.guide.rule,
        rect: { ...this.guideCard.rect }, off: this.guideCard.offRect, lit: this.guideCard.lit.map(r => ({ ...r })),
      } : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
