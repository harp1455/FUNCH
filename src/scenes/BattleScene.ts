// Battle — the turn-based fight (docs/ui/ui-direction.md §3.8; spec §5). Eye path: the enemy
// intent badges top right (this turn's threat) → the dashed targeting lines down to the ally they
// aim at → the skill board bottom right → a tap on an enemy (the target). The turn order runs
// along the top left; the meta controls (speed, AUTO, pause) sit together top right.
//   units     allies in the A1..A5 slots (A1 nearest the enemies), enemies in E1..E3 (one enemy
//             stands in the boss slot E2; two in E1 and E3). Placeholder silhouettes until the art.
//   intents   every living enemy's next action from core intentView: a sword and the predicted
//             damage, a shield and "방어", or a cross and "회복", on a plate over its head, with a
//             dashed `danger` line and a diamond sight to the ally it will hit.
//   turns     an ally's turn waits for the player (AUTO off): tap a skill, then (for a one-target
//             skill) the enemy or ally it is for; tapping the armed skill again disarms it. Enemy
//             turns, and every turn with AUTO on, play by core autoAct after config battleTurnGapMs.
//   rhythm    the actor lunges (config fxLungePx, motion panelIn), the hit lands: hit-stop
//             (motion hitStop), a light camera shake, sparks and the number popups (battleFx),
//             the bars move; then it steps back (motion panelOut), and the next actor's chip comes
//             forward in the order strip (motion panelIn). When the turn passes to the other side
//             the 12° 턴 전환 띠 crosses the field first — 적의 차례, or 아군의 차례 when it comes
//             back (the fight opens on the player's side, so an enemy moving first gets 적의 차례
//             right after 전투 개시). 2× divides every battle effect time by config
//             battleFastScale; button presses keep their pace (§3.8).
//   pause     the pause plate holds the fight at the next action (the one under way finishes) and
//             greys the field until it is pressed again; the augment descriptions hold it too. While
//             held, the skill board and the units take no taps (an armed skill stays armed).
//   AUTO off  turned off in the gap before an ally's automatic action, the action does not play:
//             that ally's turn waits for the player.
//   end       a won battle carries every member's hp (core hpAfterBattle — the fallen as 0) into
//             onBattleEnd; the run goes on to the augment pick, the run hub (nothing left to
//             offer) or the result after the last battle; a lost battle ends the run (result).
//             The augment pick opens over this screen (§3.9): the battle stays drawn, paused,
//             under the pick's scrim, and the pick stops it when it leaves.
//   guard     a run whose party has nobody left standing never opens a battle (R31): it is
//             settled as lost and the result opens (startBattle with no ally would throw). Last
//             resort: if the battle rules throw anyway (startBattle, act/autoAct, an intent), the
//             error is logged (console.error), the run is settled as lost and the result opens —
//             the screen never freezes.
// Started without a run in progress (?scene=Battle) it begins the default run's first battle.
import * as Phaser from 'phaser';
import { act, autoAct, startBattle, type BattleState, type Unit } from '../core/battle';
import { damageBySource, intentView, popupsOf, type IntentView } from '../core/battleView';
import { characterName } from '../core/labels';
import { alliesFor, hpAfterBattle, onBattleEnd } from '../core/run';
import type { SkillDef } from '../core/types';
import { addBackdrop, drawBust } from '../ui/backdrop';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, viewArea, type Rect } from '../ui/layout';
import { drawBar, drawCrest, drawDashed, drawDiamond, drawIcon } from '../ui/marks';
import type { Modal } from '../ui/Modal';
import { insetPolygon, platePoints, tagPoints } from '../ui/shapes';
import { addText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { AllyCard, rarityColor } from './AllyCard';
import { openAugmentInfo } from './augmentInfo';
import { BattleFx } from './battleFx';
import { getCtx } from './ctx';
import { publishState } from './hookState';
import { getRun, sessionFor, setRun, type RunSession } from './runSession';
import { SkillBoard } from './SkillBoard';
import { uiBounds } from './uiBounds';

// §3.8 layout (world px).
/** A1..A5: front row A1-A3 (A1 nearest the enemies), back row A4-A5 at 0.85×. */
const ALLY_SLOTS: readonly Rect[] = [
  { x: 600, y: 380, w: 220, h: 420 }, { x: 360, y: 340, w: 220, h: 420 }, { x: 120, y: 400, w: 220, h: 400 },
  { x: 480, y: 180, w: 187, h: 357 }, { x: 240, y: 160, w: 187, h: 357 },
];
/** E1..E3: E2 is the boss slot (taller, higher). */
const ENEMY_SLOTS: readonly Rect[] = [
  { x: 1064, y: 300, w: 224, h: 420 }, { x: 1316, y: 260, w: 224, h: 460 }, { x: 1568, y: 300, w: 224, h: 420 },
];
/** Which E slots n enemies stand in: one in the boss slot, two either side of it. */
const ENEMY_ORDER: Record<number, readonly number[]> = { 1: [1], 2: [0, 2], 3: [0, 1, 2] };
/** Intent badge: 152×56, 36 right of the slot's left edge, 76 above its top. */
const BADGE = { dx: 36, dy: -76, w: 152, h: 56 } as const;
const ENEMY_HP = { y: 736, h: 16 } as const;
const ORDER = { x: 72, y: 16, w: 840, h: 80, chipW: 72, chipH: 64, nowW: 88, nowH: 80, band: 6 } as const;
const ROUND = { x: 880, y: 12 } as const;
/** The speed toggle: two plate halves (1× and 2×) side by side, space[2] apart. */
const SPEED = { x: 1400, y: 16, w: 200, h: 64 } as const;
const AUTO = { x: 1616, y: 16, w: 152, h: 64 } as const;
const PAUSE = { x: 1784, y: 16, w: 64, h: 64 } as const;
const AUG_ROW = { x: 72, y: 112, icon: 48 } as const;
const ALLY_ROW = { x: 72, y: 872, w: 1000, h: 168, gap: 15 } as const;
const SKILLS = { x: 1104, y: 872, w: 744, h: 168, cells: 3 } as const;
/** §3.8 targeting line: 3px, 14 on / 8 off, and the sight diamond's radius over the target's head. */
const AIM = { width: 3, dash: 14, gap: 8, sight: 12 } as const;
/** Draw order: the field, then the HUD, the pause veil, the controls above the veil. */
const DEPTH = { hud: 10, veil: 900, controls: 950 } as const;

/** One unit on the field: its figure (lunges), its tap zone and slot. */
type Figure = { uid: string; box: Phaser.GameObjects.Container; slot: Rect; hp?: Phaser.GameObjects.Graphics; hpText?: Phaser.GameObjects.Text };

/** The battle screen. */
export class BattleScene extends Phaser.Scene {
  private theme!: Theme;
  private session!: RunSession;
  private state!: BattleState;
  private ready = false;
  private leaving = false;
  /** An action's effects are playing. */
  private busy = false;
  /** An ally's turn is waiting for the player. */
  private awaiting = false;
  /** The skill picked and waiting for its target. */
  private armed: string | null = null;
  private paused = false;
  private ended = false;
  /** The battle rules threw: the run was settled as lost (fail()). */
  private broken = false;
  private nextScene: 'Augment' | 'Run' | 'Result' | null = null;
  private figures = new Map<string, Figure>();
  private badges = new Map<string, { box: Phaser.GameObjects.Container; g: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text; rect: Rect }>();
  private aim!: Phaser.GameObjects.Graphics;
  private order!: Phaser.GameObjects.Container;
  private roundText!: Phaser.GameObjects.Text;
  private roundLimit!: Phaser.GameObjects.Text;
  /** The run's battle index this fight is (rs.index moves on when the battle ends). */
  private index = 0;
  private cards: AllyCard[] = [];
  private board!: SkillBoard;
  private fx!: BattleFx;
  private slow!: Button;
  private fast!: Button;
  private autoBtn!: Button;
  private pauseBtn!: Button;
  private veil!: Phaser.GameObjects.Container;
  private modal: Modal | null = null;
  private gapTimer: Phaser.Time.TimerEvent | null = null;
  /** The side whose turn it is, as the turn band last announced it. */
  private side: Unit['side'] = 'ally';
  /** The unit whose chip leads the order strip, and how many times a new one came forward. */
  private orderHead: string | null = null;
  private chipIns = 0;
  private headChip: Phaser.GameObjects.Container | null = null;

  constructor() { super('Battle'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme;
    this.ready = false;
    this.leaving = false;
    this.busy = false;
    this.awaiting = false;
    this.armed = null;
    this.paused = false;
    this.ended = false;
    this.broken = false;
    this.nextScene = null;
    this.modal = null;
    this.gapTimer = null;
    this.figures = new Map();
    this.badges = new Map();
    this.cards = [];
    this.side = 'ally';
    this.orderHead = null;
    this.chipIns = 0;
    this.headChip = null;
    this.input.enabled = true;
    centerCamera(this);

    const session = sessionFor(this, ['battle']);
    if (!session) {
      this.leaving = true;
      wipeTo(this, t, 'Lobby');
      return;
    }
    this.session = session;
    const rs = session.rs, def = ctx.pack.runs[rs.runId];
    this.index = rs.index;
    const allies = alliesFor(rs, ctx.progress, ctx.pack);
    if (allies.length === 0) {
      // R31: nobody in the party is left standing. A battle never starts empty (startBattle
      // would throw and the screen would hang): the run is settled as lost and the result opens.
      setRun(this, { ...session, rs: onBattleEnd(rs, 'lose', {}, ctx.pack, ctx.rng) });
      this.leaving = true;
      wipeTo(this, t, 'Result');
      return;
    }
    try {
      this.state = startBattle(allies, def.battles[rs.index], ctx.pack, ctx.rng, ctx.tuning);
    } catch (e) {
      this.fail(e);
      return;
    }
    if (allies.length > ALLY_SLOTS.length) console.warn(`battle: ${allies.length} allies, the field has ${ALLY_SLOTS.length} slots`);

    this.paintField();
    this.makeUnits();
    this.aim = this.add.graphics().setDepth(DEPTH.hud);
    this.makeTopBand();
    this.makeAugmentRow();
    this.makeAllyRow();
    this.board = new SkillBoard(this, t, SKILLS, SKILLS.cells, id => this.tapSkill(id));
    this.fx = new BattleFx(this, t, ctx.tuning.battle, () => this.speed(), () => this.publish());
    this.makeVeil();
    this.refresh();
    if (this.broken) return;

    wipeIn(this, t, () => {
      this.ready = true;
      this.publish();
      this.fx.banner('전투 개시', t.colors.accent, () => this.next());
    });
    this.publish();
  }

  // --- building ------------------------------------------------------------------------------

  /** The battle backdrop: the night with a darker ground below the feet line. */
  private paintField(): void {
    const t = this.theme, col = t.colors;
    addBackdrop(this, t, (g, v) => {
      const ground = ALLY_SLOTS[0].y + ALLY_SLOTS[0].h;
      g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.08))).fillRect(v.x, ground, v.w, v.y + v.h - ground);
      g.fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha).fillRect(v.x, ground, v.w, t.shape.edge);
    });
  }

  /** Figures for every unit: allies as busts, enemies as hunched beasts, each with a tap zone. */
  private makeUnits(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    const enemies = this.state.units.filter(u => u.side === 'enemy');
    const order = ENEMY_ORDER[enemies.length] ?? enemies.map((_, i) => i % ENEMY_SLOTS.length);
    // Back row first, so the front row is drawn over it.
    const allies = this.state.units.filter(u => u.side === 'ally');
    const drawOrder = [...allies].reverse();
    for (const u of [...drawOrder, ...enemies]) {
      const i = u.side === 'ally' ? allies.indexOf(u) : enemies.indexOf(u);
      const slot = u.side === 'ally' ? ALLY_SLOTS[i % ALLY_SLOTS.length] : ENEMY_SLOTS[order[i]];
      const box = this.add.container(slot.x, slot.y);
      const g = this.add.graphics();
      if (u.side === 'ally') {
        drawBust(g, { x: 0, y: 0, w: slot.w, h: slot.h }, mix(col.bg, col.panelEdge, 0.42));
      } else {
        this.drawBeast(g, slot, mix(col.bg, col.danger, 0.3));
      }
      // A shadow under the feet.
      g.fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillEllipse(slot.w / 2, slot.h, slot.w * 0.8, sp[5]);
      const name = u.side === 'ally' ? characterName(ctx.pack, u.defId) : ctx.pack.enemies[u.defId].name;
      const label = addText(this, t, 'caption', name, col.textDim).setOrigin(0.5, 1).setPosition(slot.w / 2, -sp[2]);
      if (u.side === 'enemy') label.setVisible(false); // enemies are named under their bars
      const hit = this.add.zone(slot.w / 2, slot.h / 2, slot.w, slot.h).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => this.tapUnit(u.uid));
      box.add([g, label, hit]);
      const fig: Figure = { uid: u.uid, box, slot };
      if (u.side === 'enemy') {
        fig.hp = this.add.graphics().setDepth(DEPTH.hud);
        fig.hpText = addText(this, t, 'numberSmall', '', col.text).setOrigin(1, 0).setPosition(slot.x + slot.w, ENEMY_HP.y + ENEMY_HP.h + sp[1]).setDepth(DEPTH.hud);
        addText(this, t, 'caption', name, col.textDim).setOrigin(0, 0).setPosition(slot.x, ENEMY_HP.y + ENEMY_HP.h + sp[1]).setDepth(DEPTH.hud);
        this.makeBadge(u.uid, slot);
      }
      this.figures.set(u.uid, fig);
    }
  }

  /** A hunched beast silhouette filling `slot` (placeholder enemy art): a mound with two horns. */
  private drawBeast(g: Phaser.GameObjects.Graphics, slot: Rect, color: string): void {
    const X = (f: number): number => f * slot.w, Y = (f: number): number => f * slot.h;
    g.fillStyle(hexToInt(color));
    g.fillEllipse(X(0.5), Y(0.72), slot.w * 0.9, slot.h * 0.56);
    g.fillEllipse(X(0.5), Y(0.4), slot.w * 0.5, slot.h * 0.3);
    g.fillPoints(vecs([{ x: X(0.3), y: Y(0.36) }, { x: X(0.18), y: Y(0.16) }, { x: X(0.4), y: Y(0.3) }]), true);
    g.fillPoints(vecs([{ x: X(0.7), y: Y(0.36) }, { x: X(0.82), y: Y(0.16) }, { x: X(0.6), y: Y(0.3) }]), true);
  }

  /** An enemy's intent badge: a plate over its head with the icon and the number or word. */
  private makeBadge(uid: string, slot: Rect): void {
    const t = this.theme, col = t.colors;
    const rect = { x: slot.x + BADGE.dx, y: slot.y + BADGE.dy, w: BADGE.w, h: BADGE.h };
    const box = this.add.container(rect.x, rect.y).setDepth(DEPTH.hud);
    const g = this.add.graphics();
    const text = addText(this, t, 'numberStat', '', col.danger).setOrigin(0, 0.5).setPosition(BADGE.h, BADGE.h / 2);
    box.add([g, text]);
    this.badges.set(uid, { box, g, text, rect });
  }

  /** The top band: turn order, round, speed toggle, AUTO, pause. */
  private makeTopBand(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors;
    this.order = this.add.container(0, 0).setDepth(DEPTH.hud);
    this.roundText = addText(this, t, 'numberLarge', '', col.text).setPosition(ROUND.x, ROUND.y).setDepth(DEPTH.hud);
    this.roundLimit = addText(this, t, 'numberSmall', `/${ctx.tuning.battleRoundLimit}`, col.textDim).setDepth(DEPTH.hud);
    const rs = this.session.rs, n = ctx.pack.runs[rs.runId].battles.length;
    addText(this, t, 'numberSmall', `BATTLE ${rs.index + 1}/${n}`, col.gold)
      .setPosition(ROUND.x, ROUND.y + t.text.numberLarge.size + t.space[1]).setDepth(DEPTH.hud);
    const plate = (x: number, w: number, label: string, onTap: () => void, extra: Partial<ConstructorParameters<typeof Button>[3]> = {}): Button =>
      new Button(this, x, SPEED.y, { label, variant: 'plate', width: w, height: SPEED.h, theme: t, onTap, ...extra }).setDepth(DEPTH.controls);
    const half = (SPEED.w - t.space[2]) / 2;
    this.slow = plate(SPEED.x, half, '1×', () => this.setFast(false), { selectedColor: 'gold' }).setName('speed-1');
    this.fast = plate(SPEED.x + half + t.space[2], half, `${ctx.tuning.battle.fastScale}×`, () => this.setFast(true), { selectedColor: 'gold' }).setName('speed-2');
    this.autoBtn = plate(AUTO.x, AUTO.w, 'AUTO', () => this.setAuto(!this.session.auto)).setName('auto');
    this.pauseBtn = plate(PAUSE.x, PAUSE.w, '일시정지', () => this.setPaused(!this.paused), { icon: 'pause' }).setName('pause');
  }

  /** The augments taken this run: crests in a row; a tap shows their descriptions (and holds the fight). */
  private makeAugmentRow(): void {
    const ctx = getCtx(this), t = this.theme;
    const owned = this.session.rs.augments;
    const g = this.add.graphics().setDepth(DEPTH.hud);
    owned.forEach((id, i) => {
      const x = AUG_ROW.x + i * (AUG_ROW.icon + t.space[2]);
      drawCrest(g, t, x, AUG_ROW.y, AUG_ROW.icon, rarityColor(t, ctx.pack.augments[id].rarity));
    });
    if (owned.length > 0) {
      const w = owned.length * (AUG_ROW.icon + t.space[2]) - t.space[2];
      const hit = this.add.zone(AUG_ROW.x, AUG_ROW.y, w, AUG_ROW.icon).setOrigin(0).setInteractive({ useHandCursor: true }).setDepth(DEPTH.hud);
      hit.on('pointerup', () => this.showAugments());
    }
  }

  /** The ally status row: one card per party slot. */
  private makeAllyRow(): void {
    const ctx = getCtx(this), t = this.theme, max = ctx.tuning.partyMax;
    const w = (ALLY_ROW.w - (max - 1) * ALLY_ROW.gap) / max;
    for (let i = 0; i < max; i++) {
      const card = new AllyCard(this, t, ALLY_ROW.x + i * (w + ALLY_ROW.gap), ALLY_ROW.y, w, ALLY_ROW.h, ctx.tuning.battle.lowHpRatio).setDepth(DEPTH.hud);
      this.cards.push(card);
    }
  }

  /** The pause veil: a scrim over the field with the word, under the top-band controls. */
  private makeVeil(): void {
    const t = this.theme, v = viewArea(this);
    const g = this.add.graphics().fillStyle(hexToInt(t.colors.bg), t.shape.scrimAlpha).fillRect(v.x, v.y, v.w, v.h);
    const word = addText(this, t, 'heading', '일시정지', t.colors.text).setOrigin(0.5).setPosition(v.x + v.w / 2, v.y + v.h / 2);
    const hint = addText(this, t, 'caption', '오른쪽 위 버튼을 다시 누르면 이어집니다', t.colors.textDim).setOrigin(0.5, 0)
      .setPosition(word.x, word.y + word.height / 2 + t.space[4]);
    this.veil = this.add.container(0, 0, [g, word, hint]).setDepth(DEPTH.veil).setVisible(false);
  }

  // --- drawing state -------------------------------------------------------------------------

  private unit(uid: string): Unit {
    return this.state.units.find(u => u.uid === uid)!;
  }

  private speed(): number {
    return this.session.fast ? getCtx(this).tuning.battle.fastScale : 1;
  }

  /** Re-reads the battle state into every readout. */
  private refresh(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, s = this.state;
    // Units: fallen ones fade; enemy bars and numbers.
    for (const f of this.figures.values()) {
      const u = this.unit(f.uid);
      f.box.setAlpha(u.hp > 0 ? 1 : t.shape.frameLineAlpha);
      if (f.hp && f.hpText) {
        f.hp.clear();
        drawBar(f.hp, t, { x: f.slot.x, y: ENEMY_HP.y, w: f.slot.w, h: ENEMY_HP.h }, u.hp / u.stats.hp, col.danger);
        f.hpText.setText(`${formatNumber(u.hp)} / ${formatNumber(u.stats.hp)}`);
      }
    }
    this.paintIntents();
    this.paintOrder();
    this.roundText.setText(`R${String(s.round).padStart(2, '0')}`);
    // "/30" after the round, on its baseline, smaller.
    this.roundLimit.setPosition(this.roundText.x + this.roundText.width + t.space[1], this.roundText.y + t.text.numberLarge.size - t.text.numberSmall.size);
    // Ally cards: the party in run order; members who fell in an earlier battle show 0.
    const actor = s.turnQueue[0] ?? null;
    this.session.rs.party.forEach((id, i) => {
      const u = s.units.find(x => x.side === 'ally' && x.defId === id);
      const card = this.cards[i];
      if (!card) return;
      card.show({
        name: characterName(ctx.pack, id), hp: u?.hp ?? 0, max: u?.stats.hp ?? ctx.pack.characters[id].base.hp,
        guard: u?.guard, acting: u !== undefined && u.uid === actor && s.result === 'ongoing',
      });
    });
    for (let i = this.session.rs.party.length; i < this.cards.length; i++) this.cards[i].show(null);
    this.paintBoard();
    this.slow.setSelected(!this.session.fast);
    this.fast.setSelected(this.session.fast);
    this.autoBtn.setSelected(this.session.auto);
    this.pauseBtn.setSelected(this.paused);
    this.veil.setVisible(this.paused);
  }

  /** Intent badges and the dashed lines to their targets (living enemies, ongoing battle). */
  private paintIntents(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sh = t.shape;
    this.aim.clear();
    for (const [uid, b] of this.badges) {
      const u = this.unit(uid);
      const show = u.hp > 0 && this.state.result === 'ongoing';
      b.box.setVisible(show);
      if (!show) continue;
      const iv = this.intent(uid);
      if (!iv) {
        b.box.setVisible(false);
        continue;
      }
      const g = b.g;
      const edge = iv.kind === 'attack' ? col.danger : iv.kind === 'heal' ? col.accent2 : col.panelEdge;
      const outer = platePoints(BADGE.w, BADGE.h, sh.plateCut);
      g.clear();
      g.fillStyle(hexToInt(edge)).fillPoints(vecs(outer), true);
      g.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
      drawIcon(g, t, iv.kind === 'attack' ? 'sword' : iv.kind === 'heal' ? 'cross' : 'shield', BADGE.h / 2, BADGE.h / 2, BADGE.h / 2, edge === col.panelEdge ? col.text : edge);
      b.text.setText(iv.kind === 'attack' ? String(iv.damage ?? '') : iv.kind === 'heal' ? '회복' : '방어')
        .setColor(iv.kind === 'attack' ? col.danger : col.text);
      // The targeting line: from under the badge to the head of each ally it aims at.
      if (iv.kind !== 'attack') continue;
      for (const target of iv.targets) {
        const f = this.figures.get(target);
        if (!f) continue;
        // The sight sits on the slot's top edge, over the head and under the name label.
        const head = { x: f.slot.x + f.slot.w / 2, y: f.slot.y + AIM.sight };
        drawDashed(this.aim, { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h }, head, AIM.width, AIM.dash, AIM.gap, col.danger);
        drawDiamond(this.aim, t, head.x, head.y, AIM.sight, col.danger, false);
      }
    }
    // The armed skill's valid targets get a gold sight.
    if (this.armed) {
      const sk = ctx.pack.skills[this.armed];
      for (const u of this.validTargets(sk)) {
        const f = this.figures.get(u.uid)!;
        drawDiamond(this.aim, t, f.slot.x + f.slot.w / 2, f.slot.y + f.slot.h / 2, AIM.sight * 2, col.gold, false);
      }
    }
  }

  /**
   * The turn order strip: the actor's chip big with an ember band, then the queue, then "NEXT ›".
   * When a new unit leads it, its chip comes forward (§3.8: motion panelIn, from space[5] below).
   */
  private paintOrder(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    if (this.headChip) this.tweens.killTweensOf(this.headChip);
    this.headChip = null;
    this.order.removeAll(true);
    const q = this.state.result === 'ongoing' ? this.state.turnQueue : [];
    let x = ORDER.x;
    const bottom = ORDER.y + ORDER.h;
    const room = Math.floor((ORDER.w - ORDER.nowW - sp[8] - sp[8]) / (ORDER.chipW + sp[2])) + 1;
    let chip: Phaser.GameObjects.Container | null = null;
    for (const [i, uid] of q.slice(0, room).entries()) {
      const u = this.unit(uid), now = i === 0;
      const w = now ? ORDER.nowW : ORDER.chipW, h = now ? ORDER.nowH : ORDER.chipH;
      const g = this.add.graphics();
      const outer = tagPoints(w, h, t.shape.tagCut / 2).map(p => ({ x: p.x + x, y: p.y + bottom - h }));
      g.fillStyle(hexToInt(col.panelEdge)).fillPoints(vecs(outer), true);
      g.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, t.shape.edge)), true);
      g.fillStyle(hexToInt(now ? col.accent : u.side === 'enemy' ? col.danger : col.panelEdge)).fillRect(x, bottom - h, w, ORDER.band);
      const name = u.side === 'ally' ? characterName(ctx.pack, u.defId) : ctx.pack.enemies[u.defId].name;
      const label = addText(this, t, 'caption', name, now ? col.text : col.textDim).setOrigin(0.5).setPosition(x + w / 2, bottom - h / 2 + ORDER.band / 2);
      if (now) {
        chip = this.add.container(0, 0, [g, label]);
        this.order.add(chip);
      } else {
        this.order.add([g, label]);
      }
      x += w + sp[2];
    }
    this.headChip = chip;
    if (q.length > 0) this.order.add(addText(this, t, 'numberSmall', 'NEXT ›', col.textDim).setOrigin(0, 0.5).setPosition(x + sp[2], bottom - ORDER.chipH / 2));
    const head = q[0] ?? null;
    if (head === this.orderHead) return;
    this.orderHead = head;
    if (!chip) return;
    const m = t.motion.panelIn;
    chip.setY(sp[5]).setAlpha(0);
    this.tweens.add({ targets: chip, y: 0, alpha: 1, duration: this.fx.ms(m.ms), ease: m.ease });
    this.chipIns += 1;
  }

  /** The skill board: the acting ally's skills (or the next ally's, dimmed, while others act). */
  private paintBoard(): void {
    const ctx = getCtx(this), s = this.state;
    const actor = s.turnQueue[0] ? this.unit(s.turnQueue[0]) : null;
    const shown = actor?.side === 'ally' ? actor : s.turnQueue.map(uid => this.unit(uid)).find(u => u.side === 'ally') ?? null;
    if (!shown) return this.board.show([]);
    const mine = shown === actor && this.awaiting && !this.paused;
    this.board.show(ctx.pack.characters[shown.defId].skills.map(id => {
      const cd = shown.cooldowns[id] ?? 0;
      return { skill: ctx.pack.skills[id], cooldown: cd, enabled: mine && cd === 0, armed: this.armed === id };
    }));
  }

  // --- the turn loop -------------------------------------------------------------------------

  /** Moves the fight on: ends it, waits for the player, or plays the next automatic turn. */
  private next(): void {
    if (this.ended || this.leaving || this.busy || this.paused || this.modal || this.gapTimer) return;
    const ctx = getCtx(this), s = this.state;
    if (s.result !== 'ongoing') return this.finish();
    const actor = this.unit(s.turnQueue[0]);
    if (actor.side !== this.side) return this.turnBand(actor.side);
    if (this.waitsForPlayer()) {
      this.awaiting = true;
      this.refresh();
      this.publish();
      return;
    }
    this.awaiting = false;
    this.armed = null;
    this.refresh();
    this.gapTimer = this.time.delayedCall(this.fx.ms(ctx.tuning.battle.turnGapMs), () => {
      this.gapTimer = null;
      if (this.paused || this.modal || this.leaving) return;
      // AUTO may have been turned off during the gap: then this ally's turn is the player's.
      if (this.waitsForPlayer()) return this.next();
      let next: BattleState;
      try {
        next = autoAct(this.state, ctx.pack, ctx.rng, ctx.tuning);
      } catch (e) {
        return this.fail(e);
      }
      this.play(next);
    });
    this.publish();
  }

  /** The current actor is an ally with a usable skill and AUTO is off: its turn is the player's. */
  private waitsForPlayer(): boolean {
    const actor = this.unit(this.state.turnQueue[0]);
    if (actor.side !== 'ally' || this.session.auto) return false;
    return getCtx(this).pack.characters[actor.defId].skills.some(id => (actor.cooldowns[id] ?? 0) === 0);
  }

  /** The 턴 전환 띠 (§3.8): the turn passes to `side`; the fight goes on once the band has left. */
  private turnBand(side: Unit['side']): void {
    const col = this.theme.colors, enemy = side === 'enemy';
    this.side = side;
    this.busy = true;
    this.awaiting = false;
    this.armed = null;
    this.refresh();
    this.fx.banner(enemy ? '적의 차례' : '아군의 차례', enemy ? col.danger : col.accent, () => {
      this.busy = false;
      this.next();
      this.publish();
    });
    this.publish();
  }

  /**
   * Plays one action from the current state to `next`: the actor lunges, the hit lands
   * (hit-stop, shake, sparks, popups, bars), the actor steps back, and the loop goes on.
   */
  private play(next: BattleState): void {
    const t = this.theme, col = t.colors, knobs = getCtx(this).tuning.battle;
    const prev = this.state, events = next.log.slice(prev.log.length);
    const actorUid = prev.turnQueue[0];
    this.busy = true;
    this.awaiting = false;
    this.armed = null;
    const fig = this.figures.get(actorUid)!;
    const popups = popupsOf(events);
    const first = events.find(e => (e.t === 'damage' || e.t === 'heal') && e.src === actorUid);
    const toward = this.unit(actorUid).side === 'ally' ? 1 : -1; // allies stand left and lunge right
    const hits = popups.some(p => p.style === 'normal' || p.style === 'crit' || p.style === 'reflect');
    const lunge = first?.t === 'damage' ? { x: fig.slot.x + toward * knobs.lungePx } : { y: fig.slot.y - knobs.lungePx / 2 };
    const inn = t.motion.panelIn, out = t.motion.panelOut, stop = t.motion.hitStop, pop = t.motion.damagePop;
    this.refresh();
    this.tweens.add({
      targets: fig.box, ...lunge, duration: this.fx.ms(inn.ms), ease: inn.ease,
      onComplete: () => {
        // Impact: the new state shows, the effects fire, the hit holds for hitStop.
        this.state = next;
        popups.forEach((p, i) => {
          const f = this.figures.get(p.dst)!;
          const cx = f.slot.x + f.slot.w / 2, cy = f.slot.y + f.slot.h / 2;
          this.fx.popup(cx, cy, p, i * t.motion.stagger.ms);
          if (p.style !== 'heal') this.fx.burst(cx, cy, p.style === 'crit' ? col.accent : p.style === 'reflect' ? col.gold : col.text);
        });
        if (hits) this.fx.shake();
        this.refresh();
        this.publish();
        this.time.delayedCall(this.fx.ms(stop.ms), () => {
          this.tweens.add({ targets: fig.box, x: fig.slot.x, y: fig.slot.y, duration: this.fx.ms(out.ms), ease: out.ease });
        });
        this.time.delayedCall(this.fx.ms(stop.ms + Math.max(out.ms, popups.length > 0 ? pop.ms : 0)), () => {
          this.busy = false;
          this.next();
          this.publish();
        });
      },
    });
  }

  /** The battle is over: hp carried into the run, the banner, then the next screen. */
  private finish(): void {
    if (this.ended) return;
    const ctx = getCtx(this), t = this.theme, s = this.state;
    this.ended = true;
    this.awaiting = false;
    const won = s.result === 'win';
    const allies = s.units.filter(u => u.side === 'ally');
    const dealt = { ...this.session.dealt };
    for (const [id, n] of Object.entries(damageBySource(s.log, s.units))) dealt[id] = (dealt[id] ?? 0) + n;
    const rs = onBattleEnd(this.session.rs, won ? 'win' : 'lose', hpAfterBattle(this.session.rs, allies), ctx.pack, ctx.rng);
    this.session = { ...this.session, rs, dealt };
    setRun(this, this.session);
    this.nextScene = rs.status === 'pick' ? 'Augment' : rs.status === 'battle' ? 'Run' : 'Result';
    this.refresh();
    this.publish();
    this.fx.banner(won ? '승리' : '패배', won ? t.colors.gold : t.colors.danger, () => {
      this.leaving = true;
      this.publish();
      if (this.nextScene === 'Augment') this.openAugment();
      else wipeTo(this, t, this.nextScene!);
    });
  }

  /**
   * §3.9: the augment pick opens over this battle. The battle stays drawn under the pick's scrim,
   * paused (no updates, no input); the pick stops it when it leaves (AugmentScene).
   */
  private openAugment(): void {
    this.input.enabled = false;
    this.scene.launch('Augment', { over: this.scene.key });
    this.scene.bringToTop('Augment');
    this.scene.pause();
  }

  // --- input ---------------------------------------------------------------------------------

  /** The living units a skill may be aimed at (one-target skills). */
  private validTargets(sk: SkillDef): Unit[] {
    const actor = this.unit(this.state.turnQueue[0]);
    const side = sk.target === 'enemy' ? (actor.side === 'ally' ? 'enemy' : 'ally') : actor.side;
    return this.state.units.filter(u => u.side === side && u.hp > 0);
  }

  /** A skill cell: self / all-enemy skills act at once; one-target skills arm (again disarms). */
  private tapSkill(id: string): void {
    if (!this.awaiting || this.busy || this.leaving || this.paused || this.modal) return;
    const sk = getCtx(this).pack.skills[id];
    if (sk.target === 'self' || sk.target === 'allEnemies') return this.playerAct(id, null);
    this.armed = this.armed === id ? null : id;
    this.refresh();
    this.publish();
  }

  /** A unit tap: the armed skill's target. */
  private tapUnit(uid: string): void {
    if (!this.awaiting || !this.armed || this.busy || this.leaving || this.paused || this.modal) return;
    const sk = getCtx(this).pack.skills[this.armed];
    if (!this.validTargets(sk).some(u => u.uid === uid)) return;
    this.playerAct(this.armed, uid);
  }

  private playerAct(skill: string, target: string | null): void {
    const ctx = getCtx(this);
    let next: BattleState;
    try {
      next = act(this.state, this.state.turnQueue[0], skill, target, ctx.pack, ctx.rng, ctx.tuning);
    } catch (e) {
      return this.fail(e);
    }
    this.play(next);
  }

  private setFast(on: boolean): void {
    this.session = { ...this.session, fast: on };
    setRun(this, { ...(getRun(this) ?? this.session), fast: on });
    this.refresh();
    this.publish();
  }

  private setAuto(on: boolean): void {
    this.session = { ...this.session, auto: on };
    setRun(this, { ...(getRun(this) ?? this.session), auto: on });
    if (on) this.armed = null;
    this.refresh();
    this.next();
    this.publish();
  }

  private setPaused(on: boolean): void {
    if (this.ended) return;
    this.paused = on;
    this.refresh();
    if (!on) this.next();
    this.publish();
  }

  private showAugments(): void {
    if (this.modal || this.leaving) return;
    const ctx = getCtx(this);
    this.modal = openAugmentInfo(this, this.theme, '획득 증강', this.session.rs.augments.map(id => ctx.pack.augments[id]), () => {
      this.modal = null;
      this.next();
      this.publish();
    });
    this.publish();
  }

  // --- the last resort -----------------------------------------------------------------------

  /** Enemy `uid`'s intent, or null when the rules throw on it (the run is then settled: fail()). */
  private intent(uid: string): IntentView | null {
    const ctx = getCtx(this);
    try {
      return intentView(this.state, uid, ctx.pack, ctx.tuning);
    } catch (e) {
      this.fail(e);
      return null;
    }
  }

  /**
   * The battle rules threw (a pack the validator let through, or a bug): logged, the run settled
   * as lost, and the result opens — an exception inside a Phaser timer or create() would
   * otherwise stop the game loop with no way out of this screen. Once per battle.
   */
  private fail(e: unknown): void {
    if (this.broken) return;
    this.broken = true;
    console.error(`battle: the fight cannot go on, the run is settled as lost: ${e instanceof Error ? e.message : String(e)}`);
    if (this.leaving) return;
    const ctx = getCtx(this);
    this.leaving = true;
    this.ended = true;
    this.awaiting = false;
    this.gapTimer?.remove();
    this.gapTimer = null;
    const rs = this.session.rs;
    if (rs.status === 'battle') setRun(this, { ...this.session, rs: onBattleEnd(rs, 'lose', {}, ctx.pack, ctx.rng) });
    wipeTo(this, this.theme, 'Result');
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    if (!this.state) return;
    const ctx = getCtx(this), s = this.state, rs = this.session.rs;
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    const rect = (f: Figure): Rect => ({ ...f.slot });
    publishState(this, 'battle', {
      ready: this.ready && !this.leaving,
      runId: rs.runId,
      index: this.index,
      battles: ctx.pack.runs[rs.runId].battles.length,
      round: s.round,
      roundLimit: ctx.tuning.battleRoundLimit,
      turn: s.result === 'ongoing' ? s.turnQueue[0] ?? null : null,
      awaiting: this.awaiting,
      armed: this.armed,
      paused: this.paused,
      units: s.units.map(u => ({ uid: u.uid, defId: u.defId, side: u.side, hp: u.hp, max: u.stats.hp, guard: u.guard })),
      intents: [...this.badges].filter(([uid]) => this.unit(uid).hp > 0 && s.result === 'ongoing').flatMap(([uid, b]) => {
        const iv = this.intent(uid);
        return iv ? [{ ...iv, badge: { ...b.rect }, text: b.text.text, visible: b.box.visible }] : [];
      }),
      auto: this.session.auto,
      speed: this.speed(),
      result: s.result,
      next: this.nextScene,
      band: this.fx ? this.fx.band : null,
      order: { head: this.orderHead, ins: this.chipIns },
      fx: this.fx ? structuredClone(this.fx.counts) : null,
      targets: {
        auto: btn(this.autoBtn), slow: btn(this.slow), fast: btn(this.fast), pause: btn(this.pauseBtn),
        skills: this.board.targets().filter(c => c.id !== null),
        enemies: Object.fromEntries([...this.figures.values()].filter(f => this.unit(f.uid).side === 'enemy').map(f => [f.uid, rect(f)])),
        allies: Object.fromEntries([...this.figures.values()].filter(f => this.unit(f.uid).side === 'ally').map(f => [f.uid, rect(f)])),
      },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
