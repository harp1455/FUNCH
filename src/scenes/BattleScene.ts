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
//   rhythm    (§3.3, §3.8; battleRhythm actionBeats) the actor takes its ready pose (motion ready),
//             winds up (windUp, config fxWindUpPx back) and strikes (strike, fxLungePx toward the
//             enemies). The hit lands: the number punches in, sparks fly, the target flashes white
//             and the field shakes (the HUD stays still) while attacker, target and sparks hold
//             still for hitStop — the true hit-stop; the HUD catches up on the scene clock's next
//             frame, inside the hold. Then the target is knocked back (knockback, recover; a fallen
//             one sinks: koSink), the actor settles home (settle) and the next actor moves; the
//             popups float on over it. When the turn passes to the other side the 12° 턴 전환 띠
//             crosses the field first — 적의 차례, or 아군의 차례 when it comes back (the fight opens
//             on the player's side, so an enemy moving first gets 적의 차례 right after 전투 개시);
//             the next actor moves as the band leaves. Between automatic actions there is a short gap
//             (config battleTurnGapMs) in which the actor takes its ready pose. 2× divides every
//             battle effect time by config battleFastScale; button presses keep their pace (§3.8).
//             Every wait runs on the scene's tween clock (battleFx wait()) but the hit beat's, which
//             is one frame on the scene clock (time.delayedCall(0)).
//   ultimate  (spec 2026-12-20-battle-ultimate §2) each ally card has the gauge under its hp bar
//             (gold; full: the edge breathes gold and "필살" shows). While the shown ally's gauge is
//             full the gold 필살기 button stands over the skill board (UltButton): a tap arms the
//             ultimate like a skill (an all-enemies or self one acts at once), then the foe. The
//             action plays as the cut-in (CutIn: dim, the 12° band with the picture or the name,
//             hold, the band leaves as the actor strikes) and lands as a big hit (config
//             fxCutinShakeMs/Px, numbers from fxCutinPunchScale); a tap after skipGuard skips to the
//             hit. AUTO with config ultAuto uses a full gauge's ultimate first, with the same cut-in.
//   pause     the pause plate holds the fight at the next action (the one under way finishes) and
//             greys the field until it is pressed again; the augment descriptions hold it too. While
//             held, the skill board and the units take no taps (an armed skill stays armed).
//   AUTO off  turned off in the gap before an ally's automatic action, the action does not play:
//             that ally's turn waits for the player.
//   end       a won battle carries every member's hp (core hpAfterBattle — the fallen as 0) into
//             onBattleEnd; the run goes on to the augment pick, the run hub (nothing left to
//             offer) or the result after the last battle; a lost battle ends the run (result).
//             The augment pick opens over this screen (§3.9): it is launched as the 승리 band
//             starts and built, hidden, while the band plays (battle feel findings P5), then opens
//             when the band has passed; the battle stays drawn, paused, under the pick's scrim,
//             and the pick stops it when it leaves.
//   guard     a run whose party has nobody left standing never opens a battle (R31): it is
//             settled as lost and the result opens (startBattle with no ally would throw). Last
//             resort: if the battle rules throw anyway (startBattle, act/autoAct, an intent), the
//             error is logged (console.error), the run is settled as lost and the result opens —
//             the screen never freezes.
// Started without a run in progress (?scene=Battle) it begins the default run's first battle.
import * as Phaser from 'phaser';
import { act, autoAct, canUltimate, startBattle, type BattleState, type Unit } from '../core/battle';
import { damageBySource, intentView, popupsOf, type IntentView } from '../core/battleView';
import { characterName } from '../core/labels';
import { battleFatigue } from '../core/care';
import { alliesFor, foughtBattle, hpAfterBattle, onBattleEnd, ultAfterBattle } from '../core/run';
import type { SkillDef } from '../core/types';
import { battleArt, textureResolver } from '../ui/art';
import { addBackdrop } from '../ui/backdrop';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, viewArea, type Rect } from '../ui/layout';
import { drawCrest, drawDashed, drawDiamond, drawIcon } from '../ui/marks';
import type { Modal } from '../ui/Modal';
import { insetPolygon, platePoints, tagPoints } from '../ui/shapes';
import { addText, setTextColor } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { AllyCard, rarityColor } from './AllyCard';
import type { AugmentScene } from './AugmentScene';
import { HpMeter, type MeterPace } from './HpMeter';
import { openAugmentInfo } from './augmentInfo';
import { BattleFx } from './battleFx';
import { actionBeats, cutinBeats } from './battleRhythm';
import { getCtx } from './ctx';
import { CutIn } from './CutIn';
import { publishState } from './hookState';
import { OrderStrip } from './OrderStrip';
import { getRun, sessionFor, setRun, type RunSession } from './runSession';
import { SkillBoard } from './SkillBoard';
import { uiBounds } from './uiBounds';
import { UltButton } from './UltButton';
import { ALLY_CARDS, AUG_ROW, ENEMY_SLOTS, GROUND, allyCards } from './battleLayout';
import { UnitFigure } from './UnitFigure';

// §3.8 layout (world px); the field's slots are in battleLayout.ts.
/** Which E slots n enemies stand in: one in the boss slot, two either side of it. */
const ENEMY_ORDER: Record<number, readonly number[]> = { 1: [1], 2: [0, 2], 3: [0, 1, 2] };
/** Intent badge: 152×56, 36 right of the slot's left edge, 76 above its top. */
const BADGE = { dx: 36, dy: -76, w: 152, h: 56 } as const;
const ENEMY_HP = { y: 736, h: 16 } as const;
const ORDER = { x: 72, y: 16, w: 840, h: 80, chipW: 104, chipH: 64, nowW: 120, nowH: 80, band: 6 } as const;
const ROUND = { x: 880, y: 12 } as const;
/** The speed toggle: two plate halves (1× and 2×) side by side, space[2] apart. */
const SPEED = { x: 1400, y: 16, w: 200, h: 64 } as const;
const AUTO = { x: 1616, y: 16, w: 152, h: 64 } as const;
const PAUSE = { x: 1784, y: 16, w: 64, h: 64 } as const;
const ALLY_ROW = { x: 72, y: 872, w: 1000, h: 168, gap: 15 } as const;
const SKILLS = { x: 1104, y: 872, w: 744, h: 168, cells: 3 } as const;
/** The ultimate button: the skill board's width, 56 tall, space[3] (12) over it. */
const ULT = { x: SKILLS.x, y: SKILLS.y - 12 - 56, w: SKILLS.w, h: 56 } as const;
/** §3.8 targeting line: 3px, 14 on / 8 off, and the sight diamond's radius over the target's head. */
const AIM = { width: 3, dash: 14, gap: 8, sight: 12 } as const;
/** Draw order: the field, then the HUD, the cut-in (over the effects), the pause veil, the controls above the veil. */
const DEPTH = { hud: 10, cutin: 80, veil: 900, controls: 950 } as const;

/** An enemy's hp bar and number under it (an HpMeter: a hit drains the bar and counts the number). */
type EnemyBar = { meter: HpMeter };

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
  /** The battle is opening (the wipe, then the 전투 개시 band): the fight starts once the band has gone. */
  private opening = true;
  private nextScene: 'Augment' | 'Run' | 'Result' | null = null;
  private figures = new Map<string, UnitFigure>();
  private bars = new Map<string, EnemyBar>();
  /** Each enemy's intent badge; `drawn` is what its plate was last drawn for (kind), so an unchanged plate is kept. */
  private badges = new Map<string, { box: Phaser.GameObjects.Container; g: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text; rect: Rect; drawn: string; shown: boolean }>();
  /** The enemies' targeting lines (red dashes and diamonds). */
  private aim!: Phaser.GameObjects.Graphics;
  /** The armed skill's gold sights: their own layer, so arming or disarming never touches the lines. */
  private sightMarks!: Phaser.GameObjects.Graphics;
  /** What the targeting lines were last drawn for, so unchanged lines are kept. */
  private aimDrawn = '';
  /** How many times the targeting lines were drawn (each time they fade in), for the checks. */
  private linesDrawn = 0;
  /** The units the armed skill's gold sights are on (as last drawn). */
  private sighted: string[] = [];
  private strip!: OrderStrip;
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
  /** The gap before an automatic action (a timer on the tween clock), while it runs. */
  private gapTimer: Phaser.Tweens.Tween | null = null;
  /** The turn band has just started to leave: the next action follows at once, with no gap. */
  private afterBand = false;
  /** Between this scene's preupdate and postupdate: a publish waits for the end of the frame (one per frame). */
  private stepping = false;
  private publishDue = false;
  /** The side whose turn it is, as the turn band last announced it. */
  private side: Unit['side'] = 'ally';
  /** The actor the HUD last showed (the hit beat keeps it; the settle beat moves it on). */
  private shownActor: string | null = null;
  /** The ally whose skills the board last showed (kept, dimmed, while no ally is left in the round). */
  private boardAlly: string | null = null;
  private ultBtn!: UltButton;
  private cutIn!: CutIn;
  /** Ultimate hits landed this battle (for the checks). */
  private ultHits = 0;
  /** The gauges the battle started with, by character id (carried in from the run). */
  private carried: Record<string, number> = {};
  /** The frame the scene was created in: nothing is built in it (it carries the create). */
  private createFrame = true;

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
    this.opening = true;
    this.nextScene = null;
    this.modal = null;
    this.gapTimer = null;
    this.figures = new Map();
    this.bars = new Map();
    this.badges = new Map();
    this.afterBand = false;
    this.stepping = false;
    this.publishDue = false;
    this.cards = [];
    this.side = 'ally';
    this.shownActor = null;
    this.boardAlly = null;
    this.aimDrawn = '';
    this.linesDrawn = 0;
    this.sighted = [];
    this.ultHits = 0;
    this.carried = {};
    this.createFrame = true;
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
      this.fail(e, false);
      return;
    }
    this.carried = Object.fromEntries(allies.map(a => [a.defId, a.ult]));
    if (allies.length > ALLY_CARDS.length) console.warn(`battle: ${allies.length} allies, the field has ${ALLY_CARDS.length} slots`);

    // Publishing for the checks: calls made inside a frame wait for its end (one publish a frame);
    // calls from outside a frame (a tap) publish at once. The scene keeps its event emitter across
    // battles, so this battle's pair goes when it shuts down.
    const frameStart = (): void => { this.stepping = true; };
    const frameEnd = (): void => {
      this.stepping = false;
      if (this.publishDue) this.publish();
    };
    this.events.on('preupdate', frameStart);
    this.events.on('postupdate', frameEnd);
    this.events.once('shutdown', () => {
      this.events.off('preupdate', frameStart);
      this.events.off('postupdate', frameEnd);
    });
    this.paintField();
    this.fx = new BattleFx(this, t, ctx.tuning.battle, () => this.speed(), () => this.publish());
    this.makeUnits();
    this.aim = this.add.graphics().setDepth(DEPTH.hud);
    this.sightMarks = this.add.graphics().setDepth(DEPTH.hud);
    this.makeTopBand();
    this.makeAugmentRow();
    this.makeAllyRow();
    const knobs = ctx.tuning.battle;
    const motion = { pace: (ms: number) => this.fx.ms(ms), outPx: knobs.boardOutPx, inPx: knobs.boardInPx, pulseScale: knobs.turnPulseScale, rested: () => this.publish() };
    this.board = new SkillBoard(this, t, SKILLS, SKILLS.cells, id => this.tapSkill(id), motion);
    // The ultimate arms and acts through the same tap rules as a skill cell.
    this.ultBtn = new UltButton(this, t, ULT, DEPTH.hud, id => this.tapSkill(id), motion);
    this.makeCutIn();
    this.makeVeil();
    this.refresh();
    if (this.broken) return;

    wipeIn(this, t, () => {
      this.ready = true;
      this.publish();
      // A tap meanwhile (AUTO, the pause, the augment list) is taken, but the first action waits for the band.
      this.fx.banner('전투 개시', t.colors.accent, () => {
        this.opening = false;
        this.next();
      });
    });
    this.publish();
  }

  // --- building ------------------------------------------------------------------------------

  /** The battle backdrop: the night with a darker ground below the feet line. */
  private paintField(): void {
    const t = this.theme, col = t.colors;
    addBackdrop(this, t, (g, v) => {
      g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.08))).fillRect(v.x, GROUND, v.w, v.y + v.h - GROUND);
      g.fillStyle(hexToInt(col.panelEdge), t.shape.frameLineAlpha).fillRect(v.x, GROUND, v.w, t.shape.edge);
    });
  }

  /** Figures for every unit on the field (UnitFigure); an enemy also gets its bar, number and name under it, and its badge. */
  private makeUnits(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    const enemies = this.state.units.filter(u => u.side === 'enemy');
    const order = ENEMY_ORDER[enemies.length] ?? enemies.map((_, i) => i % ENEMY_SLOTS.length);
    // Back row first, so the front row is drawn over it.
    const allies = this.state.units.filter(u => u.side === 'ally');
    // Up to three allies stand in one row of larger cards; four or five in two rows (battleLayout).
    const cards = allyCards(Math.min(allies.length, ALLY_CARDS.length));
    const drawOrder = [...allies].reverse();
    for (const u of [...drawOrder, ...enemies]) {
      const i = u.side === 'ally' ? allies.indexOf(u) : enemies.indexOf(u);
      const slot = u.side === 'ally' ? cards[i % cards.length] : ENEMY_SLOTS[order[i]];
      const name = u.side === 'ally' ? characterName(ctx.pack, u.defId) : ctx.pack.enemies[u.defId].name;
      const art = u.side === 'ally' ? battleArt(textureResolver(this.textures), u.defId) : null;
      const fig = new UnitFigure(this, t, u.uid, u.side, slot, name, this.fx.field, () => this.tapUnit(u.uid), art);
      if (u.hp <= 0) fig.setDown();
      if (u.side === 'enemy') {
        const text = addText(this, t, 'numberSmall', '', col.text).setOrigin(1, 0).setPosition(slot.x + slot.w, ENEMY_HP.y + ENEMY_HP.h + sp[1]).setDepth(DEPTH.hud);
        addText(this, t, 'caption', name, col.textDim).setOrigin(0, 0).setPosition(slot.x, ENEMY_HP.y + ENEMY_HP.h + sp[1]).setDepth(DEPTH.hud);
        const meter = new HpMeter(this, t, { x: slot.x, y: ENEMY_HP.y, w: slot.w, h: ENEMY_HP.h }, text, null, DEPTH.hud);
        this.bars.set(u.uid, { meter });
        this.makeBadge(u.uid, slot);
      }
      this.figures.set(u.uid, fig);
    }
  }

  /** An enemy's intent badge: a plate over its head with the icon and the number or word. */
  private makeBadge(uid: string, slot: Rect): void {
    const t = this.theme, col = t.colors;
    const rect = { x: slot.x + BADGE.dx, y: slot.y + BADGE.dy, w: BADGE.w, h: BADGE.h };
    const box = this.add.container(rect.x, rect.y).setDepth(DEPTH.hud).setVisible(false);
    const g = this.add.graphics();
    const text = addText(this, t, 'numberStat', '', col.danger).setOrigin(0, 0.5).setPosition(BADGE.h, BADGE.h / 2);
    box.add([g, text]);
    this.badges.set(uid, { box, g, text, rect, drawn: '', shown: false });
  }

  /** The top band: turn order, round, speed toggle, AUTO, pause. */
  private makeTopBand(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors;
    this.strip = new OrderStrip(this, t, ORDER, DEPTH.hud, ms => ms / this.speed(), ctx.tuning.battle.chipLeadScale);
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
      const card = new AllyCard(this, t, ALLY_ROW.x + i * (w + ALLY_ROW.gap), ALLY_ROW.y, w, ALLY_ROW.h, ctx.tuning.battle.lowHpRatio, this.meterPace(), true).setDepth(DEPTH.hud);
      this.cards.push(card);
    }
  }

  /**
   * The ultimate cut-in (CutIn): each ally's face in it, and each ally's ultimate on the button,
   * queued to be built over the first frames (update()).
   */
  private makeCutIn(): void {
    const ctx = getCtx(this);
    this.cutIn = new CutIn(this, this.theme, ctx.tuning.battle, DEPTH.cutin, textureResolver(this.textures), () => !this.paused, () => this.publish());
    const ults = this.state.units.flatMap(u => {
      const id = u.side === 'ally' ? ctx.pack.characters[u.defId].ultimate : undefined;
      return id ? [{ u, skill: ctx.pack.skills[id] }] : [];
    });
    this.cutIn.prepare(ults.map(({ u, skill }) => ({ uid: u.uid, charId: u.defId, name: characterName(ctx.pack, u.defId), skillName: skill.name })));
    this.ultBtn.prepare(ults.map(x => x.skill));
  }

  /** Builds the cut-in faces and the ultimate button's texts, a frame's budget at a time (none in the frame the battle was created in). */
  update(): void {
    if (this.createFrame) {
      this.createFrame = false;
      return;
    }
    if (this.leaving) return;
    const budget = getCtx(this).tuning.battle.buildBudgetMs;
    this.cutIn?.update(budget);
    this.ultBtn?.update(budget);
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

  /** How an hp readout plays a change at the battle's speed (HpMeter, AllyCard). */
  private meterPace(): MeterPace {
    const knobs = getCtx(this).tuning.battle;
    return { pace: ms => this.fx.ms(ms), holdMs: knobs.hpGhostHoldMs, steps: knobs.hpCountSteps };
  }

  /**
   * The hit beat (§3.8 two-beat HUD): only what the hit changed — the enemy bars drain and their
   * numbers count, the ally cards' bars and numbers too; who acts next is left as it was.
   */
  private refreshHp(): void {
    for (const [uid, b] of this.bars) {
      const u = this.unit(uid);
      b.meter.set(u.hp, u.stats.hp, this.theme.colors.danger, this.ready ? this.meterPace() : null);
    }
    this.paintCards(this.shownActor);
  }

  /** Re-reads the battle state into every readout: the hit beat's readouts and the turn's advance (the settle beat). */
  private refresh(): void {
    const t = this.theme, s = this.state;
    this.shownActor = s.result === 'ongoing' ? s.turnQueue[0] ?? null : null;
    this.refreshHp();
    this.paintIntents();
    this.paintOrder();
    this.roundText.setText(`R${String(s.round).padStart(2, '0')}`);
    // "/30" after the round, on its baseline, smaller.
    this.roundLimit.setPosition(this.roundText.x + this.roundText.width + t.space[1], this.roundText.y + t.text.numberLarge.size - t.text.numberSmall.size);
    this.paintBoard();
    this.slow.setSelected(!this.session.fast);
    this.fast.setSelected(this.session.fast);
    this.autoBtn.setSelected(this.session.auto);
    this.pauseBtn.setSelected(this.paused);
    this.veil.setVisible(this.paused);
  }

  /**
   * Ally cards: the party in run order (members who fell in an earlier battle show 0); `actor`'s
   * card has risen; a member with an ultimate shows its gauge (one who fell earlier, the gauge it kept).
   */
  private paintCards(actor: string | null): void {
    const ctx = getCtx(this), s = this.state;
    // Each member's gauge as it stands: a member who sat this battle out shows the one it kept.
    const ults = ultAfterBattle(this.session.rs, s.units.filter(u => u.side === 'ally'));
    this.session.rs.party.forEach((id, i) => {
      const u = s.units.find(x => x.side === 'ally' && x.defId === id);
      const card = this.cards[i];
      if (!card) return;
      const gauge = ctx.pack.characters[id].ultimate !== undefined ? { ult: ults[id] ?? 0, ultMax: ctx.tuning.ultMax } : {};
      card.show({
        name: characterName(ctx.pack, id), char: id, hp: u?.hp ?? 0, max: u?.stats.hp ?? ctx.pack.characters[id].base.hp,
        guard: u?.guard, acting: u !== undefined && u.uid === actor, ...gauge,
      });
    });
    for (let i = this.session.rs.party.length; i < this.cards.length; i++) this.cards[i].show(null);
  }

  /**
   * Intent badges and the dashed lines to their targets (living enemies, ongoing battle), and the
   * armed skill's gold sights. Once the fight runs a badge grows in (badgeIn from config
   * fxBadgeInScale) and leaves (panelOut), a changed number punches (numberPunch from
   * fxNumberPunchScale), and changed lines or sights fade in (aimIn): each only when it changes.
   */
  private paintIntents(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sh = t.shape;
    // The lines to draw: from each attacking badge to the allies it aims at.
    const lines: { from: Rect; to: string }[] = [];
    const m = t.motion, knobs = ctx.tuning.battle, moving = this.ready;
    for (const [uid, b] of this.badges) {
      const u = this.unit(uid);
      const iv = u.hp > 0 && this.state.result === 'ongoing' ? this.intent(uid) : null;
      this.showBadge(b, iv !== null, moving);
      if (!iv) continue;
      const edge = iv.kind === 'attack' ? col.danger : iv.kind === 'heal' ? col.accent2 : col.panelEdge;
      if (b.drawn !== iv.kind) {
        const g = b.g, outer = platePoints(BADGE.w, BADGE.h, sh.plateCut);
        b.drawn = iv.kind;
        g.clear();
        g.fillStyle(hexToInt(edge)).fillPoints(vecs(outer), true);
        g.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
        drawIcon(g, t, iv.kind === 'attack' ? 'sword' : iv.kind === 'heal' ? 'cross' : 'shield', BADGE.h / 2, BADGE.h / 2, BADGE.h / 2, edge === col.panelEdge ? col.text : edge);
      }
      const word = iv.kind === 'attack' ? String(iv.damage ?? '') : iv.kind === 'heal' ? '회복' : '방어';
      if (moving && b.text.text !== '' && b.text.text !== word) {
        this.tweens.killTweensOf(b.text);
        b.text.setScale(knobs.numberPunchScale);
        this.tweens.add({ targets: b.text, scale: 1, duration: this.fx.ms(m.numberPunch.ms), ease: m.numberPunch.ease });
      }
      b.text.setText(word);
      setTextColor(b.text, iv.kind === 'attack' ? col.danger : col.text);
      // The targeting line: from under the badge to the head of each ally it aims at.
      if (iv.kind === 'attack') for (const target of iv.targets) if (this.figures.has(target)) lines.push({ from: b.rect, to: target });
    }
    const sights = this.armed ? this.validTargets(ctx.pack.skills[this.armed]).map(u => u.uid) : [];
    this.paintLines(lines, moving);
    this.paintSights(sights, moving);
  }

  /**
   * The targeting lines, redrawn only when a line changes (a badge's target): then, once the fight
   * runs, they fade in over aimIn. Unchanged lines stay as they are.
   */
  private paintLines(lines: readonly { from: Rect; to: string }[], moving: boolean): void {
    const t = this.theme, col = t.colors, m = t.motion;
    const key = lines.map(l => `${l.from.x}>${l.to}`).join(',');
    if (key === this.aimDrawn) return;
    this.aimDrawn = key;
    this.linesDrawn++;
    this.aim.clear();
    this.fadeIn(this.aim, moving, m.aimIn);
    for (const { from, to } of lines) {
      const f = this.figures.get(to)!;
      // The sight sits on the top edge of the ally's card, over the head.
      const head = { x: f.slot.x + f.slot.w / 2, y: f.slot.y + AIM.sight };
      drawDashed(this.aim, { x: from.x + from.w / 2, y: from.y + from.h }, head, AIM.width, AIM.dash, AIM.gap, col.danger);
      drawDiamond(this.aim, t, head.x, head.y, AIM.sight, col.danger, false);
    }
  }

  /** The armed skill's valid targets get a gold sight (fading in over aimIn); disarmed, they go at once. */
  private paintSights(sights: readonly string[], moving: boolean): void {
    const t = this.theme;
    if (sights.join(',') === this.sighted.join(',')) return;
    this.sighted = [...sights];
    this.sightMarks.clear();
    this.fadeIn(this.sightMarks, moving && sights.length > 0, t.motion.aimIn);
    for (const uid of sights) {
      const f = this.figures.get(uid)!;
      drawDiamond(this.sightMarks, t, f.slot.x + f.slot.w / 2, f.slot.y + f.slot.h / 2, AIM.sight * 2, t.colors.gold, false);
    }
  }

  /** Shows `g` at once, or (with `moving`) from transparent over the motion `m` at the battle's speed. */
  private fadeIn(g: Phaser.GameObjects.Graphics, moving: boolean, m: { ms: number; ease: string }): void {
    this.tweens.killTweensOf(g);
    g.setAlpha(moving ? 0 : 1);
    if (moving) this.tweens.add({ targets: g, alpha: 1, duration: this.fx.ms(m.ms), ease: m.ease });
  }

  /** A badge comes (grows in over badgeIn) or goes (fades over panelOut); before the fight runs it just shows or hides. */
  private showBadge(b: { box: Phaser.GameObjects.Container; shown: boolean }, on: boolean, moving: boolean): void {
    if (on === b.shown) return;
    b.shown = on;
    const m = this.theme.motion, box = b.box;
    this.tweens.killTweensOf(box);
    if (!moving) {
      box.setVisible(on).setAlpha(1).setScale(1);
      return;
    }
    if (on) {
      box.setVisible(true).setAlpha(0).setScale(getCtx(this).tuning.battle.badgeInScale);
      this.tweens.add({ targets: box, alpha: 1, scale: 1, duration: this.fx.ms(m.badgeIn.ms), ease: m.badgeIn.ease });
    } else {
      this.tweens.add({ targets: box, alpha: 0, duration: this.fx.ms(m.panelOut.ms), ease: m.panelOut.ease, onComplete: () => box.setVisible(false) });
    }
  }

  /** The turn order strip (OrderStrip): the queue while the fight goes on, empty once it is over. */
  private paintOrder(): void {
    const ctx = getCtx(this), s = this.state;
    const q = s.result === 'ongoing' ? s.turnQueue : [];
    this.strip.show(q.map(uid => {
      const u = this.unit(uid);
      return { uid, side: u.side, name: u.side === 'ally' ? characterName(ctx.pack, u.defId) : ctx.pack.enemies[u.defId].name };
    }), this.ready || this.strip.head !== null);
  }

  /**
   * The skill board: the acting ally's skills; while others act, dimmed, the next ally's in this
   * round — or, with no ally left in the round (the enemies close it), the ally the board showed
   * last while it stands, else the first ally standing, so the board does not empty and refill
   * every round. Over it the ultimate button while the shown ally's gauge is full (taking taps on
   * the same terms; dimmed with the board). While the player's turn waits with nothing armed, the
   * usable cells and the button pulse.
   */
  private paintBoard(): void {
    const ctx = getCtx(this), s = this.state;
    const actor = s.turnQueue[0] ? this.unit(s.turnQueue[0]) : null;
    const last = this.boardAlly !== null ? this.unit(this.boardAlly) : undefined;
    const shown = (actor?.side === 'ally' ? actor : s.turnQueue.map(uid => this.unit(uid)).find(u => u.side === 'ally'))
      ?? (last && last.hp > 0 ? last : s.units.find(u => u.side === 'ally' && u.hp > 0))
      ?? null;
    this.boardAlly = shown?.uid ?? null;
    if (!shown) {
      this.ultBtn.show(null, this.ready);
      return this.board.show([], this.ready);
    }
    const mine = shown === actor && this.awaiting && !this.paused;
    const waiting = mine && this.armed === null;
    this.board.show(ctx.pack.characters[shown.defId].skills.map(id => {
      const cd = shown.cooldowns[id] ?? 0;
      return { skill: ctx.pack.skills[id], cooldown: cd, enabled: mine && cd === 0, armed: this.armed === id };
    }), this.ready, waiting);
    const ult = ctx.pack.characters[shown.defId].ultimate;
    const full = ult !== undefined && s.result === 'ongoing' && canUltimate(s, shown.uid, ctx.pack, ctx.tuning);
    this.ultBtn.show(full ? { skill: ctx.pack.skills[ult], enabled: mine, armed: this.armed === ult } : null, this.ready, waiting);
  }

  // --- the turn loop -------------------------------------------------------------------------

  /** Moves the fight on: ends it, waits for the player, or plays the next automatic turn (not while the battle opens). */
  private next(): void {
    if (this.opening || this.ended || this.leaving || this.busy || this.paused || this.modal || this.gapTimer) return;
    const ctx = getCtx(this), s = this.state;
    if (s.result !== 'ongoing') return this.finish();
    const actor = this.unit(s.turnQueue[0]);
    if (actor.side !== this.side) return this.turnBand(actor.side);
    const knobs = ctx.tuning.battle, fig = this.figures.get(actor.uid)!;
    if (this.waitsForPlayer()) {
      this.awaiting = true;
      this.afterBand = false;
      fig.ready(true, knobs.readyScale, ms => this.fx.ms(ms));
      this.refresh();
      this.publish();
      return;
    }
    this.awaiting = false;
    this.armed = null;
    this.refresh();
    // The gap reads as anticipation: the actor takes its ready pose. Right after a band, none.
    fig.ready(true, knobs.readyScale, ms => this.fx.ms(ms));
    const gap = this.afterBand ? 0 : this.fx.ms(knobs.turnGapMs);
    this.afterBand = false;
    this.gapTimer = this.fx.wait(gap, () => {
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

  /** The current actor is an ally with a usable skill (or a full gauge) and AUTO is off: its turn is the player's. */
  private waitsForPlayer(): boolean {
    const ctx = getCtx(this), actor = this.unit(this.state.turnQueue[0]);
    if (actor.side !== 'ally' || this.session.auto) return false;
    return ctx.pack.characters[actor.defId].skills.some(id => (actor.cooldowns[id] ?? 0) === 0)
      || canUltimate(this.state, actor.uid, ctx.pack, ctx.tuning);
  }

  /**
   * The 턴 전환 띠 (§3.8): the turn passes to `side`. The fight goes on as the band starts to
   * leave: the next actor moves under it, with no gap (C3 of the battle feel findings).
   */
  private turnBand(side: Unit['side']): void {
    const col = this.theme.colors, enemy = side === 'enemy';
    this.side = side;
    this.busy = true;
    this.awaiting = false;
    this.armed = null;
    this.refresh();
    this.fx.banner(enemy ? '적의 차례' : '아군의 차례', enemy ? col.danger : col.accent, () => this.publish(), 'turn', () => {
      this.busy = false;
      this.afterBand = true;
      this.next();
      this.publish();
    });
    this.publish();
  }

  /**
   * Plays one action from the current state to `next` (§3.8 rhythm, battleRhythm actionBeats):
   * wind-up and strike; the hit (popups, sparks, flash, shake) and the true hit-stop, with the HUD
   * brought up to date on the next frame inside the hold; then knockback or the fall, the actor
   * settles home and the loop goes on. An ultimate plays its cut-in instead of the wind-up (cutin()).
   */
  private play(next: BattleState): void {
    const t = this.theme, m = t.motion, knobs = getCtx(this).tuning.battle;
    const prev = this.state, events = next.log.slice(prev.log.length);
    const actorUid = prev.turnQueue[0];
    this.busy = true;
    this.awaiting = false;
    this.armed = null;
    const fig = this.figures.get(actorUid)!, home = fig.home, ms = (v: number): number => this.fx.ms(v);
    const toward = fig.side === 'ally' ? 1 : -1; // allies stand left and strike right
    const first = events.find(e => (e.t === 'damage' || e.t === 'heal') && e.src === actorUid);
    // A strike goes toward the enemies; a self or heal skill is a hop up from a dip.
    const strikes = first?.t === 'damage';
    const back = strikes ? { x: home.x - toward * knobs.windUpPx } : { y: home.y + knobs.windUpPx / 2 };
    const out = strikes ? { x: home.x + toward * knobs.lungePx } : { y: home.y - knobs.lungePx / 2 };
    this.refresh();
    this.tweens.killTweensOf(fig.box);
    if (events.some(e => e.t === 'ultimate' && e.src === actorUid)) return this.cutin(next, fig, events, out);
    this.tweens.add({
      targets: fig.box, ...back, scale: knobs.readyScale, duration: ms(m.windUp.ms), ease: m.windUp.ease,
      onComplete: () => this.tweens.add({
        targets: fig.box, ...out, duration: ms(m.strike.ms), ease: m.strike.ease, onComplete: () => this.impact(next, fig, events),
      }),
    });
  }

  /**
   * The ultimate (spec 2026-12-20-battle-ultimate §2): the actor takes its ready pose while the
   * cut-in plays (CutIn, cutinBeats); as the band leaves it strikes to `out`, and the hit lands as
   * the band has gone — at once, the actor at the end of its strike, when a tap skips the cut-in.
   */
  private cutin(next: BattleState, fig: UnitFigure, events: BattleState['log'], out: { x?: number; y?: number }): void {
    const ctx = getCtx(this), m = this.theme.motion, knobs = ctx.tuning.battle;
    const beats = cutinBeats(m, this.speed()), home = fig.home;
    this.tweens.add({ targets: fig.box, scale: knobs.readyScale, duration: this.fx.ms(m.ready.ms), ease: m.ready.ease });
    this.cutIn.play(fig.uid, ctx.pack.characters[this.unit(fig.uid).defId].ultimate ?? '', beats, {
      out: () => this.tweens.add({ targets: fig.box, ...out, duration: Math.max(1, beats.out), ease: m.strike.ease }),
      hit: skipped => {
        if (skipped) {
          this.tweens.killTweensOf(fig.box);
          fig.box.setPosition(out.x ?? home.x, out.y ?? home.y).setScale(knobs.readyScale);
        }
        this.impact(next, fig, events, true);
      },
    });
  }

  /**
   * The hit lands (play()): effects now, the HUD on the next frame, all inside the hit-stop. An
   * ultimate's hit shakes harder (config fxCutinShakeMs/Px) and its numbers punch in bigger
   * (fxCutinPunchScale).
   */
  private impact(next: BattleState, fig: UnitFigure, events: BattleState['log'], ultimate = false): void {
    const t = this.theme, col = t.colors, m = t.motion, knobs = getCtx(this).tuning.battle;
    const ms = (v: number): number => this.fx.ms(v), beats = actionBeats(m, this.speed());
    this.state = next;
    const popups = popupsOf(events);
    const struck = new Set<UnitFigure>();
    popups.forEach((p, i) => {
      const f = this.figures.get(p.dst)!;
      this.fx.popup(f.center.x, f.center.y, p, i * m.stagger.ms, m.hitStop.ms, ultimate ? knobs.cutinPunchScale : undefined);
      if (p.style === 'heal') return;
      this.fx.burst(f.center.x, f.center.y, p.style === 'crit' ? col.accent : p.style === 'reflect' ? col.gold : col.text);
      this.fx.flash(f.body, ms(m.hitFlash.ms));
      if (f !== fig) struck.add(f);
    });
    if (popups.some(p => p.style !== 'heal')) this.fx.shake(ultimate ? 'ultimate' : popups.some(p => p.style === 'crit') ? 'crit' : 'hit');
    if (ultimate) this.ultHits += 1;
    // The hit beat of the HUD comes on the scene clock's next frame, inside the hold (P3: the hit's
    // frame stays light): only the hp readouts move, and a struck ally's card flinches.
    const hurt = new Set(popups.filter(p => p.style !== 'heal').map(p => this.unit(p.dst)).filter(u => u.side === 'ally').map(u => u.defId));
    this.time.delayedCall(0, () => {
      this.refreshHp();
      this.session.rs.party.forEach((id, i) => { if (hurt.has(id)) this.cards[i]?.flinch(knobs.flinchPx, knobs.flinchSwings); });
      this.publish();
    });
    this.fx.freeze([fig.box, ...[...struck].map(f => f.box)], beats.hitStop, () => {
      // The settle beat: the turn moves on in the HUD (strip, cards, board, intents).
      this.refresh();
      // Every unit now at 0 hp falls; a struck one that stands is knocked back.
      let fell = false;
      for (const f of this.figures.values()) {
        if (f.down || this.unit(f.uid).hp > 0) continue;
        f.fall(knobs.koSinkPx, ms);
        fell = true;
      }
      for (const f of struck) if (!f.down) f.knockback(f.side === 'ally' ? -1 : 1, knobs.knockbackPx, ms);
      if (!fig.down) {
        const home = fig.home;
        this.tweens.add({ targets: fig.box, x: home.x, y: home.y, scale: 1, duration: ms(m.settle.ms), ease: m.settle.ease });
      }
      // The loop goes on once the actor is home (and a fallen unit has sunk: the 승리 band waits for the KO).
      this.fx.wait(Math.max(beats.release - beats.impact - beats.hitStop, fell ? ms(m.koSink.ms) : 0), () => {
        this.busy = false;
        this.next();
        this.publish();
      });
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
    // 피로도 (spec 2026-12-21-lobby-care-overheat §2): every ally who fought, won or lost.
    const tired = foughtBattle(this.session.rs, battleFatigue(s, ctx.tuning));
    const rs = onBattleEnd(tired, won ? 'win' : 'lose', hpAfterBattle(tired, allies), ctx.pack, ctx.rng, ultAfterBattle(tired, allies));
    this.session = { ...this.session, rs, dealt };
    setRun(this, this.session);
    this.nextScene = rs.status === 'pick' ? 'Augment' : rs.status === 'battle' ? 'Run' : 'Result';
    this.refresh();
    this.publish();
    // The augment pick is built while the band plays, a little each frame, hidden (P5).
    if (this.nextScene === 'Augment') this.scene.launch('Augment', { over: this.scene.key });
    this.fx.banner(won ? '승리' : '패배', won ? t.colors.gold : t.colors.danger, () => {
      this.leaving = true;
      this.publish();
      if (this.nextScene === 'Augment') this.openAugment();
      else wipeTo(this, t, this.nextScene!);
    }, 'result');
  }

  /**
   * §3.9: the augment pick opens over this battle. It was launched as the 승리 band started and
   * built while the band played (finish()); now it shows. The battle stays drawn under the pick's
   * scrim, paused (no updates, no input); the pick stops it when it leaves (AugmentScene).
   */
  private openAugment(): void {
    this.input.enabled = false;
    this.stepping = false;
    this.publish(); // the scene pauses next: no frame end will publish for it
    (this.scene.get('Augment') as AugmentScene).open();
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

  /** A skill cell or the ultimate button: self / all-enemy skills act at once; one-target skills arm (again disarms). */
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
   * otherwise stop the game loop with no way out of this screen. Once per battle. `begun` is false
   * when the battle never started: `state` is then none (or the battle before's), and nobody tires.
   */
  private fail(e: unknown, begun = true): void {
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
    // A battle given up still tires those who fought it.
    const fought = begun ? foughtBattle(rs, battleFatigue(this.state, ctx.tuning)) : rs;
    if (rs.status === 'battle') setRun(this, { ...this.session, rs: onBattleEnd(fought, 'lose', {}, ctx.pack, ctx.rng) });
    wipeTo(this, this.theme, 'Result');
  }

  // --- checks --------------------------------------------------------------------------------

  /** Publishes the battle's summary for the checks (inside a frame: once, at its end). */
  private publish(): void {
    if (!this.state) return;
    if (this.stepping) {
      this.publishDue = true;
      return;
    }
    this.publishDue = false;
    const ctx = getCtx(this), s = this.state, rs = this.session.rs;
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    const rect = (f: UnitFigure): Rect => ({ ...f.slot });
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
      units: s.units.map(u => ({ uid: u.uid, defId: u.defId, side: u.side, hp: u.hp, max: u.stats.hp, guard: u.guard, ult: u.ult })),
      art: {
        figures: Object.fromEntries([...this.figures].map(([uid, f]) => [uid, f.art])),
        cards: this.cards.map(c => c.portraitArt),
      },
      ultimate: {
        max: ctx.tuning.ultMax, carried: { ...this.carried }, cutin: this.cutIn?.current ?? null,
        played: this.cutIn?.played ?? 0, skipped: this.cutIn?.skipped ?? 0, hits: this.ultHits,
      },
      intents: [...this.badges].filter(([uid]) => this.unit(uid).hp > 0 && s.result === 'ongoing').flatMap(([uid, b]) => {
        const iv = this.intent(uid);
        return iv ? [{ ...iv, badge: { ...b.rect }, text: b.text.text, visible: b.box.visible }] : [];
      }),
      auto: this.session.auto,
      speed: this.speed(),
      result: s.result,
      next: this.nextScene,
      band: this.fx ? this.fx.band : null,
      order: { head: this.strip.head, ins: this.strip.ins, overflow: this.strip.overflow },
      aim: { drawn: this.linesDrawn, alpha: this.aim.alpha, sights: [...this.sighted] },
      fx: this.fx ? structuredClone(this.fx.counts) : null,
      // Listeners on this scene's frame events: each battle takes its own away when it ends.
      frameListeners: { preupdate: this.events.listenerCount('preupdate'), postupdate: this.events.listenerCount('postupdate') },
      targets: {
        auto: btn(this.autoBtn), slow: btn(this.slow), fast: btn(this.fast), pause: btn(this.pauseBtn),
        skills: this.board.targets().filter(c => c.id !== null),
        ult: this.ultBtn?.target() ?? null,
        enemies: Object.fromEntries([...this.figures.values()].filter(f => f.side === 'enemy').map(f => [f.uid, rect(f)])),
        allies: Object.fromEntries([...this.figures.values()].filter(f => f.side === 'ally').map(f => [f.uid, rect(f)])),
      },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
