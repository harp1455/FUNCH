// Battle — the turn-based fight (docs/ui/ui-direction.md §3.8; specs 2026-12-22-battle-break-design
// and 2026-12-20-battle-ultimate). The place is drawn or painted behind it all (ui/stage.ts). The
// party stands left as cards with their own hp, gauge and stance (AllyFigure); the enemies stand
// free on the right (FoeFigure), each with its next action over its head (IntentBadge) and its
// name, weaknesses, hp and 자세 under its feet (EnemyPlate). Eye path: the badges (this turn's
// threat) → the dashed lines down to the allies they aim at → the weaknesses → the skill cells.
//   HUD       who acts (ActorPanel), the team's 열기 (HeatMeter), a hint line or the 전원 협공
//             button (Rally.ts), four skill cells (SkillBoard) and the ultimate (UltButton).
//   turns     an ally's turn waits for the player (AUTO off) with his basic attack already armed and
//             aimed (battleAuto bestTarget). Tapping a skill arms it: every enemy it could hit shows
//             what it would do there. Tapping an enemy — or the armed skill again, for the aimed
//             one — acts. Enemy turns, and every turn with AUTO on, play by core autoAct after
//             config battleTurnGapMs.
//   협공      a broken enemy opens it: the button plays the cut-in, then every ally strikes in turn.
//             It costs no turn.
//   막기      an enemy that gathered strength strikes big: a ring closes on the allies it will hit
//             (AUTO too: AUTO only picks actions), and a tap as it meets the mark turns the blow
//             aside (BlockRing). Untapped, it goes as the setting 막기 판정 says: 직접 and 넉넉하게
//             (wider windows) miss, 자동 is 'good' (spec 2026-12-26-battle-teaching §3).
//   안내      (spec 2026-12-26-battle-teaching §1) the first time a rule's moment comes on this
//             device — a weakness to strike, 전원 협공 open, a full gauge, 열기, the first 막기 ring —
//             the fight holds under a guide card (GuideCard) that lights the places it is about; the
//             first ring after the 막기 guide is a slow practice that closes once more on a miss.
//             AUTO's first use shows a note instead. Seen guides are kept on the device
//             (platform/guidesSeen.ts, one list a launch: seenGuides.ts); the checks turn guides off (window.__funchGuide false).
//   rhythm    (§3.3, §3.8; battleRhythm actionBeats) the actor takes its ready pose (motion ready),
//             winds up (windUp, config fxWindUpPx back) and strikes (strike, fxLungePx toward the
//             enemies). The hit lands: the number punches in, the blow's mark and sparks fly, the
//             target flashes white and the field shakes (the HUD stays still) while attacker, target
//             and sparks hold still for hitStop — the true hit-stop, longer when an enemy breaks
//             (config fxBreakHoldMs); the HUD catches up on the scene clock's next frame, inside the
//             hold. Then the target is knocked back (knockback, recover; a fallen one sinks:
//             koSink), the actor settles home (settle) and the next actor moves; the popups float on
//             over it. When the turn passes to the other side the 12° 턴 전환 띠 crosses the field
//             first — 적의 차례, or 아군의 차례 when it comes back (the fight opens on the player's
//             side, so an enemy moving first gets 적의 차례 right after 전투 개시); the next actor
//             moves as the band leaves. Between automatic actions there is a short gap (config
//             battleTurnGapMs) in which the actor takes its ready pose. 2× divides every battle
//             effect time by config battleFastScale; button presses and the 막기 ring keep their
//             pace. Every wait runs on the scene's tween clock (battleFx wait()) but the hit beat's,
//             which is one frame on the scene clock (time.delayedCall(0)).
//   ultimate  its button holds the acting ally's fighting picture, lit from below by his gauge; full,
//             it glows and is armed like a skill. The action plays as the cut-in (CutIn) and lands
//             as a big hit (config fxCutinShakeMs/Px, numbers from fxCutinPunchScale); a tap after
//             skipGuard skips to the hit. AUTO with config ultAuto uses a full gauge first.
//   pause     the pause plate holds the fight at the next action (the one under way finishes; a 막기
//             ring stops where it is) and greys the field under the pause panel (PausePanel: 계속,
//             막기 판정, 전투 도움말, this run's augments, 토벌 포기) until 계속 or the plate again; the
//             augment descriptions hold it too. While held, the skill board and the units take no
//             taps (an armed skill stays armed).
//   AUTO off  turned off in the gap before an ally's automatic action, the action does not play:
//             that ally's turn waits for the player.
//   end       a won battle carries every member's hp (core hpAfterBattle — the fallen as 0) into
//             onBattleEnd and rests them (restBetween); the run goes on to the augment pick, the run
//             hub (nothing left to offer) or the result after the last battle; a lost battle ends the
//             run (result), and so does 토벌 포기 on the pause panel; either leaves on the run session
//             why (core lossCause, worn for a fight given up) and whether AUTO was on, for the
//             result's tip (spec 2026-12-26-battle-teaching §5). The augment pick opens over this screen (§3.9): it is launched as the
//             승리 band starts and built, hidden, while the band plays (battle feel findings P5), then
//             opens when the band has passed; the battle stays drawn, paused, under the pick's scrim,
//             and the pick stops it when it leaves.
//   sound     (spec 2026-12-30-sound-design rule 12, PR 3) every band, every landed blow by its kind
//             (battleSound hitCue; 협공's too), the 막기 ring (BlockRing), the cut-ins (CutIn,
//             RallyCut: a skip cuts their effects short), 자세 붕괴 once an action and a fall once a
//             drop sound their effect (ui/soundCue.ts); once the battle is leaving (토벌 포기, the rules
//             failing) blows still landing sound nothing, and as the screen ends the cut-ins' effects
//             are cut. A skill cell's or the ultimate's arming tap and the augment row's tap sound
//             the tap; the tap that acts (the armed cell again, a unit, 전원 협공) sounds the action
//             instead, but one that uses a guard or a heal, which strikes no blow, sounds the tap.
//             The 일시정지 plate sounds the tap only when it pauses or goes on (not once the battle
//             has ended, the 승리 / 패배 band playing).
//   guard     a run whose party has nobody left standing never opens a battle (R31): it is
//             settled as lost and the result opens (startBattle with no ally would throw). Last
//             resort: if the battle rules throw anyway (startBattle, act/autoAct, an intent), the
//             error is logged (console.error), the run is settled as lost and the result opens —
//             the screen never freezes.
// Started without a run in progress (?scene=Battle) it begins the default run's first battle.
import * as Phaser from 'phaser';
import {
  act, canRally, canUltimate, canUse, comingUp, gathering, intentOf, isDown, previewHit, rally, startBattle, ultimateOf, unitOf, type BattleState, type Block, type Unit,
} from '../core/battle';
import { autoAct, autoMove, bestTarget, enemyTarget } from '../core/battleAuto';
import { GUIDES, GUIDE_POOLS, allyMoment, dueGuide, guideOf, guidePool, lossCause, type GuideId } from '../core/battleGuide';
import { damageBySource, intentView, popupsOf, sayableTraits, splitHits, wordsOf, type IntentView, type WordView } from '../core/battleView';
import { battleFatigue } from '../core/care';
import { battleTally } from '../core/grade';
import { learnText, levelOf } from '../core/growth';
import { castOf } from '../core/content';
import { characterName } from '../core/labels';
import { linePool, pickLine } from '../core/lines';
import { perksOf } from '../core/perks';
import { alliesFor, foughtBattle, hpAfterBattle, onBattleEnd, restBetween, ultAfterBattle } from '../core/run';
import type { Settings } from '../core/settings';
import { cueNames, type SfxKey } from '../core/sound';
import { personalizeLine } from '../core/text';
import type { ContentPack, SkillDef } from '../core/types';
import type { SeenGuides } from '../platform/guidesSeen';
import { battleArt, faceArt, textureResolver } from '../ui/art';
import { pictureOf } from '../ui/bake';
import { elementColor, typeColor } from '../ui/battleMarks';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, viewArea, type Rect } from '../ui/layout';
import { drawCrest } from '../ui/marks';
import type { Modal } from '../ui/Modal';
import { chevronPoints } from '../ui/shapes';
import { addEmbers, addStage, foeLook } from '../ui/stage';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { soundCue, type CueHandle } from '../ui/soundCue';
import { showToast } from '../ui/Toast';
import { wipeIn, wipeTo } from '../ui/wipe';
import { ActorPanel } from './ActorPanel';
import { rarityColor } from './augmentLook';
import type { AugmentScene } from './AugmentScene';
import { BlockRing, PLAIN_RING, type RingWay } from './BlockRing';
import type { MeterPace } from './HpMeter';
import { openAugmentInfo } from './augmentInfo';
import { BattleFx } from './battleFx';
import { BAND_CUES, hitCue, rallyCue } from './battleSound';
import { ALLY_CARDS, AUG_ROW, HUD, formation, allyCards, cardFrame, enemyPlate, enemySlots, intentBadge } from './battleLayout';
import { actionBeats, cutinBeats, ringFloor } from './battleRhythm';
import { commitSettings, getCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { CutIn } from './CutIn';
import { EnemyPlate } from './EnemyPlate';
import { GuideCard } from './GuideCard';
import { HeatMeter } from './HeatMeter';
import { publishState } from './hookState';
import { IntentBadge } from './IntentBadge';
import { OrderStrip, chipTexture } from './OrderStrip';
import { PausePanel, openGuideHelp } from './PausePanel';
import { RallyButton, RallyCut } from './Rally';
import { getRun, sessionFor, setRun, type RunLoss, type RunSession } from './runSession';
import { EVERY_GUIDE, guidesOn, seenGuides } from './seenGuides';
import { SkillBoard, type SkillCellView } from './SkillBoard';
import { uiBounds } from './uiBounds';
import { UltButton } from './UltButton';
import { reachable, type BackHandler } from './backRoute';
import { AllyFigure, FoeFigure, type UnitFigure } from './UnitFigure';

// §3.8 layout (world px); the field's slots and the bottom HUD are in battleLayout.ts.
const ORDER = { x: 510, y: 10, w: 870, h: 80, chipW: 86, chipH: 64, nowW: 108, nowH: 80, band: 6 } as const;
const ROUND = { x: 207, y: 26 } as const;
/** The speed toggle: two plate halves (1× and 2×) side by side, space[2] apart. */
const SPEED = { x: 1400, y: 16, w: 200, h: 64 } as const;
const AUTO = { x: 1616, y: 16, w: 152, h: 64 } as const;
const PAUSE = { x: 1784, y: 16, w: 64, h: 64 } as const;
/** §3.8 targeting line: 3px, 14 on / 8 off, and the sight diamond's radius over the target's head. */
const AIM = { width: 3, dash: 14, gap: 8, sight: 12 } as const;
/** The numbers of a skill of several blows fan out over the target: this far apart, at most this wide, one up one down. */
const BLOWS = { dx: 134, w: 490, dy: 50 } as const;
/** Draw order: the field, then the HUD, the cut-ins (over the effects), the pause veil, the controls above the veil, the guide card over all (under popups). */
const DEPTH = { hud: 10, ring: 70, cutin: 80, veil: 900, controls: 950, guide: 960 } as const;
/** The place a run with no `stage` of its own is fought in. */
const DEFAULT_STAGE = 'redevelopment';
/** The highest line a word over a unit starts on (world px): a big one's plate is taller. */
const WORD_TOP = { big: 148, small: 110 } as const;
/** The first 막기 practice's lines over the ring (spec 2026-12-26-battle-teaching §3). */
const PRACTICE = { caption: '원에 닿을 때 누르기', again: '한 번 더' } as const;
/** The characters who say a line in a guide pool (their faces go on the guide card), by id. */
function guideSpeakers(pack: ContentPack): string[] {
  const cast = castOf(pack), ids = new Set<string>();
  for (const pool of GUIDE_POOLS) for (const l of linePool(pack, pool)) {
    const id = l.speaker ? cast[l.speaker] : undefined;
    if (id && pack.characters[id]) ids.add(id);
  }
  return [...ids];
}

/** The battle screen. */
export class BattleScene extends Phaser.Scene implements BackHandler {
  private theme!: Theme;
  private session!: RunSession;
  private state!: BattleState;
  private ready = false;
  private leaving = false;
  /** An action's effects are playing. */
  private busy = false;
  /** An ally's turn is waiting for the player. */
  private awaiting = false;
  /** The skill picked and waiting to be used (the acting ally's basic attack until another is). */
  private armed: string | null = null;
  /** The unit the armed one-target skill goes to when its cell is tapped again. */
  private aimed: string | null = null;
  private paused = false;
  private ended = false;
  /** The battle rules threw: the run was settled as lost (fail()). */
  private broken = false;
  /** The battle is opening (the wipe, then the 전투 개시 band): the fight starts once the band has gone. */
  private opening = true;
  private nextScene: 'Augment' | 'Run' | 'Result' | null = null;
  /** The allies in their card slots' order (battleLayout allyCards), and the place they fight in. */
  private places: string[] = [];
  private place = DEFAULT_STAGE;
  /** The texture the backdrop shows: the place's picture or its drawing (ui/stage.ts stageTexture). */
  private backdrop = '';
  private figures = new Map<string, UnitFigure>();
  private allies = new Map<string, AllyFigure>();
  private foes = new Map<string, FoeFigure>();
  private plates = new Map<string, EnemyPlate>();
  private badges = new Map<string, IntentBadge>();
  /** The enemies' targeting lines (red dashes and diamonds). */
  private aim!: Phaser.GameObjects.Graphics;
  /** The armed skill's gold sights: their own layer, so arming never touches the lines. */
  private sightMarks!: Phaser.GameObjects.Graphics;
  /** What the targeting lines were last drawn for, so unchanged lines are kept. */
  private aimDrawn = '';
  /** How many times the targeting lines were drawn (each time they fade in), for the checks. */
  private linesDrawn = 0;
  /** The units the armed skill's gold sights are on (as last drawn), and what they were drawn for. */
  private sighted: string[] = [];
  private sightKey = '';
  private strip!: OrderStrip;
  private roundText!: Phaser.GameObjects.Text;
  private roundLimit!: Phaser.GameObjects.Text;
  /** The run's battle index this fight is (rs.index moves on when the battle ends). */
  private index = 0;
  private panel!: ActorPanel;
  private heat!: HeatMeter;
  private hint!: Phaser.GameObjects.Container;
  private hintText!: Phaser.GameObjects.Text;
  private rallyBtn!: RallyButton;
  private rallyCut!: RallyCut;
  private ring!: BlockRing;
  private board!: SkillBoard;
  private fx!: BattleFx;
  private slow!: Button;
  private fast!: Button;
  private autoBtn!: Button;
  private pauseBtn!: Button;
  private veil!: Phaser.GameObjects.Container;
  private pausePanel!: PausePanel;
  private modal: Modal | null = null;
  /** The guide card, and the guide it shows while it is up (the fight holds). */
  private guideCard!: GuideCard;
  private guide: GuideId | null = null;
  /** The guides this device has seen; null until read, and while the checks keep guides off. */
  private seen: SeenGuides | null = null;
  /** The turn a guide last opened on (its actor and the log's length then): one guide a turn. */
  private taughtAt = '';
  /** 안내 끄기 was pressed in this battle: what is left of the guidance (the 막기 practice) is off too. */
  private guidesOff = false;
  /** AUTO's note while it shows; a guide card that comes up over it takes it down and shows it again after. */
  private autoNote: Phaser.GameObjects.Container | null = null;
  private autoNoteHeld = false;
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
  /** Ultimate hits landed this battle, and how each 막기 went (for the checks). */
  private ultHits = 0;
  private blocks: Block[] = [];
  /** The gauges the battle started with, by character id (carried in from the run). */
  private carried: Record<string, number> = {};
  /** The enemy reared back while the 막기 ring closed: its attack strikes at once. */
  private reared = false;
  /** The frame the scene was created in: nothing is built in it (it carries the create). */
  private createFrame = true;

  constructor() { super('Battle'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme;
    screenMusic(this, 'battle');
    // The battle's effects and the augment pick's (launched over it), read ahead (rule 12).
    ctx.sound.prepare(cueNames(['battle', 'augment']));
    this.ready = false;
    this.leaving = false;
    this.busy = false;
    this.awaiting = false;
    this.armed = null;
    this.aimed = null;
    this.paused = false;
    this.ended = false;
    this.broken = false;
    this.opening = true;
    this.nextScene = null;
    this.modal = null;
    this.guide = null;
    this.seen = null;
    this.taughtAt = '';
    this.guidesOff = false;
    this.autoNote = null;
    this.autoNoteHeld = false;
    this.gapTimer = null;
    this.figures = new Map();
    this.allies = new Map();
    this.foes = new Map();
    this.plates = new Map();
    this.badges = new Map();
    this.afterBand = false;
    this.stepping = false;
    this.publishDue = false;
    this.side = 'ally';
    this.shownActor = null;
    this.boardAlly = null;
    this.aimDrawn = '';
    this.linesDrawn = 0;
    this.sighted = [];
    this.sightKey = '';
    this.ultHits = 0;
    this.blocks = [];
    this.carried = {};
    this.reared = false;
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
    this.place = def.stage ?? DEFAULT_STAGE;
    const allies = alliesFor(rs, ctx.progress, ctx.pack, ctx.tuning);
    if (allies.length === 0) {
      // R31: nobody in the party is left standing. A battle never starts empty (startBattle
      // would throw and the screen would hang): the run is settled as lost and the result opens.
      setRun(this, { ...session, rs: onBattleEnd(rs, 'lose', {}, ctx.pack, ctx.rng) });
      this.leaving = true;
      wipeTo(this, t, 'Result');
      return;
    }
    try {
      this.state = startBattle(allies, def.battles[rs.index], ctx.pack, ctx.rng, ctx.tuning, perksOf(rs.augments, ctx.pack));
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
    this.watchAway();
    this.backdrop = addStage(this, this.place).texture.key;
    const vStage = viewArea(this), night = hexToInt(t.colors.ink);
    this.add.graphics().fillGradientStyle(night, night, night, night, 0.87, 0.87, 0, 0).fillRect(vStage.x, 0, vStage.w, 230).setDepth(-1.5);
    this.add.graphics().fillGradientStyle(night, night, night, night, 0, 0, 0.85, 0.85).fillRect(vStage.x, 590, vStage.w, 242).setDepth(-1.5);
    addEmbers(this, ctx.tuning.battle.embers, hexToInt(t.colors.accent));
    this.fx = new BattleFx(this, t, ctx.tuning.battle, () => this.speed(), () => this.publish());
    this.makeUnits();
    this.aim = this.add.graphics().setDepth(DEPTH.hud);
    this.sightMarks = this.add.graphics().setDepth(DEPTH.hud + 1);
    this.makeTopBand();
    this.makeAugmentRow();
    this.makeHud();
    this.makeCutIns();
    this.makeVeil();
    this.guideCard = new GuideCard(this, t, textureResolver(this.textures), DEPTH.guide);
    if (guidesOn()) void seenGuides(this).then(seen => {
      this.seen = seen;
      if (this.leaving || GUIDES.every(g => seen.ids().includes(g.id))) return;
      this.guideCard.prepare(guideSpeakers(ctx.pack));
    });
    this.takePlaces(this.nextPlaces());
    this.refresh();
    if (this.broken) return;

    wipeIn(this, t, () => {
      this.ready = true;
      this.publish();
      // A tap meanwhile (AUTO, the pause, the augment list) is taken, but the first action waits for the band.
      this.sfx(BAND_CUES['전투 개시']);
      this.fx.banner('전투 개시', () => {
        this.opening = false;
        this.next();
      });
    });
    this.publish();
  }

  // --- building ------------------------------------------------------------------------------

  /** Figures for every unit on the field; an enemy also gets its plate under it and its badge over it. */
  private makeUnits(): void {
    const ctx = getCtx(this), t = this.theme, knobs = ctx.tuning.battle, art = textureResolver(this.textures);
    const allies = this.state.units.filter(u => u.side === 'ally');
    this.places = allies.map(u => u.uid);
    const cards = allyCards(Math.min(allies.length, ALLY_CARDS.length));
    // Back row first, so the front row is drawn over it.
    for (const u of [...allies].reverse()) {
      const fig = new AllyFigure(
        this, t, u.uid, cards[allies.indexOf(u) % cards.length], u.defId, characterName(ctx.pack, u.defId), battleArt(art, u.defId),
        ctx.pack.characters[u.defId].ultimate !== undefined, knobs.lowHpRatio, this.fx.field, () => this.tapUnit(u.uid), this.place,
      );
      this.allies.set(u.uid, fig);
      this.figures.set(u.uid, fig);
      if (u.hp <= 0) fig.setDown();
    }
    const enemies = this.state.units.filter(u => u.side === 'enemy'), slots = enemySlots(enemies.length);
    enemies.forEach((u, i) => {
      const def = ctx.pack.enemies[u.defId], slot = slots[i];
      const fig = new FoeFigure(this, t, u.uid, slot, u.defId, knobs.gatherScale, knobs.breathScale, this.fx.field, () => this.tapUnit(u.uid));
      this.foes.set(u.uid, fig);
      this.figures.set(u.uid, fig);
      this.plates.set(u.uid, new EnemyPlate(this, t, enemyPlate(slot), def.name, def.weak ?? [], DEPTH.hud));
      this.badges.set(u.uid, new IntentBadge(this, t, intentBadge(slot), DEPTH.hud, knobs.badgeInScale, knobs.numberPunchScale, ms => this.fx.ms(ms)));
    });
  }

  /** The top band: turn order, round, speed toggle, AUTO, pause. */
  private makeTopBand(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors;
    this.strip = new OrderStrip(this, t, ORDER, DEPTH.hud, ms => ms / this.speed(), ctx.tuning.battle.chipLeadScale);
    const shade = (x: Phaser.GameObjects.Text): Phaser.GameObjects.Text => x.setShadow(1, 2, col.ink).setDepth(DEPTH.hud);
    shade(addText(this, t, 'call', 'FUNCH', col.paper).setPosition(36, 23).setLetterSpacing(-2));
    this.roundText = shade(addText(this, t, 'cue', '', col.surge).setPosition(ROUND.x, ROUND.y));
    this.roundLimit = shade(addText(this, t, 'numberSmall', `/${ctx.tuning.battleRoundLimit}`, col.paper));
    const rs = this.session.rs, n = ctx.pack.runs[rs.runId].battles.length;
    shade(addText(this, t, 'labelSmall', '전투 ' + (rs.index + 1) + '/' + n, col.paper).setPosition(362, 29));
    const plate = (x: number, w: number, label: string, onTap: () => void, extra: Partial<ConstructorParameters<typeof Button>[3]> = {}): Button =>
      new Button(this, x, SPEED.y, { label, variant: 'plate', width: w, height: SPEED.h, theme: t, onTap, ...extra }).setDepth(DEPTH.controls);
    const half = (SPEED.w - t.space[2]) / 2;
    this.slow = plate(SPEED.x, half, '1×', () => this.setFast(false), { selectedColor: 'gold' }).setName('speed-1');
    this.fast = plate(SPEED.x + half + t.space[2], half, `${ctx.tuning.battle.fastScale}×`, () => this.setFast(true), { selectedColor: 'gold' }).setName('speed-2');
    this.autoBtn = plate(AUTO.x, AUTO.w, 'AUTO', () => this.setAuto(!this.session.auto)).setName('auto');
    // cue: null: the tap sounds only when setPaused acts (not once the battle has ended, the band playing).
    this.pauseBtn = plate(PAUSE.x, PAUSE.w, '일시정지', () => { if (this.setPaused(!this.paused)) this.sfx('ui.tap'); }, { icon: 'pause', cue: null }).setName('pause');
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
      // A raw zone (not a Button): it sounds the tap once the list opens.
      hit.on('pointerup', () => { if (this.showAugments()) this.sfx('ui.tap'); });
    }
  }

  /** The bottom HUD: who acts, the 열기, the hint line and the 협공 button, the skill cells, the ultimate. */
  private makeHud(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, knobs = ctx.tuning.battle, art = textureResolver(this.textures);
    const allies = this.state.units.filter(u => u.side === 'ally');
    this.panel = new ActorPanel(this, t, HUD.actor, allies.map(u => ({
      uid: u.uid, char: u.defId, name: characterName(ctx.pack, u.defId), level: levelOf(ctx.progress, u.defId, ctx.tuning),
    })), art, DEPTH.hud);
    this.heat = new HeatMeter(this, t, HUD.heat, this.state.heatMax, DEPTH.hud);
    const r = HUD.rally;
    const v = viewArea(this);
    this.add.rectangle(960, 960, v.w, 254, hexToInt(col.ink), 0.97).setDepth(DEPTH.hud - 1);
    this.hintText = addText(this, t, 'caption', '', col.paper).setOrigin(1, 0.5);
    this.hint = this.add.container(1872, 798, [this.hintText]).setDepth(DEPTH.hud).setVisible(false);
    this.rallyBtn = new RallyButton(this, t, r, DEPTH.hud + 1, () => this.callRally(), allies, art, ms => this.fx.ms(ms));
    const motion = { pace: (ms: number) => this.fx.ms(ms), outPx: knobs.boardOutPx, inPx: knobs.boardInPx, pulseScale: knobs.turnPulseScale, rested: () => this.publish() };
    this.board = new SkillBoard(this, t, HUD.skills, HUD.cells, id => this.tapSkill(id), motion, DEPTH.hud);
    // The ultimate arms and acts through the same tap rules as a skill cell.
    this.ultBtn = new UltButton(this, t, HUD.ult, DEPTH.hud, id => this.tapSkill(id), motion);
  }

  /**
   * The cut-ins (the ultimate's and 협공's), the ultimate button's faces and the words the rules can
   * say. Cast pictures are queued for the first frames (update), before the first action.
   */
  private makeCutIns(): void {
    const ctx = getCtx(this), art = textureResolver(this.textures), knobs = ctx.tuning.battle;
    const cue = (key: SfxKey): CueHandle | null => this.sfx(key);
    this.cutIn = new CutIn(this, this.theme, knobs, DEPTH.cutin, art, () => !this.paused, () => this.publish(), this.place, cue);
    const allies = this.state.units.filter(u => u.side === 'ally');
    const ults = allies.flatMap(u => {
      const id = ctx.pack.characters[u.defId].ultimate;
      return id ? [{ u, skill: ctx.pack.skills[id] }] : [];
    });
    this.ultBtn.prepare(ults.map(({ u, skill }) => {
      return { uid: u.uid, char: u.defId, skill, art: battleArt(art, u.defId) ?? null, focusY: 0.02 };
    }));
    this.cutIn.prepare(ults.map(({ u, skill }) => ({ uid: u.uid, charId: u.defId, name: characterName(ctx.pack, u.defId),
      skillName: skill.name, color: skill.type ? typeColor(this.theme, skill.type) : this.theme.colors.gold })));
    this.rallyCut = new RallyCut(this, this.theme, DEPTH.cutin, art, () => !this.paused, this.place, cue);
    this.rallyCut.prepare(allies);
    // The screen ends (to the next, 토벌 포기): the cut-ins' effects still ringing are cut short.
    // Phaser drops their tweens silently, so they never end by themselves.
    const cutIn = this.cutIn, rallyCut = this.rallyCut;
    this.events.once('shutdown', () => {
      cutIn.stopSounds();
      rallyCut.stopSounds();
    });
    // Resolve the same words as live events. Trait names come from the active pack.
    const kinds = ['cover', 'counter', 'charge', 'recover', 'rage', 'endure', 'break', 'block', 'resist'] as const;
    const events = kinds.map(t => ({ t, src: '', dst: '' }));
    const words = wordsOf([...events, { t: 'block', src: '', dst: '', amount: 2 }], [], ctx.pack);
    // One copy for every unit it can be said over at once, and one more for the next saying: a word
    // is still leaving when the next enemy in line says the same.
    const copies = Math.max(2, allies.length, this.foes.size);
    for (const w of words) this.fx.prepareWord(w, w.big ? 2 : copies);
    // Only a resist word names a trait, so only those traits get a pool (not the ones learned later).
    for (const u of allies) for (const trait of sayableTraits(ctx.pack, u.defId)) {
      this.fx.prepareWord({ uid: u.uid, word: trait.name, tone: 'good', big: false }, copies);
    }
    this.ring = new BlockRing(this, this.theme, allies.length, DEPTH.ring, knobs.ringScale, cue);
  }

  /** Builds what was queued, a frame's budget at a time (nothing in the frame the battle was created in). */
  update(_time: number, delta: number): void {
    if (this.createFrame) {
      this.createFrame = false;
      return;
    }
    if (this.leaving) return;
    const budget = getCtx(this).tuning.battle.buildBudgetMs;
    this.fx.impacts.tick(delta * this.speed());
    this.ultBtn?.update(budget);
    this.cutIn?.update(budget);
    this.rallyCut?.update(budget);
    if (this.ring?.now) this.publish(); // the checks follow the ring to time their tap
  }

  /** The pause veil: a scrim over the field and the pause panel on it, under the top-band controls. */
  private makeVeil(): void {
    const t = this.theme, v = viewArea(this);
    const g = this.add.graphics().fillStyle(hexToInt(t.colors.bg), t.shape.scrimAlpha).fillRect(v.x, v.y, v.w, v.h);
    this.pausePanel = new PausePanel(this, t, getCtx(this).tuning, {
      resume: () => this.setPaused(false),
      block: assist => this.setBlock(assist),
      help: () => this.showHelp(),
      augments: () => this.showAugments(),
      forfeit: () => this.forfeit(),
    });
    this.veil = this.add.container(0, 0, [g, ...this.pausePanel.parts]).setDepth(DEPTH.veil).setVisible(false);
  }

  // --- drawing state -------------------------------------------------------------------------

  private unit(uid: string): Unit {
    return unitOf(this.state, uid);
  }

  /** The unit whose turn it is, or null once the fight is over. */
  private actor(): Unit | null {
    return this.state.result === 'ongoing' ? this.unit(this.state.turnQueue[0]) : null;
  }

  private speed(): number {
    return this.session.fast ? getCtx(this).tuning.battle.fastScale : 1;
  }

  /** How an hp readout plays a change at the battle's speed (HpMeter); null before the fight runs. */
  private meterPace(): MeterPace | null {
    const knobs = getCtx(this).tuning.battle;
    return this.ready ? { pace: ms => this.fx.ms(ms), holdMs: knobs.hpGhostHoldMs, steps: knobs.hpCountSteps } : null;
  }

  /**
   * The hit beat (§3.8 two-beat HUD): only what the hit changed — hp, 자세, gauges, stances and the
   * 열기; who acts next is left as it was.
   */
  private refreshHp(): void {
    const how = this.meterPace(), max = getCtx(this).tuning.ultMax;
    for (const [uid, p] of this.plates) p.show(this.unit(uid), how);
    for (const [uid, f] of this.foes) f.show(this.unit(uid));
    for (const [uid, f] of this.allies) {
      const u = this.unit(uid);
      f.show(u, max > 0 ? u.ult / max : 0, how);
    }
    this.heat.show(this.state.heat, this.heatChange(), this.ready);
  }

  /** What the armed skill would do to the 열기 (0: nothing armed, or no cost). */
  private heatChange(): number {
    const a = this.actor();
    if (!this.armed || !a || ultimateOf(a, getCtx(this).pack) === this.armed) return 0;
    return getCtx(this).pack.skills[this.armed].heat ?? 0;
  }

  /** The allies' places for the turn to come: who acts next and who after him in front (formation), a new round's order included. */
  private nextPlaces(): string[] {
    return formation(this.places, comingUp(this.state).filter(uid => this.unit(uid).side === 'ally'));
  }

  /**
   * The allies change places. Only as an ally's turn opens (next()): during an action every card
   * stays where it is, so a hit's number and words are over the one who was hit.
   */
  private takePlaces(places: string[]): void {
    const cards = allyCards(places.length), several = this.state.units.filter(u => u.side === 'ally' && u.hp > 0).length > 1;
    this.places = places;
    places.forEach((uid, i) => {
      if (cards[i] && this.allies.get(uid)?.place(cards[i], i === 1 && several, this.ready, ms => this.fx.ms(ms))) {
        this.aimDrawn = this.sightKey = '';
      }
    });
  }

  /** Re-reads the battle state into every readout: the hit beat's readouts and the turn's advance (the settle beat). */
  private refresh(): void {
    const t = this.theme, s = this.state;
    this.shownActor = this.actor()?.uid ?? null;
    this.refreshHp();
    for (const [uid, f] of this.allies) f.setActing(uid === this.shownActor);
    this.paintIntents();
    this.paintOrder();
    this.roundText.setText(`R${String(s.round).padStart(2, '0')}`);
    // "/30" after the round, on its baseline, smaller.
    this.roundLimit.setPosition(this.roundText.x + this.roundText.width + t.space[1], this.roundText.y + 3);
    this.paintBoard();
    this.paintAim();
    this.slow.setSelected(!this.session.fast);
    this.fast.setSelected(this.session.fast);
    this.autoBtn.setSelected(this.session.auto);
    this.pauseBtn.setSelected(this.paused);
    this.veil.setVisible(this.paused);
  }

  /**
   * Intent badges and the dashed lines to their targets (living enemies that will act, ongoing
   * battle). Changed lines fade in (aimIn); unchanged ones stay as they are.
   */
  private paintIntents(): void {
    const lines: { from: Rect; to: string }[] = [];
    for (const [uid, b] of this.badges) {
      const u = this.unit(uid);
      const iv = u.hp > 0 && !isDown(u) && this.state.result === 'ongoing' ? this.intent(uid) : null;
      const target = iv?.targets[0];
      b.show(iv, this.ready, target ? characterName(getCtx(this).pack, this.unit(target).defId) : '');
      // The targeting line: from under the badge to the head of each ally it aims at.
      if (iv?.kind === 'attack') for (const target of iv.targets) if (this.figures.has(target)) lines.push({ from: b.rect, to: target });
    }
    this.paintLines(lines, this.ready);
  }

  private paintLines(lines: readonly { from: Rect; to: string }[], moving: boolean): void {
    const t = this.theme, col = t.colors, m = t.motion;
    const key = lines.map(l => `${l.from.x},${l.from.y}>${l.to}`).join('|');
    if (key === this.aimDrawn) return;
    this.aimDrawn = key;
    this.linesDrawn += 1;
    this.aim.clear();
    for (const { to } of lines) {
      // Over the head that stands out of a full card, an arrow down to it; on the rail's small cards a line on the edge.
      const s = this.figures.get(to)!.slot, x = s.x + s.w / 2, over = cardFrame(s).h < s.h;
      this.aim.lineStyle(over ? 7 : 6, hexToInt(col.shock));
      if (over) this.aim.strokePoints(vecs(chevronPoints(x, s.y - 28, 24, 'down')), false);
      else this.aim.lineBetween(x - 36, s.y - 6, x + 36, s.y - 6);
    }
    this.fadeIn(this.aim, moving, m.aimIn);
  }

  /** The armed skill on the units it can go to: gold sights, the aimed one's reticle, and on each enemy's plate what it would do there. */
  private paintAim(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, actor = this.actor();
    const sk = this.armed && actor && !this.paused ? ctx.pack.skills[this.armed] : null;
    const to = sk ? this.validTargets(sk) : [];
    for (const [uid, p] of this.plates) {
      const on = sk?.kind === 'damage' && to.some(u => u.uid === uid);
      p.preview(on ? previewHit(this.state, actor!.uid, uid, sk!.id, ctx.pack, ctx.tuning) : null, on ? sk!.type ?? null : null);
    }
    this.sighted = to.map(u => u.uid);
    const key = `${this.sighted.join(',')}|${this.aimed}`;
    if (key === this.sightKey) return;
    this.sightKey = key;
    const g = this.sightMarks.clear(), marks = [g];
    for (const f of this.figures.values()) if (f instanceof AllyFigure) f.sight(0);
    for (const u of to) {
      const f = this.figures.get(u.uid)!, s = f.slot, c = f.center, all = sk!.target !== 'enemy' && sk!.target !== 'ally';
      const on = all || u.uid === this.aimed;
      if (f instanceof AllyFigure) {
        // A full card's outline is its own, behind the head that stands out of it.
        const own = f.sight(on ? 2 : 1);
        if (own) marks.push(own);
        else g.lineStyle(on ? 6 : 3, hexToInt(col.gold), on ? 1 : 0.6).strokeRoundedRect(s.x - 8, s.y - 8, s.w + 16, s.h + 16, 18);
        continue;
      }
      // Four corners round the enemy's middle; the aimed one's are closer and brighter.
      const r = Math.min(s.w, s.h) * (on ? 0.36 : 0.42), arm = on ? 34 : 22;
      g.lineStyle(on ? 6 : 3, hexToInt(col.paper), on ? 1 : 0.35);
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const x = c.x + dx * r, y = c.y + dy * r;
        g.strokePoints(vecs([{ x: x - dx * arm, y }, { x, y }, { x, y: y - dy * arm }]), false);
      }
    }
    for (const m of marks) this.fadeIn(m, this.ready, t.motion.aimIn);
  }

  /** Shows `g` at once, or (with `moving`) from transparent over the motion `m` at the battle's speed. */
  private fadeIn(g: Phaser.GameObjects.Graphics, moving: boolean, m: { ms: number; ease: string }): void {
    this.tweens.killTweensOf(g);
    g.setAlpha(moving ? 0 : 1);
    if (moving) this.tweens.add({ targets: g, alpha: 1, duration: this.fx.ms(m.ms), ease: m.ease });
  }

  /** The turn order strip (OrderStrip): the queue while the fight goes on, empty once it is over. */
  private paintOrder(): void {
    const ctx = getCtx(this), s = this.state, t = this.theme, art = textureResolver(this.textures);
    const q = s.result === 'ongoing' ? s.turnQueue : [];
    this.strip.show(q.map(uid => {
      const u = this.unit(uid);
      if (u.side === 'ally') {
        const pick = faceArt(art, u.defId);
        const ally = { char: u.defId, pic: pictureOf(this, pick?.key ?? null), focusY: pick?.focusY ?? 0 };
        return { uid, side: u.side, name: characterName(ctx.pack, u.defId), thumb: (w, h, big) => chipTexture(this, t, `${u.defId}-${pick?.key ?? ''}`, w, h, big, ORDER.band, { ally }) };
      }
      // An enemy's chip has its picture, so its last word is name enough.
      const name = ctx.pack.enemies[u.defId].name.split(' ').at(-1)!;
      const { key } = foeLook(this, u.defId, this.figures.get(uid)!.slot);
      return { uid, side: u.side, name, thumb: (w, h, big) => chipTexture(this, t, key, w, h, big, ORDER.band, { foe: pictureOf(this, key) }) };
    }), this.ready || this.strip.head !== null);
  }

  /**
   * The acting ally's skills, his panel and his ultimate; while others act, dimmed, the next ally's in this
   * round — or, with no ally left in the round (the enemies close it), the ally the board showed
   * last while it stands, else the first ally standing, so the board does not empty and refill
   * every round. While the player's turn waits, a cell that would strike a weakness pulses, and the
   * 협공 button is up when it can be called.
   */
  private paintBoard(): void {
    const ctx = getCtx(this), s = this.state, actor = this.actor(), t = this.theme;
    const last = this.boardAlly !== null ? this.unit(this.boardAlly) : undefined;
    const shown = (actor?.side === 'ally' ? actor : last && last.hp > 0 ? last : s.turnQueue.map(uid => this.unit(uid)).find(u => u.side === 'ally'))
      ?? (last && last.hp > 0 ? last : s.units.find(u => u.side === 'ally' && u.hp > 0))
      ?? null;
    this.boardAlly = shown?.uid ?? null;
    const mine = shown !== null && shown === actor && this.awaiting && !this.paused;
    this.panel.show(this.boardAlly, shown !== null && shown === actor, ms => this.fx.ms(ms), this.ready);
    this.rallyBtn.show(this.awaiting && !this.paused && canRally(s), s.units.filter(u => u.side === 'ally' && u.hp > 0).map(u => u.uid));
    this.paintHint(mine);
    if (!shown) {
      this.ultBtn.show(null, this.ready);
      return this.board.show([], this.ready);
    }
    const foes = s.units.filter(u => u.side === 'enemy' && u.hp > 0);
    const cells: SkillCellView[] = shown.skills.map(id => {
      const skill = ctx.pack.skills[id], cooldown = shown.cooldowns[id] ?? 0, usable = canUse(s, shown.uid, id, ctx.pack);
      const weak = skill.kind === 'damage' && skill.type !== undefined && foes.some(f => (ctx.pack.enemies[f.defId].weak ?? []).includes(skill.type!));
      return { skill, cooldown, enabled: mine && usable, armed: this.armed === id, weak, short: cooldown === 0 && !usable };
    });
    // The skill he has yet to learn keeps its place, with when it comes.
    const next = ctx.pack.characters[shown.defId].learns?.find(l => !shown.skills.includes(l.skill));
    if (next && cells.length < HUD.cells) cells.push({ skill: ctx.pack.skills[next.skill], cooldown: 0, enabled: false, armed: false, locked: `${learnText(next)}에 배운다` });
    this.board.show(cells, this.ready, mine);
    const ult = ctx.pack.characters[shown.defId].ultimate;
    const full = ult !== undefined && s.result === 'ongoing' && canUltimate(s, shown.uid, ctx.pack, ctx.tuning);
    this.ultBtn.show(ult === undefined ? null : {
      uid: shown.uid, ratio: full ? 1 : Math.min(0.99, shown.ult / Math.max(1, ctx.tuning.ultMax)), enabled: mine && full, armed: this.armed === ult,
    }, this.ready, mine);
    this.hintText.setColor(t.colors.text);
  }

  /** The hint line over the skill cells: what matters most on this turn, in one sentence. */
  private paintHint(mine: boolean): void {
    const ctx = getCtx(this), s = this.state, actor = this.actor();
    let text = '';
    if (mine && !this.rallyBtn.shown && actor && this.armed) {
      const sk = ctx.pack.skills[this.armed], foes = s.units.filter(u => u.side === 'enemy' && u.hp > 0);
      const hits = sk.kind === 'damage' ? this.validTargets(sk).map(u => previewHit(s, actor.uid, u.uid, sk.id, ctx.pack, ctx.tuning)) : [];
      const teach = ctx.progress.questsDone.length === 0;
      if (hits.some(h => h.breaks)) text = '자세 붕괴 → 전원 협공';
      else if (foes.some(u => gathering(u, ctx.pack))) text = '강공 예고';
      else if (sk.kind === 'guard') text = '스킬을 한 번 더 누르면 자세를 잡는다';
      else if (sk.target === 'ally') text = '회복할 동료의 카드를 누르기';
      else if (sk.kind === 'heal') text = '스킬을 한 번 더 누르면 모두를 회복한다';
      else if (hits.some(h => h.weak && h.pips > 0)) text = '약점 적중 · 자세 감소';
      else if (teach) text = '적 이름 옆 표시가 약점. 같은 표시의 스킬을 쓰자';
      else text = '적을 누르거나 스킬을 한 번 더 누르면 공격';
    }
    this.hint.setVisible(text !== '');
    if (text !== '' && this.hintText.text !== text) this.hintText.setText(text);
  }

  // --- the turn loop -------------------------------------------------------------------------

  /** Moves the fight on: ends it, waits for the player, or plays the next automatic turn (not while the battle opens). */
  private next(): void {
    if (this.opening || this.ended || this.leaving || this.busy || this.paused || this.modal || this.gapTimer || this.guide) return;
    const ctx = getCtx(this), actor = this.actor();
    if (!actor) return this.finish();
    if (actor.side !== this.side) return this.turnBand(actor.side);
    const knobs = ctx.tuning.battle, fig = this.figures.get(actor.uid)!;
    if (actor.side === 'ally') this.takePlaces(this.nextPlaces());
    if (this.waitsForPlayer()) {
      this.awaiting = true;
      this.afterBand = false;
      if (!this.armed) this.arm(actor.skills.find(id => canUse(this.state, actor.uid, id, ctx.pack)) ?? ultimateOf(actor, ctx.pack));
      fig.ready(true, knobs.readyScale, ms => this.fx.ms(ms));
      this.refresh();
      this.teach(actor);
      this.publish();
      return;
    }
    this.awaiting = false;
    this.arm(null);
    this.refresh();
    if (actor.side === 'ally' && this.teach(actor)) return this.publish();
    // The gap reads as anticipation: the actor takes its ready pose. Right after a band, none.
    fig.ready(true, knobs.readyScale, ms => this.fx.ms(ms));
    const gap = this.afterBand ? 0 : this.fx.ms(knobs.turnGapMs);
    this.afterBand = false;
    this.gapTimer = this.fx.wait(gap, () => {
      this.gapTimer = null;
      if (this.paused || this.modal || this.leaving) return;
      // AUTO may have been turned off during the gap: then this ally's turn is the player's.
      if (this.waitsForPlayer()) return this.next();
      if (this.meetsBigAttack()) return this.meetBigAttack(actor);
      this.resolve(() => autoAct(this.state, ctx.pack, ctx.rng, ctx.tuning), true);
    });
    this.publish();
  }

  /** Runs a rule and plays what it did (`auto`: AUTO chose the move); a rule that throws ends the fight (fail()). */
  private resolve(rule: () => BattleState, auto = false): void {
    const ctx = getCtx(this);
    let next: BattleState, used = this.armed;
    try {
      if (auto) {
        const move = autoMove(this.state, ctx.pack, ctx.tuning);
        used = move.kind === 'act' ? move.skill : null;
      }
      next = rule();
    } catch (e) {
      return this.fail(e);
    }
    this.play(next, used);
  }

  /** The current actor is an ally with a usable skill (or a full gauge) and AUTO is off: its turn is the player's. */
  private waitsForPlayer(): boolean {
    const ctx = getCtx(this), actor = this.actor();
    if (!actor || actor.side !== 'ally' || this.session.auto) return false;
    return actor.skills.some(id => canUse(this.state, actor.uid, id, ctx.pack)) || canUltimate(this.state, actor.uid, ctx.pack, ctx.tuning);
  }

  /** The enemy about to act gathered for a big attack: 막기 (with AUTO on too: AUTO only picks actions). */
  private meetsBigAttack(): boolean {
    const ctx = getCtx(this), actor = this.actor();
    if (!actor || actor.side !== 'enemy' || !actor.gathered) return false;
    const iv = this.intent(actor.uid);
    return iv?.kind === 'attack' && iv.targets.length > 0 && ctx.tuning.blockWindupMs > 0;
  }

  /**
   * The first big attack on this device opens the 막기 guide over the allies it will hit, and its
   * ring is the practice (unless 막기 판정 is 자동, which needs no practice, or the card's 안내 끄기
   * was pressed); any other goes to its ring.
   */
  private meetBigAttack(actor: Unit): void {
    const ctx = getCtx(this);
    if (!this.seen || this.seen.ids().includes('block')) return this.blockThen(actor, false);
    const practice = ctx.settings.block !== 'auto';
    const targets = intentOf(this.state, actor.uid, ctx.pack).targets.filter(uid => this.figures.has(uid));
    this.showGuide('block', targets.map(uid => cardFrame(this.figures.get(uid)!.slot)), () => this.blockThen(actor, practice && !this.guidesOff));
  }

  /**
   * The ring closes on the allies the attack will hit; the attack then lands as it was met. Untapped,
   * it goes as the setting 막기 판정 says (battleRhythm ringFloor). `practice`: the first 막기 practice
   * (config blockPracticeSlow, blockPracticeRetries).
   */
  private blockThen(actor: Unit, practice: boolean): void {
    const ctx = getCtx(this), tu = ctx.tuning, { skill, targets } = intentOf(this.state, actor.uid, ctx.pack);
    const fig = this.figures.get(actor.uid)!, home = fig.home, floor = ringFloor(ctx.settings.block);
    const way: RingWay = practice
      ? { floor, pace: tu.blockPracticeSlow, caption: PRACTICE.caption, again: PRACTICE.again, retries: tu.blockPracticeRetries }
      : { ...PLAIN_RING, floor };
    this.busy = true;
    this.tweens.killTweensOf(fig.box);
    // The enemy rears back as the ring closes, and comes in as it meets.
    this.tweens.add({ targets: fig.box, x: home.x + 2 * tu.battle.windUpPx, scale: tu.battle.readyScale * tu.battle.gatherScale, duration: tu.blockWindupMs * 0.7 / way.pace, ease: 'Quad.easeOut' });
    const hit = targets.map(uid => this.figures.get(uid)!);
    this.reared = true;
    this.ring.play(hit.map(f => f.center), { windupMs: tu.blockWindupMs, goodMs: tu.blockGoodMs, perfectMs: tu.blockPerfectMs }, way, block => {
      if (this.leaving) return;
      this.blocks.push(block);
      this.resolve(() => act(this.state, actor.uid, skill, enemyTarget(this.state, this.unit(actor.uid), ctx.pack.skills[skill]), ctx.pack, ctx.rng, ctx.tuning, block));
    });
    this.publish();
  }

  /**
   * The 턴 전환 띠 (§3.8): the turn passes to `side`. The fight goes on as the band starts to
   * leave: the next actor moves under it, with no gap (C3 of the battle feel findings).
   */
  private turnBand(side: Unit['side']): void {
    const enemy = side === 'enemy';
    this.side = side;
    this.busy = true;
    this.awaiting = false;
    this.arm(null);
    this.refresh();
    const band = enemy ? '적의 차례' : '아군의 차례';
    this.sfx(BAND_CUES[band]);
    this.fx.banner(band, () => this.publish(), 'turn', () => {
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
   * settles home and the loop goes on. An ultimate plays its cut-in instead of the wind-up
   * (cutin()); 전원 협공 has its own way (playRally()). `used`: the skill of the action (its blow's
   * mark, colour and number of hits); an enemy's is the one its badge announced.
   */
  private play(next: BattleState, used: string | null): void {
    const m = this.theme.motion, knobs = getCtx(this).tuning.battle;
    const prev = this.state, events = next.log.slice(prev.log.length);
    const actorUid = prev.turnQueue[0];
    this.busy = true;
    this.awaiting = false;
    const ctx = getCtx(this), acting = unitOf(prev, actorUid);
    const id = acting.side === 'enemy' ? intentOf(prev, actorUid, ctx.pack).skill : used;
    const skill = id === null ? null : ctx.pack.skills[id];
    this.arm(null);
    if (events.some(e => e.t === 'rally')) return this.playRally(next, events);
    const fig = this.figures.get(actorUid)!, home = fig.home, ms = (v: number): number => this.fx.ms(v);
    const toward = fig.side === 'ally' ? 1 : -1; // allies stand left and strike right
    // A strike goes toward the other side; a stance, a heal or gathering strength is a hop up from a dip.
    const strikes = events.some(e => e.t === 'damage' && e.src === actorUid);
    const back = strikes ? { x: home.x - toward * knobs.windUpPx } : { y: home.y + knobs.windUpPx / 2 };
    const out = strikes ? { x: home.x + toward * knobs.lungePx } : { y: home.y - knobs.lungePx / 4 };
    this.refresh();
    this.tweens.killTweensOf(fig.box);
    this.fx.field.bringToTop(fig.box); // he strikes in front of whoever stands beside him
    if (events.some(e => e.t === 'ultimate' && e.src === actorUid)) return this.cutin(next, fig, events, out, skill);
    const strike = (): void => {
      if (strikes) this.fx.impacts.drive(fig.center.x, fig.center.y, toward, skill?.type ? typeColor(this.theme, skill.type) : this.theme.colors.danger, false);
      this.tweens.add({
        targets: fig.box, ...out, duration: ms(m.strike.ms), ease: m.strike.ease, onComplete: () => this.impact(next, fig, events, skill),
      });
    };
    const reared = this.reared;
    this.reared = false;
    if (reared) strike();
    else this.tweens.add({ targets: fig.box, ...back, scale: knobs.readyScale, duration: ms(m.windUp.ms), ease: m.windUp.ease, onComplete: strike });
  }

  /**
   * The ultimate (spec 2026-12-20-battle-ultimate §2): the actor takes its ready pose while the
   * cut-in plays (CutIn, cutinBeats); as the band leaves it strikes to `out`, and the hit lands as
   * the band has gone — at once, the actor at the end of its strike, when a tap skips the cut-in.
   */
  private cutin(next: BattleState, fig: UnitFigure, events: BattleState['log'], out: { x?: number; y?: number }, skill: SkillDef | null): void {
    const ctx = getCtx(this), m = this.theme.motion, knobs = ctx.tuning.battle;
    const beats = cutinBeats(m, this.speed()), home = fig.home;
    this.tweens.add({ targets: fig.box, scale: knobs.readyScale, duration: this.fx.ms(m.ready.ms), ease: m.ready.ease });
    this.cutIn.play(fig.uid, ctx.pack.characters[this.unit(fig.uid).defId].ultimate ?? '', beats, {
      out: () => {
        this.fx.impacts.drive(fig.center.x, fig.center.y, 1, this.theme.colors.flare, true);
        this.tweens.add({ targets: fig.box, ...out, duration: Math.max(1, beats.out), ease: m.strike.ease });
      },
      hit: skipped => {
        if (skipped) {
          this.tweens.killTweensOf(fig.box);
          fig.box.setPosition(out.x ?? home.x, out.y ?? home.y).setScale(knobs.readyScale);
        }
        this.impact(next, fig, events, skill, true);
      },
    });
  }

  /**
   * The hit lands (play()): effects now, the HUD on the next frame, all inside the hit-stop. A skill
   * of several blows shows a number for each. A break holds longer, splinters the target and says so. An
   * ultimate's hit shakes harder (config fxCutinShakeMs/Px) and its numbers punch in bigger
   * (fxCutinPunchScale). Every blow sounds its kind as it lands (battleSound hitCue; sparks or none,
   * shaken or not), and a break sounds once, with the fracture — or at once, with its word, when
   * no blow of this action fractures (a perfect block breaks the attacker, who is not struck).
   */
  private impact(next: BattleState, fig: UnitFigure, events: BattleState['log'], skill: SkillDef | null, ultimate = false): void {
    const t = this.theme, m = t.motion, ctx = getCtx(this), knobs = ctx.tuning.battle;
    const ms = (v: number): number => this.fx.ms(v), beats = actionBeats(m, this.speed());
    this.state = next;
    const popups = popupsOf(events), hits = Math.max(1, skill?.hits ?? 1);
    const breaks = events.some(e => e.t === 'break'), perfect = events.some(e => e.t === 'block' && e.amount === 2);
    const mark = skill?.id === 'mujin_strike' ? 'claw' : skill?.element ?? skill?.type ?? 'strike';
    const color = skill?.element ? elementColor(t, skill.element) : skill?.type ? typeColor(t, skill.type) : t.colors.danger;
    for (const e of events) {
      if (e.t !== 'charge' && e.t !== 'guard') continue;
      const target = this.figures.get(e.dst ?? e.src);
      if (!target) continue;
      this.fx.impacts.aid(e.t, target.center.x, target.center.y, Math.min(target.slot.w, target.slot.h), target.side === 'ally' ? 1 : -1);
    }
    const struck = new Set<UnitFigure>();
    // 자세 붕괴 sounds once an action: with the first fracture, else now.
    const fractured = popups.some(p => p.style !== 'heal' && events.some(e => e.t === 'break' && e.dst === p.dst));
    let broke = false;
    const breakSound = (): void => {
      if (broke) return;
      broke = true;
      this.sfx('battle.break');
    };
    if (breaks && !fractured) breakSound();
    popups.forEach((p, i) => {
      const f = this.figures.get(p.dst)!, own = p.style === 'normal' || p.style === 'crit';
      const block = own && events.find(e => e.t === 'block' && e.dst === p.dst);
      const fracture = events.some(e => e.t === 'break' && e.dst === p.dst);
      const size = Math.min(f.slot.w, f.slot.h, 414);
      const blows = own && f !== fig ? splitHits(p.amount, hits) : [p.amount];
      blows.forEach((amount, k) => {
        // Several blows land one after another, each a little off the last.
        const n = blows.length, side = k - (n - 1) / 2;
        const x = f.center.x + side * Math.min(BLOWS.dx, BLOWS.w / n), y = f.center.y + (n > 1 ? BLOWS.dy * (k % 2 ? -1 : 1) : 0);
        const last = k === n - 1, finish = ultimate && own && last;
        const finalScale = Math.min(knobs.cutinPunchScale, skill?.target === 'allEnemies' ? knobs.punchScale : knobs.punchCritScale);
        const punch = finish ? finalScale : n > 1 && !last ? knobs.punchScale * 0.8 : undefined;
        this.fx.popup(x, y - (f.side === 'enemy' ? 38 : 0), { ...p, amount }, i * m.stagger.ms + k * knobs.splitMs, m.hitStop.ms, { punch, tagged: last, combo: n > 1 && !last });
        if (p.style === 'heal') {
          this.fx.impacts.aid('heal', x, y, size, 1);
          return;
        }
        const land = (): void => {
          const kind = block ? (block.amount === 2 ? 'perfect' : 'block') : !own ? 'strike' : mark;
          const heavy = finish || (last && (fracture || p.style === 'crit'));
          const scale = n > 1 && !last ? 0.78 : p.weak || finish ? 1.06 : 0.9;
          const px = f.center.x + (x - f.center.x) * 0.32;
          const py = f.center.y + (y - f.center.y) * 0.54;
          // A blow struck back at the attacker (반격, 되받아치기) sounds as a plain hit.
          this.sfx(hitCue(own ? {
            block: block ? (block.amount === 2 ? 'perfect' : 'good') : null, finish, crit: p.style === 'crit', weak: p.weak, rush: skill?.type === 'rush',
          } : {}));
          if (fracture && last) breakSound();
          this.fx.hit(kind, px, py, size * scale, own ? color : t.colors.gold, f.side === 'enemy' ? 1 : -1, heavy, k, fracture && last, finish ? skill?.id : undefined);
          if ((last && !finish) || f.side === 'ally') this.flashHit(f, !!block);
          if (k > 0) this.fx.shake(finish ? 'ultimate' : heavy ? 'crit' : 'hit');
        };
        if (k === 0) land();
        else this.fx.wait(ms(k * knobs.splitMs), land);
      });
      if (p.style === 'heal') return;
      if (f !== fig) struck.add(f);
    });
    const said = this.sayWords(events);
    // How long what is written over the allies' cards still shows, from now.
    const over = Math.max(said, ...popups.flatMap((p, i) => (this.allies.has(p.dst) ? [this.fx.popupMs(i * m.stagger.ms, m.hitStop.ms)] : [])));
    if (popups.some(p => p.style !== 'heal')) this.fx.shake((ultimate && hits === 1) || breaks ? 'ultimate' : popups.some(p => p.style === 'crit') ? 'crit' : 'hit');
    if (ultimate) this.ultHits += 1;
    // The hit beat of the HUD comes on the scene clock's next frame, inside the hold (P3: the hit's
    // frame stays light): only what the hit changed moves.
    this.time.delayedCall(0, () => {
      this.refreshHp();
      this.publish();
    });
    const hold = breaks || perfect ? ms(knobs.breakHoldMs) : beats.hitStop;
    this.fx.freeze([fig.box, ...[...struck].map(f => f.box)], hold, () => {
      // The settle beat: the turn moves on in the HUD (strip, board, intents).
      this.refresh();
      const fell = this.dropFallen();
      for (const f of struck) if (!f.down) f.knockback(f.side === 'ally' ? -1 : 1, knobs.knockbackPx * (breaks ? 2 : 1), ms);
      this.settle(fig);
      // The loop goes on once the actor is home, the last blow has landed (and a fallen unit has sunk: the 승리 band waits for the KO).
      const rest = Math.max(ms(m.settle.ms), fell ? ms(m.koSink.ms) : 0, ms((hits - 1) * knobs.splitMs), breaks ? ms(m.wordHold.ms) : 0, over - hold - this.untilPlaces());
      this.fx.wait(rest, () => {
        this.busy = false;
        this.next();
        this.publish();
      });
    });
  }

  /** The struck unit lights up: an enemy amber, an ally's card red — mint when the blow was turned aside. */
  private flashHit(f: UnitFigure, turned: boolean): void {
    const m = this.theme.motion.hitFlash, col = this.theme.colors;
    if (f.side === 'enemy') this.fx.flash(f.face, this.fx.ms(m.ms), () => f.restTint(), col.flare);
    else for (const o of f.washed) this.fx.wash(o, turned ? col.ice : col.danger, this.fx.ms(m.ms * 1.6));
  }

  /**
   * How long the loop itself takes, once an action has settled, to change the allies' places
   * (takePlaces): the turn band when the side changes, nothing when the next ally follows at once,
   * and for ever when nobody moves. The action rests until what it wrote over the cards is gone.
   */
  private untilPlaces(): number {
    const actor = this.actor(), next = this.nextPlaces();
    if (actor?.side !== 'ally' || next.slice(0, 2).every((uid, i) => uid === this.places[i])) return Infinity;
    const m = this.theme.motion;
    return actor.side === this.side ? 0 : this.fx.ms(m.bandIn.ms + m.bandHold.ms);
  }

  /** The actor settles back to its slot. */
  private settle(fig: UnitFigure): void {
    if (fig.down) return;
    const home = fig.home, m = this.theme.motion.settle;
    this.tweens.add({ targets: fig.box, x: home.x, y: home.y, scale: 1, duration: this.fx.ms(m.ms), ease: m.ease });
  }

  /** Every unit now at 0 hp falls; true when one did. One sound for the fall, however many fell. */
  private dropFallen(): boolean {
    let fell = false;
    for (const f of this.figures.values()) {
      if (f.down || this.unit(f.uid).hp > 0) continue;
      f.fall(getCtx(this).tuning.battle.koSinkPx, v => this.fx.ms(v));
      fell = true;
    }
    if (fell) this.sfx('battle.ko');
    return fell;
  }

  /**
   * The words the events put over the units (wordsOf). A big word said of several units at once is
   * said once, between them; several big ones over one unit stack up. The small ones go over their
   * unit, or under the big word when it has one. Returns how long (ms) the last one over an ally shows.
   */
  private sayWords(events: BattleState['log']): number {
    const all = wordsOf(events, this.state.units, getCtx(this).pack), delay = (i: number): number => i * this.theme.motion.stagger.ms;
    const rows = new Map<string, number>(), line = new Map<string, number>(), shared = new Set<string>();
    let until = 0;
    const say = (w: WordView, i: number, over: readonly UnitFigure[], y: number): void => {
      this.fx.word(over.reduce((sum, o) => sum + o.center.x, 0) / over.length, y, w, delay(i));
      if (over.some(o => o.side === 'ally')) until = Math.max(until, this.fx.wordMs(w, delay(i)));
    };
    const top = (f: UnitFigure): number => f.slot.y + f.slot.h * 0.06;
    const row = (uid: string): number => {
      const n = rows.get(uid) ?? 0;
      rows.set(uid, n + 1);
      return n;
    };
    all.forEach((w, i) => {
      if (!w.big || shared.has(w.word)) return;
      const same = all.filter(o => o.big && o.word === w.word).map(o => this.figures.get(o.uid)!);
      if (same.length > 1) shared.add(w.word);
      const n = row(w.uid), gap = w.word === '완벽한 막기!' ? 112 : w.word === '자세 붕괴!' ? 66 : 48;
      const y = Math.max(WORD_TOP.big, Math.min(...same.map(top)) - n * 62 - gap);
      for (const f of same) line.set(f.uid, Math.max(line.get(f.uid) ?? 0, y));
      say(w, i, same, y);
    });
    rows.clear();
    all.forEach((w, i) => {
      if (w.big) return;
      const f = this.figures.get(w.uid)!, n = row(w.uid), under = line.get(w.uid);
      say(w, i, [f], under === undefined ? Math.max(WORD_TOP.small, top(f) - n * 62 - 48) : under + 88 + n * 56);
    });
    return until;
  }

  /**
   * 전원 협공 (spec 2026-12-22-battle-break §1): its cut-in (RallyCut), then every ally strikes in
   * turn, config fxRallyStepMs apart, and the hp falls with the last blow. The same ally is still to
   * act after it.
   */
  private playRally(next: BattleState, events: BattleState['log']): void {
    const ctx = getCtx(this), t = this.theme, m = t.motion, knobs = ctx.tuning.battle, ms = (v: number): number => this.fx.ms(v);
    const standing = this.state.units.filter(u => u.side === 'ally' && u.hp > 0).map(u => u.uid);
    const blows = events.filter(e => e.t === 'damage' && e.dst !== undefined);
    this.refresh();
    this.rallyCut.play(standing, ms(knobs.rallyCutMs), () => {
      blows.forEach((e, i) => this.fx.wait(ms(1 + i * knobs.rallyStepMs), () => {
        const by = this.figures.get(e.src)!, f = this.figures.get(e.dst!)!, home = by.home, last = i === blows.length - 1;
        this.fx.field.bringToTop(by.box);
        const lane = standing.indexOf(e.src);
        const x = f.center.x + (lane - (standing.length - 1) / 2) * Math.min(112, f.slot.w / standing.length);
        const y = f.center.y + (lane % 2 ? 48 : -48);
        this.tweens.chain({ targets: by.box, tweens: [
          { x: home.x + knobs.lungePx * 1.6, duration: ms(m.strike.ms), ease: m.strike.ease },
          { x: home.x, duration: ms(m.settle.ms), ease: m.settle.ease },
        ] });
        this.fx.popup(x, y - 49, { dst: e.dst!, amount: e.amount ?? 0, style: 'crit' }, 0, m.hitStop.ms, { punch: last ? knobs.punchCritScale : undefined, tagged: false });
        this.fx.impacts.drive(by.center.x, by.center.y, 1, t.colors.surge, last);
        this.sfx(rallyCue(last, lane));
        this.fx.hit(last ? 'finish' : lane % 2 ? 'rush' : 'strike', x, y, Math.min(f.slot.w, f.slot.h, 414), t.colors.gold, 1, last, i, false);
        if (!last) this.flashHit(f, false);
        this.fx.shake(last ? 'ultimate' : 'crit');
      }));
      this.fx.wait(ms(1 + (blows.length - 1) * knobs.rallyStepMs + m.strike.ms), () => {
        this.state = next;
        this.refresh();
        const fell = this.dropFallen();
        for (const uid of new Set(blows.map(e => e.dst!))) {
          const f = this.figures.get(uid)!;
          if (!f.down) f.knockback(1, knobs.knockbackPx * 2, ms);
        }
        this.fx.wait(ms(Math.max(m.settle.ms, fell ? m.koSink.ms : 0)), () => {
          this.busy = false;
          this.next();
          this.publish();
        });
        this.publish();
      });
    });
    // After play: the checks see the cut up (and time a skip by it).
    this.publish();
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
    // 히트, the save field fatigue (spec 2026-12-21-lobby-care-overheat §2): every ally who fought, won or lost.
    const tired = foughtBattle(this.session.rs, battleFatigue(s, ctx.tuning), battleTally(s));
    const over = onBattleEnd(tired, won ? 'win' : 'lose', hpAfterBattle(tired, allies), ctx.pack, ctx.rng, ultAfterBattle(tired, allies), ctx.tuning);
    const rs = restBetween(over, ctx.progress, ctx.pack, ctx.tuning);
    // A battle that ends the run lost tells the result why (spec 2026-12-26-battle-teaching §5); a won
    // battle that left nobody standing (R31) was worn down.
    const loss: RunLoss | null = rs.status === 'lost' ? { cause: lossCause(s) ?? 'worn', auto: this.session.auto } : null;
    this.session = { ...this.session, rs, dealt, ...(loss ? { loss } : {}) };
    setRun(this, this.session);
    this.nextScene = rs.status === 'pick' ? 'Augment' : rs.status === 'battle' ? 'Run' : 'Result';
    this.refresh();
    this.publish();
    // The augment pick is built while the band plays, a little each frame, hidden (P5).
    if (this.nextScene === 'Augment') this.scene.launch('Augment', { over: this.scene.key });
    // Before the band sets `leaving`, so it sounds.
    const band = won ? '승리' : '패배';
    this.sfx(BAND_CUES[band]);
    this.fx.banner(band, () => {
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

  /** The living units a skill reaches or may be aimed at. */
  private validTargets(sk: SkillDef): Unit[] {
    const actor = this.actor();
    if (!actor) return [];
    if (sk.target === 'self') return [actor];
    const foes = sk.target === 'enemy' || sk.target === 'allEnemies';
    const side = foes === (actor.side === 'ally') ? 'enemy' : 'ally';
    return this.state.units.filter(u => u.side === side && u.hp > 0);
  }

  /** Arms skill `id` (null: none), aimed at its best target. */
  private arm(id: string | null): void {
    const ctx = getCtx(this), actor = this.actor();
    this.armed = id;
    this.aimed = id && actor ? bestTarget(this.state, actor.uid, id, ctx.pack, ctx.tuning) : null;
  }

  /** True while a tap on the fight counts. */
  private takesTaps(): boolean {
    return this.awaiting && !this.busy && !this.leaving && !this.paused && !this.modal && !this.guide;
  }

  /**
   * A skill cell or the ultimate button: arms the skill and sounds the tap (rule 12: a tap place
   * that is no Button sounds it once the screen takes the tap); the armed one again uses it on the
   * aimed target (playerAct: its blows sound instead, a guard's or a heal's tap sounds the tap).
   */
  private tapSkill(id: string): void {
    if (!this.takesTaps()) return;
    if (this.armed === id) return this.playerAct(id, this.aimed);
    this.arm(id);
    this.refresh();
    this.publish();
    this.sfx('ui.tap');
  }

  /** A unit tap: the armed skill goes to it (one that reaches several or himself: any of them will do). */
  private tapUnit(uid: string): void {
    if (!this.takesTaps() || !this.armed) return;
    const sk = getCtx(this).pack.skills[this.armed];
    if (!this.validTargets(sk).some(u => u.uid === uid)) return;
    this.playerAct(this.armed, sk.target === 'enemy' || sk.target === 'ally' ? uid : null);
  }

  /**
   * The player's action, from the tap that uses the armed skill (the cell again, or a unit). A
   * damage skill's blows sound for that tap; a guard, a heal or a charge strikes no blow and has no
   * sound of its own, so the tap that uses it sounds the tap (rule 12).
   */
  private playerAct(skill: string, target: string | null): void {
    const ctx = getCtx(this);
    this.resolve(() => act(this.state, this.state.turnQueue[0], skill, target, ctx.pack, ctx.rng, ctx.tuning));
    if (ctx.pack.skills[skill]?.kind !== 'damage') this.sfx('ui.tap');
  }

  /** The 전원 협공 button. */
  private callRally(): void {
    if (!this.takesTaps() || !canRally(this.state)) return;
    const ctx = getCtx(this);
    this.resolve(() => rally(this.state, ctx.pack, ctx.tuning));
  }

  private setFast(on: boolean): void {
    this.session = { ...this.session, fast: on };
    setRun(this, { ...(getRun(this) ?? this.session), fast: on });
    this.remember({ battleFast: on });
    this.refresh();
    this.publish();
  }

  private setAuto(on: boolean): void {
    this.session = { ...this.session, auto: on };
    setRun(this, { ...(getRun(this) ?? this.session), auto: on });
    this.remember({ battleAuto: on });
    if (on && this.seen && !this.seen.ids().includes('auto')) {
      this.seen.add('auto');
      this.noteAuto();
    }
    if (on) {
      this.awaiting = false;
      this.arm(null);
    }
    this.refresh();
    this.next();
    this.publish();
  }

  /** Keeps AUTO or 2× in the settings for the next launch's hunts (critique 42); a value already stored is not written again. */
  private remember(change: Pick<Settings, 'battleAuto'> | Pick<Settings, 'battleFast'>): void {
    const ctx = getCtx(this), next = { ...ctx.settings, ...change };
    if (next.battleAuto !== ctx.settings.battleAuto || next.battleFast !== ctx.settings.battleFast) commitSettings(this, next);
  }

  /**
   * The app went to the back (a call, the home key): the battle pauses, so it does not go on by
   * itself the moment the player comes back (critique 50). Capacitor's `pause` comes too.
   */
  private watchAway(): void {
    const away = (e: Event): void => { if ((e.type === 'pause' || document.visibilityState === 'hidden') && !this.paused) this.setPaused(true); };
    document.addEventListener('visibilitychange', away);
    document.addEventListener('pause', away);
    this.events.once('shutdown', () => {
      document.removeEventListener('visibilitychange', away);
      document.removeEventListener('pause', away);
    });
  }

  /**
   * The back button with no popup open (backRoute.ts): what a tap on the 일시정지 plate does, pausing
   * or going on, where a tap could reach the plate (not under a guide card; a cut-in plays under it,
   * so it pauses there as a tap would); nothing once the battle has ended or while it is leaving.
   */
  onBack(): boolean {
    if (!this.leaving && reachable(this, this.pauseBtn)) this.setPaused(!this.paused);
    return true;
  }

  /**
   * Pauses the battle (`on`: the veil and the pause panel up, the 막기 ring held) or goes on. Nothing
   * once the battle has ended (the 승리 / 패배 band, leaving), under a popup or a guide card. Returns
   * whether it acted, so the 일시정지 plate sounds only a tap it took; the back button and the app
   * going to the back call it and sound nothing.
   */
  private setPaused(on: boolean): boolean {
    if (this.ended || this.modal || this.guide) return false;
    const ctx = getCtx(this);
    this.paused = on;
    this.ring.hold(on);
    if (on) this.pausePanel.show(ctx.settings.block, this.session.rs.augments.map(id => ctx.pack.augments[id]?.name ?? id));
    // Going on hides the panel, maybe under a finger still holding 토벌 포기 (the back button): that
    // hold ends here, as a finger sliding off would end it.
    else this.pausePanel.cancelPresses();
    this.refresh();
    if (!on) this.next();
    this.publish();
    return true;
  }

  /**
   * The pause panel's 막기 판정: stored as the menu's setting would be; the next ring goes by it. False
   * (no tap sound) when nothing changes: the one in use already, or a popup still up (closing included).
   */
  private setBlock(assist: Settings['block']): boolean {
    const ctx = getCtx(this);
    if (this.modal || ctx.settings.block === assist) return false;
    commitSettings(this, { ...ctx.settings, block: assist });
    this.pausePanel.show(assist, this.session.rs.augments.map(id => ctx.pack.augments[id]?.name ?? id));
    this.publish();
    return true;
  }

  /**
   * The pause panel's 전투 도움말: every guide's rule, over the panel. False (no tap sound) when it
   * does not open: a popup still up (closing included), or the battle leaving.
   */
  private showHelp(): boolean {
    if (this.modal || this.leaving) return false;
    this.modal = openGuideHelp(this, this.theme, () => {
      this.modal = null;
      this.next();
      this.publish();
    });
    this.publish();
    return true;
  }

  /**
   * The pause panel's 토벌 포기 (after its hold): the battle is given up as lost — those who fought
   * it tire, as after any battle — and the result opens (토벌 실패). False (the hold sounds no tap)
   * when it is not given up: the battle over or leaving, a popup still up (closing included), or not paused.
   */
  private forfeit(): boolean {
    if (this.ended || this.leaving || this.modal || !this.paused) return false;
    // Given up mid-fight: the result's tip reads it as worn down (lossCause is null while it goes on).
    this.settleLost(true, { cause: lossCause(this.state) ?? 'worn', auto: this.session.auto });
    return true;
  }

  // --- guides --------------------------------------------------------------------------------

  /**
   * As ally `actor`'s turn opens: the first guide whose moment it is that this device has not seen
   * (core battleGuide dueGuide) opens over the battle, which goes on when it closes. True if one did.
   * One a turn: the turn a card closed on does not open the next due one (that waits for a later
   * turn). 전원 협공 and the ultimate are taught on the player's own turn only, where their buttons
   * are his to press (under AUTO the 협공 button is not up, and AUTO presses both itself).
   */
  private teach(actor: Unit): boolean {
    if (!this.seen || this.guide) return false;
    const ctx = getCtx(this), s = this.state, at = `${actor.uid}@${s.log.length}`;
    if (this.taughtAt === at) return false;
    const own = this.awaiting;
    const m = allyMoment(s, this.index, ctx.pack, { rally: own && canRally(s), ult: own && canUltimate(s, actor.uid, ctx.pack, ctx.tuning) });
    const id = dueGuide(m, this.seen.ids());
    if (!id) return false;
    this.taughtAt = at;
    this.showGuide(id, this.guideFocus(id, actor), () => {
      this.refresh();
      this.next();
      this.publish();
    });
    return true;
  }

  /** What guide `id` lights on ally `actor`'s turn (world px rects). */
  private guideFocus(id: GuideId, actor: Unit): Rect[] {
    const ctx = getCtx(this), pack = ctx.pack, s = this.state;
    const cells = this.board.targets().filter(c => c.id !== null);
    const foes = s.units.filter(u => u.side === 'enemy' && u.hp > 0);
    const plate = (uid: string): Rect[] => {
      const p = this.plates.get(uid);
      return p ? [{ ...p.rect }] : [];
    };
    if (id === 'weak') {
      const weakTo = (f: Unit, skill: string): boolean => {
        const sk = pack.skills[skill];
        return sk?.kind === 'damage' && sk.type !== undefined && (pack.enemies[f.defId].weak ?? []).includes(sk.type);
      };
      const usable = actor.skills.filter(k => canUse(s, actor.uid, k, pack));
      const foe = foes.find(f => usable.some(k => weakTo(f, k)));
      if (!foe) return [];
      return [...plate(foe.uid), ...cells.filter(c => usable.includes(c.id!) && weakTo(foe, c.id!)).map(c => ({ ...c.rect }))];
    }
    if (id === 'rally') return [{ ...HUD.rally }, ...foes.filter(f => f.broken).flatMap(f => plate(f.uid))];
    if (id === 'ult') return [{ ...(this.ultBtn.target()?.rect ?? HUD.ult) }];
    if (id === 'heat') return [{ ...HUD.heat }, ...cells.filter(c => (pack.skills[c.id!]?.heat ?? 0) < 0).map(c => ({ ...c.rect }))];
    return [];
  }

  /**
   * Opens guide `id`'s card lighting `focus`, marks it seen on this device, and holds the fight until
   * it is tapped away (`after` then runs). Its line is drawn from its pool (design/narrative/scripts/
   * lines-battle-guide.md, or the content server's) apart from the battle's dice; with none, the
   * rule alone shows.
   */
  private showGuide(id: GuideId, focus: Rect[], after: () => void): void {
    const ctx = getCtx(this), def = guideOf(id), raw = pickLine(ctx.pack, guidePool(id), Math.random);
    this.seen?.add(id);
    const who = raw?.speaker ? castOf(ctx.pack)[raw.speaker] : undefined;
    const speaker = who && ctx.pack.characters[who] ? { id: who, name: characterName(ctx.pack, who) } : null;
    const line = raw ? personalizeLine(raw, { name: ctx.progress.playerName, title: ctx.playerTitle }).text : '';
    this.guide = id;
    // AUTO's note would stand over the card: it goes, and comes back when the card closes.
    if (this.autoNote?.active) {
      this.autoNote.destroy();
      this.autoNote = null;
      this.autoNoteHeld = true;
    }
    this.guideCard.show({ title: def.title, speaker, line, rule: def.rule, focus }, () => {
      this.guide = null;
      if (this.leaving) return;
      if (this.autoNoteHeld) {
        this.autoNoteHeld = false;
        this.noteAuto();
      }
      after();
      this.publish();
    }, () => {
      // Every guide off on this device, the care room's too (seenGuides.ts EVERY_GUIDE).
      this.guidesOff = true;
      this.seen?.add(...EVERY_GUIDE);
    });
    this.publish();
  }

  /**
   * AUTO's first use on this device (setAuto marks it seen): a note (it holds nothing) that 막기 is
   * still the player's. A guide card that comes up while it shows takes it down and shows it again
   * when it closes (showGuide).
   */
  private noteAuto(): void {
    const ctx = getCtx(this), def = guideOf('auto'), raw = pickLine(ctx.pack, guidePool('auto'), Math.random);
    const who = raw?.speaker ? castOf(ctx.pack)[raw.speaker] : undefined;
    const said = raw ? personalizeLine(raw, { name: ctx.progress.playerName, title: ctx.playerTitle }).text : '';
    const lines = [...(said ? [{ text: who && ctx.pack.characters[who] ? `${characterName(ctx.pack, who)} · ${said}` : said }] : []), { text: def.rule }];
    this.autoNote = showToast(this, this.theme, lines, ctx.tuning.guideToastMs);
  }

  /** The augments taken this run, over the battle (it holds); true if the list opened. */
  private showAugments(): boolean {
    if (this.modal || this.leaving) return false;
    const ctx = getCtx(this);
    this.modal = openAugmentInfo(this, this.theme, '획득 증강', this.session.rs.augments.map(id => ctx.pack.augments[id]), () => {
      this.modal = null;
      this.next();
      this.publish();
    });
    this.publish();
    return true;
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
    this.settleLost(begun);
  }

  /**
   * The run is settled as lost from this battle (fail(), forfeit()) and the result opens; `begun` as
   * fail()'s. `loss` is why, for the result's tip (forfeit()); none when the rules failed.
   */
  private settleLost(begun: boolean, loss: RunLoss | null = null): void {
    const ctx = getCtx(this);
    this.leaving = true;
    this.ended = true;
    this.awaiting = false;
    this.gapTimer?.remove();
    this.gapTimer = null;
    const rs = this.session.rs;
    // A battle given up still tires those who fought it.
    const fought = begun ? foughtBattle(rs, battleFatigue(this.state, ctx.tuning), battleTally(this.state)) : rs;
    if (rs.status === 'battle') setRun(this, { ...this.session, rs: onBattleEnd(fought, 'lose', {}, ctx.pack, ctx.rng), ...(loss ? { loss } : {}) });
    wipeTo(this, this.theme, 'Result');
  }

  // --- sound ---------------------------------------------------------------------------------

  /**
   * Asks for moment `key`'s effect (ui/soundCue.ts) and returns the started one; nothing once the
   * battle is leaving (토벌 포기, the rules failing, the band gone), so the blows and falls of an
   * action still under way pass in silence. The 승리 / 패배 band sounds before `leaving` is set.
   */
  private sfx(key: SfxKey): CueHandle | null {
    return this.leaving ? null : soundCue(this, key);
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
      stage: { place: this.place, key: this.backdrop },
      round: s.round,
      roundLimit: ctx.tuning.battleRoundLimit,
      turn: s.result === 'ongoing' ? s.turnQueue[0] ?? null : null,
      awaiting: this.awaiting,
      armed: this.armed,
      aimed: this.aimed,
      heat: { now: s.heat, max: s.heatMax },
      rally: {
        ready: this.rallyBtn?.shown ?? false, played: this.rallyCut?.played ?? 0, skipped: this.rallyCut?.skipped ?? 0, cutin: this.rallyCut?.active ?? false, rect: { ...HUD.rally },
      },
      block: { ring: this.ring?.now ? { ...this.ring.now } : null, met: [...this.blocks] },
      hint: this.hint?.visible ? this.hintText.text : '',
      paused: this.paused,
      // The pause panel's buttons while it is up (spec 2026-12-26-battle-teaching §4).
      pausePanel: this.paused && this.pausePanel ? this.pausePanel.targets() : null,
      // A popup over the battle (the augment descriptions, 전투 도움말).
      popup: this.modal !== null,
      // The guide card up (spec 2026-12-26-battle-teaching §1): which, where, its 안내 끄기, the places it lights.
      guide: this.guideCard?.shown ? { id: this.guide, rect: this.guideCard.rect, off: this.guideCard.offRect, lit: this.guideCard.lit.map(r => ({ ...r })) } : null,
      // The 막기 ring under way when it is the first practice: its pace and the closes it has left.
      practice: this.ring?.practice ? { ...this.ring.practice } : null,
      units: s.units.map(u => ({ uid: u.uid, defId: u.defId, side: u.side, hp: u.hp, max: u.stats.hp, guard: u.guard, ult: u.ult, posture: u.posture, postureMax: u.postureMax, broken: u.broken, gathered: u.gathered })),
      art: {
        figures: Object.fromEntries([...this.figures].map(([uid, f]) => [uid, f.art])),
        faces: { ...this.panel?.art },
      },
      ultimate: {
        max: ctx.tuning.ultMax, carried: { ...this.carried }, cutin: this.cutIn?.current ?? null,
        played: this.cutIn?.played ?? 0, skipped: this.cutIn?.skipped ?? 0, hits: this.ultHits,
      },
      intents: [...this.badges].filter(([uid]) => this.unit(uid).hp > 0 && s.result === 'ongoing').flatMap(([uid, b]) => {
        const iv = this.intent(uid);
        return iv ? [{ ...iv, badge: { ...b.rect }, text: b.text.text, visible: b.visible }] : [];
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
        enemies: Object.fromEntries([...this.foes.values()].map(f => [f.uid, rect(f)])),
        allies: Object.fromEntries([...this.allies.values()].map(f => [f.uid, rect(f)])),
      },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
