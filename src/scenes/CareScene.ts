import { openRoster } from './RosterPicker';
// Care — 케어 (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §3). The dormitory's
// care room: pick a member, then a care action, and he answers.
//   top band  back plate, title, the 케어 기회 left (diamonds and "n / careMax") and the menu plate.
//   members   the roster down the left (400 x 132 cards): face, name, 호감도, a 피로도 bar, and a
//             blood 과열 tag on the overheated (or what keeps his care closed). A tap selects.
//   standing  the selected member in the middle, cut by the screen's bottom edge.
//   status    top right: name, 호감도 with the bar to the next scene's threshold, 피로도 / overheatAt
//             with its bar, and his state (양호 / 피곤함 / 과열).
//   actions   the care actions of data/care_actions.json (applyCare): each one spends a 케어 기회,
//             adds affection and moves 피로도; closed with no chance left, while his chapter care node
//             is locked (careLock), or while he is overheated.
//   과열 진정  for an overheated member the actions give way to a note and the primary 과열 진정
//             (calmOverheat, no chance spent): when a new adult scene of his is unlocked (bondScene;
//             a season scene only while its event is open, at ctx.clock.now()) it plays and the
//             story comes back here; otherwise the scene is passed, his calm_<char>
//             line is shown and only the affection rises.
//   answer    after an action his reaction (care_<action>_<char>) types out in the dialogue window
//             over a dim; a tap finishes it, the next closes it. The gain pops off the readouts.
import * as Phaser from 'phaser';
import { CARE_ACTIONS, applyCare, bondScene, calmOverheat, careLock, fatigueOf, isOverheated } from '../core/care';
import { nextAffectionGoal } from '../core/gallery';
import { characterName, formatCondition } from '../core/labels';
import { pickLine, poolId } from '../core/lines';
import { personalizeLine } from '../core/text';
import type { ScriptLine } from '../core/types';
import { faceArt, portraitKey, textureResolver } from '../ui/art';
import { addCoverArt } from '../ui/artImage';
import { addFigure } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { DialogueBox } from '../ui/DialogueBox';
import { centerCamera, slots, viewArea, type Rect } from '../ui/layout';
import { drawBar, drawDiamond } from '../ui/marks';
import { Panel } from '../ui/Panel';
import { addVeiledStage } from '../ui/stage';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, getCtx, statsOf, type GameCtx } from './ctx';
import { GameMenu } from './GameMenu';
import { publishState } from './hookState';
import { uiBounds } from './uiBounds';

/** What starts the care room: the member to select first (the lobby's featured one). */
export type CareData = { char?: string };

// Layout (world px).
const BACK = { x: 72, y: 16 } as const;
const TITLE = { x: 184, cy: 48 } as const;
const CHANCES = { right: 1752, cy: 48 } as const;
const LIST = { x: 38, y: 120, w: 378, h: 132, gap: 16, face: 94 } as const;
const STANDING = { cx: 834, top: 12, w: 1040 } as const;
const STATUS = { x: 1272, y: 120, w: 576, h: 268 } as const;
const ACTION = { x: 1272, y: 412, w: 576, h: 104, pitch: 120 } as const;
/** Where the status bars start, right of the numbers' left edge. */
const BAR_X = 168;
/** Draw order: the reaction's dim and window over everything but the menu. */
const DEPTH = { dim: 50, box: 60 } as const;
/** 피로도 at or above this share of overheatAt reads 피곤함. */
const TIRED = 0.6;

type Card = { panel: Panel; content: Phaser.GameObjects.Container; id: string };

/** The care room. */
export class CareScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private selected = '';
  private cards: Card[] = [];
  private standing!: Phaser.GameObjects.Container;
  private standingArt: string | null = null;
  private status!: { name: Phaser.GameObjects.Text; affection: Phaser.GameObjects.Text; affectionGoal: Phaser.GameObjects.Text; fatigue: Phaser.GameObjects.Text; state: Phaser.GameObjects.Text; bars: Phaser.GameObjects.Graphics };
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

  constructor() { super('Care'); }

  create(data?: CareData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors;
    this.ready = false;
    this.leaving = false;
    this.cards = [];
    this.actions = new Map();
    this.captions = new Map();
    this.gameMenu = null;
    this.answer = null;
    this.input.enabled = true;
    const roster = this.roster(ctx);
    this.selected = data?.char && roster.includes(data.char) ? data.char : roster[0] ?? '';
    centerCamera(this);
    addVeiledStage(this, t, 'dorm', 0.15);

    this.standing = this.add.container(STANDING.cx, 1080);
    this.makeTopBand(ctx);
    roster.slice(0, 5).forEach((id, i) => this.cards.push(this.makeCard(id, i)));
    new Button(this, LIST.x, 878, {
      variant: 'secondary', width: LIST.w, height: 92, theme: t, label: '전체 명단  +',
      onTap: () => { if (!this.blocked()) openRoster(this, roster, this.selected, id => this.select(id, true)); },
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

    this.select(this.selected, false);
    wipeIn(this, t, () => { this.ready = true; this.publish(); });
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

  /** A member card: face, name, 호감도, 피로도 bar and tag (painted by paintCard). */
  private makeCard(id: string, i: number): Card {
    const t = this.theme;
    const panel = new Panel(this, LIST.x, LIST.y + i * (LIST.h + LIST.gap), LIST.w, LIST.h, { variant: 'default', theme: t });
    const content = this.add.container(0, 0);
    panel.add(content);
    const hit = this.add.zone(0, 0, LIST.w, LIST.h).setOrigin(0).setInteractive({ useHandCursor: true });
    hit.on('pointerup', () => { if (!this.blocked()) this.select(id, true); });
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
    const max = ctx.tuning.overheatAt, f = fatigueOf(p, c.id), hot = isOverheated(p, c.id, ctx.tuning);
    const bar = this.add.graphics();
    const barR = { x, y: well.y + well.h - sp[5], w: LIST.w - x - sp[4] - 64, h: sp[2] };
    drawBar(bar, t, barR, f / max, hot ? col.danger : f / max >= TIRED ? col.accent : col.accent2);
    const num = addText(this, t, 'numberSmall', `${f}`, hot ? col.danger : col.textDim).setOrigin(1, 0.5).setPosition(LIST.w - sp[4], barR.y + barR.h / 2);
    const label = addText(this, t, 'caption', hot ? '과열' : '피로도', hot ? col.danger : col.textDim).setPosition(x, barR.y - sp[2] - t.text.caption.size);
    c.content.add([name, aff, bar, num, label]);
  }

  private makeStatus(): void {
    const t = this.theme, col = t.colors, sp = t.space, r = STATUS;
    const panel = new Panel(this, r.x, r.y, r.w, r.h, { variant: 'default', theme: t });
    const c = panel.content();
    const name = addText(this, t, 'subheading', '', col.text).setPosition(c.x, c.y);
    const state = addText(this, t, 'caption', '', col.textDim).setOrigin(1, 0).setPosition(c.x + c.w, c.y + sp[2]);
    const rowA = c.y + 96, rowF = rowA + 72;
    const la = addText(this, t, 'caption', '호감도', col.gold).setOrigin(0, 0.5).setPosition(c.x, rowA);
    const affection = addText(this, t, 'numberStat', '', col.text).setOrigin(0, 0.5).setPosition(c.x + 96, rowA);
    const affectionGoal = addText(this, t, 'numberSmall', '', col.textDim).setOrigin(1, 0.5).setPosition(c.x + c.w, rowA);
    const lf = addText(this, t, 'caption', '피로도', col.textDim).setOrigin(0, 0.5).setPosition(c.x, rowF);
    const fatigue = addText(this, t, 'numberStat', '', col.text).setOrigin(0, 0.5).setPosition(c.x + 96, rowF);
    const bars = this.add.graphics();
    panel.add([name, state, la, affection, affectionGoal, lf, fatigue, bars]);
    this.status = { name, affection, affectionGoal, fatigue, state, bars };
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

    const s = this.status, max = ctx.tuning.overheatAt, f = fatigueOf(p, id), hot = isOverheated(p, id, ctx.tuning);
    s.name.setText(characterName(ctx.pack, id));
    s.state.setText(hot ? '과열' : f >= max * TIRED ? '피곤함' : '양호').setColor(hot ? col.danger : f >= max * TIRED ? col.accent : col.accent2);
    const have = p.affection[id] ?? 0, goal = nextAffectionGoal(ctx.pack, p, id, ctx.clock.now());
    s.affection.setText(String(have));
    // The next affection one of his scenes asks for (gallery.ts nextAffectionGoal): not always his next
    // scene, since a stage may ask none (태호 1단계 opens on 「첫 과열」), so it reads 목표, not 다음 장면.
    s.affectionGoal.setText(goal === null ? '' : `목표 ${goal}`);
    s.fatigue.setText(`${f} / ${max}`).setColor(hot ? col.danger : col.text);
    // Both bars start after the wider number (64 / 100) and end at the panel's right edge; the
    // affection bar stops short of "목표 n" (the next affection a scene of his asks for).
    const bx = s.fatigue.x + BAR_X, right = s.affectionGoal.x;
    const goalW = goal === null ? 0 : s.affectionGoal.width + sp[4];
    s.bars.clear();
    drawBar(s.bars, t, { x: bx, y: s.affection.y - sp[1], w: right - goalW - bx, h: sp[2] }, goal === null ? 1 : have / goal, col.gold);
    drawBar(s.bars, t, { x: bx, y: s.fatigue.y - sp[1], w: right - bx, h: sp[2] }, f / max, hot ? col.danger : col.accent);

    // Actions, or the 과열 note and 과열 진정.
    const lock = careLock(ctx.pack, p, statsOf(ctx), id);
    for (const a of CARE_ACTIONS) {
      const b = this.actions.get(a.id)!;
      const sign = (n: number): string => (n >= 0 ? `+${n}` : `−${-n}`);
      const caption = lock ? formatCondition(lock) : `${a.text}  ·  호감도 ${sign(a.affection)}  피로 ${sign(a.fatigue)}`;
      this.captions.set(a.id, caption);
      b.setVisible(!hot).setCaption(caption);
      b.setDisabled(hot || lock !== null || p.careLeft < 1);
    }
    const noChance = !hot && lock === null && p.careLeft < 1;
    this.note.setText(hot
      ? `${characterName(ctx.pack, id)}은(는) 과열 상태입니다. 진정시키기 전에는 출격할 수 없습니다.\n과열 진정은 케어 기회를 쓰지 않습니다.`
      : noChance ? '케어 기회를 다 썼습니다. 토벌을 다녀오면 다시 채워집니다.' : '')
      .setY((hot ? ACTION.y : ACTION.y + CARE_ACTIONS.length * ACTION.pitch) + sp[4]);
    this.backing.clear().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha);
    if (!hot) CARE_ACTIONS.forEach((_, i) => this.backing.fillRect(ACTION.x, ACTION.y + i * ACTION.pitch, ACTION.w, ACTION.h));
    if (this.note.text) this.backing.fillRect(ACTION.x, this.note.y - sp[4], ACTION.w, this.note.height + 2 * sp[4]);
    this.calm.setVisible(hot).setDisabled(!hot);
  }

  private blocked(): boolean {
    return !this.ready || this.leaving || this.answer !== null || this.gameMenu !== null;
  }

  // --- actions -------------------------------------------------------------------------------

  /** A care action on the selected member: saved, the answer types out, the gains pop. */
  private act(actionId: string): void {
    if (this.blocked()) return;
    const ctx = getCtx(this), id = this.selected;
    const r = applyCare(ctx.progress, id, actionId, ctx.tuning);
    if ('error' in r) return;
    void commitProgress(this, r.progress);
    this.refresh();
    this.pop(`호감도 +${r.action.affection}`);
    const line = pickLine(ctx.pack, poolId.care(actionId, id), this.rng) ?? { text: `${r.action.label} — ${r.action.text}` };
    this.showAnswer(line);
  }

  /**
   * 과열 진정: with a new scene of his, that scene plays and the calm is saved at its end (StoryScene
   * `calm`; leaving it midway saves nothing); otherwise the calm is saved at once and his calm line shows.
   */
  private calmDown(): void {
    if (this.blocked()) return;
    const ctx = getCtx(this), id = this.selected;
    if (!isOverheated(ctx.progress, id, ctx.tuning)) return;
    const next = calmOverheat(ctx.progress, id, ctx.tuning);
    // The scene is picked with the calm's affection counted; the calm itself is saved when the
    // scene is seen to its end (StoryScene `calm`), so leaving it midway leaves him overheated.
    const scene = bondScene(ctx.pack, next, statsOf(ctx), id, ctx.clock.now());
    if (scene) {
      this.go('Story', { sceneId: scene.id, from: 'Care', char: id, calm: id });
      return;
    }
    void commitProgress(this, next);
    this.refresh();
    this.pop(`호감도 +${ctx.tuning.overheatAffection}`);
    this.showAnswer(pickLine(ctx.pack, poolId.calm(id), this.rng) ?? { text: '밤새 곁을 지켰다. 열이 천천히 가라앉았다.' });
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

  private openMenu(): void {
    if (this.blocked()) return;
    this.gameMenu = new GameMenu(this, this.theme, { onSettings: () => this.box.setTuning(getCtx(this).tuning), onChange: () => this.publish(), onClose: () => { this.gameMenu = null; this.publish(); } });
    this.publish();
  }

  private go(key: 'Lobby' | 'Story', data?: object): void {
    if (this.leaving) return;
    this.leaving = true;
    this.gameMenu?.close();
    this.publish();
    wipeTo(this, this.theme, key, data);
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const ctx = getCtx(this), p = ctx.progress;
    const btn = (b: Button): { rect: Rect; enabled: boolean; visible: boolean } => ({ rect: b.bounds(), enabled: !b.disabled, visible: b.visible });
    publishState(this, 'care', {
      ready: this.ready && !this.leaving,
      selected: this.selected,
      art: this.standingArt,
      careLeft: p.careLeft,
      members: this.cards.map(c => ({
        id: c.id, rect: { x: LIST.x, y: c.panel.y, w: LIST.w, h: LIST.h }, fatigue: fatigueOf(p, c.id),
        overheated: isOverheated(p, c.id, ctx.tuning), affection: p.affection[c.id] ?? 0,
      })),
      actions: Object.fromEntries([...this.actions].map(([k, b]) => [k, { ...btn(b), caption: this.captions.get(k) ?? '' }])),
      calm: btn(this.calm),
      note: this.note.text,
      answer: this.answer ? { speaker: this.answer.speaker ?? null, text: this.answer.text, complete: this.box.complete, dialogue: this.box.bounds() } : null,
      back: btn(this.back),
      menu: btn(this.menu),
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
