import { FIXED_LABEL, openRoster, roleOf, rosterOpen } from './RosterPicker';
// Party — 편성 (docs/ui/ui-direction.md §3.6, R13, R26; spec 2026-12-22-battle-break §9), over the
// place the hunt is in. Eye path: the party row on top (the team now) → the owned row under it (who
// could swap in) → the detail panel → the primary button.
//   slots     tuning.partyMax slots across the safe width (five 336x384 with the shipped config):
//             a member's picture fills the whole card, his number and level on top and, on a dark
//             band at its foot, his name, 전투력 and the attack types he can strike with; an empty
//             slot is an unlit frame with a cross and "비어 있음". The member shown in the detail
//             panel has the gold edge. A slot tap shows that member there. State tags down a
//             member's left edge under his number: gold "고정" for a 고정 출격 member, "과열" for an
//             overheated one.
//   fixed     고정 출격 (통합 할 일 8, spec 2026-12-26-hunt-episodes-fixed-sortie §4): the hunt's fixed
//             members (core party.ts fixedMembers: the run's own, else its chapter's; editing only,
//             the lobby's chapter's) stand in the first slots (withFixed) and never leave: a tap on
//             one's chip keeps him and the note says "<이름은/는> 고정 출격이라 뺄 수 없어요". An
//             overheated fixed member stays in his slot too. A hunt no chapter lists fixes no one
//             unless its own RunDef has fixed.
//   owned     one 136x144 chip per roster character, his face over his name, his level in the
//             corner (drag scrolls when the row overflows); a dark frame for each character who has
//             not joined yet (core/eventViews.ts charactersToCome): no face, no name, except one a
//             season brings, who comes first with "기간 한정" and his name while his event is coming,
//             open or in its reward days, and is left out once it has closed (spec 2026-12-23 D8).
//             A tap puts the character into the first empty slot, or takes a member
//             out (the slots after it close up); either way the detail panel shows that character. A
//             full party takes no one and says so. Members carry the verdigris "편성" tag, fixed
//             members a gold "고정" one instead; 전체 명단 (RosterPicker) says "고정" for them too.
//   foes      headed for a run: its enemies beside the owned row, with their weaknesses — a mark is
//             lit when someone in the party can strike it, so what to bring is a real choice.
//   detail    PartyDetail: six stats, each upgrade bought through a confirm popup (buyUpgrade),
//             saved at once (commitProgress) and counted off the wallet; or his skills and traits.
//             When a 강화 teaches him something, LearnCall says so across the screen. 다음 결속 over
//             its foot: his next 결속 장면 (core/bond.ts nextBond) and how far along, the stats it
//             asks marked on their rows (통합 할 일 5).
//   bond      the popup says when the 강화 would open one of his 결속 장면 ("이 강화로 결속 장면이
//             열려요" and its title) or meet one of its conditions (core/bondChange.ts upgradeBond).
//             Bought, a 강화 that opened one (bondsOpened) asks "새 결속 장면" once LearnCall has
//             gone: 지금 보기 plays it (the story comes back here), 나중에 closes.
//   summary   total 전투력 (core combatPower, weights from config), "편성 n / partyMax", the attack
//             types the party covers and a note line: why 편성 완료 is off, that the party is full,
//             that a 고정 출격 member cannot leave, or which fixed member must be calmed first (먼저 진정).
//   primary   the draft party is saved as progress.party only here and by the 소탕 popup's 소탕
//             (sweep below), never with 0 members
//             (disabled, and the note says why). Opened from the lobby's 출격 the screen carries
//             { runId }: then the primary reads 출격 and saves and starts the Run scene with
//             { runId } — once Run exists (isImplemented); a run with an intro story it has not
//             seen yet (RunDef `intro`, core/story.ts runIntro) plays that first, with { sceneId,
//             run }, and the story's end starts the run. Until then it stays 편성 완료 (save,
//             back to the lobby) with "출격 준비 중" beside the label. Opened without a run (the
//             lobby's 편성 tile, ?scene=Party) it is 편성 완료. Headed for a run while a fixed member
//             is overheated (core care.ts hotFixed) it reads 먼저 진정, the note line says "<이름이/가>
//             과열이라 진정해야 출격할 수 있어요", and the tap saves the draft and opens the care room on
//             him (Care { char }), where 과열 진정 is; the hunt itself would not start (beginRun).
//             Opened from the event hub (a season hunt whose RunDef fixes him) it stays 출격 but off,
//             with that note: the care room leads back only to the lobby and the way back to the hub
//             would be lost, so the player goes back to the hub himself.
//   sweep     소탕 (통합 할 일 15의 2; spec 2026-12-30-sweep-design): headed for a run the player has won
//             at least once (its record's clears), a narrow secondary 소탕 left of the primary, in the
//             gap between the band and it. What keeps 출격 off (no one in the party, a hot 고정 출격
//             member, the season over, held at the event hub) keeps it off too. A tap opens its popup
//             (SweepPopup.ts): with every medal of the run in the record, 「소탕할까요?」 with what one
//             sweep pays and who it would overheat, whose 소탕 saves the draft as the primary does
//             and settles the run without its battles on the result screen (runSession.ts
//             beginSweep); else 「아직 소탕할 수 없어요」 with the medals the record holds and lacks.
//   address   ?scene=Party&run=<id> (a test or dev address) opens the screen headed for that run, on
//             its first start only.
//   back      the back plate returns to the lobby and drops the unsaved draft; upgrades bought
//             here are already saved. Opened for an event's hunt (`from: 'Event'`, eventRoute.ts) it
//             returns to the event hub instead, and 출격 carries that way back into the run. A
//             season hunt no open event leads to any more (core/events.ts seasonShut at
//             ctx.clock.now(): the event closed meanwhile) is not started: the primary reads 기간 종료, off.
import * as Phaser from 'phaser';
import { bondsOpened, nextBond, type BondGoal } from '../core/bond';
import { statsAsked, upgradeBond, type UpgradeBond } from '../core/bondChange';
import { callGains } from '../core/bondView';
import { fatigueOf, hotFixed, isOverheated } from '../core/care';
import { josa } from '../core/format';
import { TYPE_NAMES, characterName, formatStat, runTitle } from '../core/labels';
import { EVENT_LIMITED_TEXT, seasonShut } from '../core/events';
import { charactersToCome, type CharacterToCome } from '../core/eventViews';
import { MEDAL_NAMES } from '../core/grade';
import { levelOf, newlyLearned } from '../core/growth';
import { ATTACK_TYPES, attackTypesOf, combatPower, fixedMembers, isPartyValid, partyPower, runFoes, statRows, toggleMember, withFixed } from '../core/party';
import { huntRecord } from '../core/records';
import { STAT_KEYS, buyUpgrade, effectiveStats } from '../core/stats';
import { runIntro } from '../core/story';
import { canSweep, sweepMedals, sweepPay } from '../core/sweep';
import type { AttackType, StatBlock } from '../core/types';
import { params } from '../hook';
import { isImplemented, startSceneFromAddress } from '../startup';
import { faceArt, portraitKey, textureResolver } from '../ui/art';
import { BAKE, portraitTexture } from '../ui/bake';
import { drawTypePlate } from '../ui/battleMarks';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { SAFE, centerCamera, slots, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { ResourceBar } from '../ui/ResourceBar';
import { addStateTag, drawLock } from '../ui/marks';
import { HAIRLINE, framePoints, insetPolygon, tagPoints } from '../ui/shapes';
import { soundCue } from '../ui/soundCue';
import { addVeiledStage, foeLook } from '../ui/stage';
import { addText, fitText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, getCtx, statsOf, type GameCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { addPill, pillWidth } from './eventLook';
import { carry, eventReturnOf, hubData, type EventReturn } from './eventRoute';
import { GameMenu } from './GameMenu';
import { publishState } from './hookState';
import { callLearned } from './LearnCall';
import { PartyDetail, openUpgrade } from './PartyDetail';
import { beginSweep } from './runSession';
import { openSweep, openSweepLocked } from './SweepPopup';
import type { CareData } from './CareScene';
import type { StoryData } from './StoryScene';
import { uiBounds } from './uiBounds';

/**
 * What starts the party screen: the run the lobby's 출격 heads for, if any; from the event hub, the
 * way back to it (eventRoute.ts). Coming back from a 결속 장면 played here (StoryData `party`): the
 * draft as it was (members no longer able to go are left out) and the member it showed.
 */
export type PartyData = { runId?: string; from?: 'Event'; eventId?: string; draft?: string[]; selected?: string };

// §3.1 / §3.6 layout (world px).
const BACK = { x: 72, y: 16 } as const;
/** The primary's label for a season hunt whose event is over. */
const SHUT_LABEL = '기간 종료';
/** The primary's label headed for a run while a 고정 출격 member is overheated: it opens his care room. */
const CALM_LABEL = '먼저 진정';
const TITLE = { x: 184, cy: 48 } as const;
/** The party row: partyMax slots share this width, gutters of space[5] between them. */
const SLOTS = { x: 72, y: 182, w: 1060, h: 472 } as const;
const OWNED = { x: 72, y: 698, w: 760, h: 144 } as const;
/** The roster button on the owned row's right. */
const ROSTER = { x: 856, y: 716, w: 276, h: 108 } as const;
const CHIP = { w: 136, h: 144, tagW: 60, tagH: 30 } as const;
const DETAIL = { x: 1190, y: 300, w: 658, h: 616 } as const;
/** The band along the bottom, level with the primary button's foot: the party's summary, and headed for a run its enemies on the left. */
const BAND = { x: 72, y: 900, w: 1060, h: 140 } as const;
const FOES = { w: 616, cellW: 280, pic: 74 } as const;
/** The note line between the owned row and the band. */
const NOTE = { x: 72, cy: 871 } as const;
/** 소탕: the secondary's width, so it stands in the gap between the band and the primary (space[5] either side). */
const SWEEP_W = 188;
/** The summary's type plates beside a run's enemies: smaller, with each name under its plate (band px). */
const NARROW_PLATE = { size: 36, y: 80, nameY: 119 } as const;
/** The state tags down a slot's left edge under its number (고정, 과열): size, first top, gap. */
const SLOT_TAG = { w: 72, h: 30, y: 60, gap: 6 } as const;
/** The cross of an empty slot: arm length and stroke. */
const CROSS = { arm: 34, stroke: 4 } as const;
/** How dark the place behind the screen is. */
const VEIL = 0.46;
/** A season character's frame edge (ember, faint: the gold edge is the picked chip's). */
const LIMITED_EDGE_ALPHA = 0.45;
/** The "새 결속 장면" popup: its width and its two buttons' widths (§3.2: a popup's primary is 360). */
const BOND_CALL = { w: 800, laterW: 280, playW: 360 } as const;
/** A Phaser rectangle (getBounds) as a Rect, for the checks. */
const rectOf = (r: Phaser.Geom.Rectangle): Rect => ({ x: r.x, y: r.y, w: r.width, h: r.height });
/** The world rect of a modal's content area (Modal.contentRect, which is in its panel's coordinates), for the checks. */
const worldContent = (m: Modal): Rect => {
  const p = m.panel.bounds(), c = m.contentRect();
  return { x: p.x + c.x, y: p.y + c.y, w: c.w, h: c.h };
};
/** The popup lines a 강화 gets for its 결속 장면 (UpgradeBond kinds). */
const UPGRADE_BOND_LINES: Record<UpgradeBond['kind'], string> = { opens: '이 강화로 결속 장면이 열려요', meets: '결속 장면 조건 하나를 채워요' };

/** One party slot: its face (the member's picture), what is written on it, and the gold edge of the detail panel's member. */
type SlotView = { box: Phaser.GameObjects.Container; content: Phaser.GameObjects.Container; edge: Phaser.GameObjects.Graphics; rect: Rect; art: string | null };
/** One owned-row chip; `art` is the picture its face shows (null: the drawn stand-in). */
type ChipView = { body: Phaser.GameObjects.Container; edge: Phaser.GameObjects.Graphics; tag: Phaser.GameObjects.Container; rect: Rect; art: string | null };
/** One enemy of the run on the foes strip: its weaknesses' marks. */
type FoeCell = { g: Phaser.GameObjects.Graphics; weak: readonly AttackType[]; x: number; y: number };
/**
 * The "새 결속 장면" popup a bought 강화 opened: the scene, its modal, the 처음 볼 때 line (null when a
 * first view gives nothing) and its two buttons.
 */
type BondCall = { sceneId: string; title: string; modal: Modal; gains: Phaser.GameObjects.Text | null; play: Button; later: Button };

/** The party screen. */
export class PartyScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private runId: string | null = null;
  /** The event hub to go back to (a hunt opened from it), else null for the lobby. */
  private hub: EventReturn | null = null;
  private max = 0;
  /** The 고정 출격 members (core party.ts fixedMembers): they stand in the first slots and never leave. */
  private fixed: string[] = [];
  /** True once the screen has looked at the address for `?run=` (addressRun): only its first start may. */
  private addressRead = false;
  /** The party being edited; saved as progress.party only by the primary button and the 소탕 popup's 소탕 (sweep()). */
  private draft: string[] = [];
  /** The character the detail panel shows. */
  private selected = '';
  private note = '';
  private slotViews: SlotView[] = [];
  private chips = new Map<string, ChipView>();
  /** The characters still to come the owned row shows a dark frame for, in order. */
  private toCome: CharacterToCome[] = [];
  private foeCells: FoeCell[] = [];
  private ownedW = 0;
  private row!: Phaser.GameObjects.Container;
  private detail!: PartyDetail;
  private summary!: {
    power: Phaser.GameObjects.Text; count: Phaser.GameObjects.Text; types: Phaser.GameObjects.Graphics; typeAt: { x: number; y: number; size: number }[]; typeNames: Phaser.GameObjects.Text[];
    note: Phaser.GameObjects.Text; dot: Phaser.GameObjects.Graphics;
  };
  private cta!: Button;
  private ctaLabel = '';
  private ctaSub = '';
  /** True when the run is a season hunt no open event leads to now: 출격 is off (see the file comment). */
  private shut = false;
  private back!: Button;
  private menu!: Button;
  /** 전체 명단: the searchable roster list (RosterPicker). */
  private rosterButton!: Button;
  private wallet!: ResourceBar;
  private modal: Modal | null = null;
  /**
   * Which popup `modal` is: the 강화 confirm, the "새 결속 장면" a bought 강화 opened, or 소탕's: its
   * confirm (sweep) or the medals it still lacks (sweepLocked).
   */
  private modalKind: 'upgrade' | 'bond' | 'sweep' | 'sweepLocked' = 'upgrade';
  /** 소탕 left of the primary, headed for a run already won once; null otherwise (see the file comment). */
  private sweepBtn: Button | null = null;
  /** The open 소탕 popup's warning ("강태호가 과열돼요"), '' when it has none. */
  private sweepWarn = '';
  private gameMenu: GameMenu | null = null;
  private confirm: Button | null = null;
  /** The selected character's next 결속 장면 (null: none left), as the detail panel shows it. */
  private bond: BondGoal | null = null;
  /** What the open 강화 popup says about his 결속 장면, if anything. */
  private upgradeBond: UpgradeBond | null = null;
  /** A 결속 장면 the bought 강화 opened, waiting for the popup and LearnCall to go before it is asked. */
  private pendingBond: { sceneId: string; title: string } | null = null;
  /** True while LearnCall says what a bought 강화 taught. */
  private learning = false;
  private bondCall: BondCall | null = null;

  constructor() { super('Party'); }

  create(data?: PartyData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors;
    screenMusic(this, 'party');
    this.ready = false;
    this.leaving = false;
    this.modal = null;
    this.modalKind = 'upgrade';
    this.sweepBtn = null;
    this.sweepWarn = '';
    this.gameMenu = null;
    this.confirm = null;
    this.bond = null;
    this.upgradeBond = null;
    this.pendingBond = null;
    this.learning = false;
    this.bondCall = null;
    this.slotViews = [];
    this.chips = new Map();
    this.toCome = [];
    this.foeCells = [];
    this.input.enabled = true;
    this.max = ctx.tuning.partyMax;
    const fromAddress = this.addressRun(), asked = data?.runId ?? fromAddress;
    this.runId = asked && ctx.pack.runs[asked] ? asked : null;
    this.hub = this.runId ? eventReturnOf(data) : null;
    if (asked && !this.runId) console.warn(`party: unknown run '${asked}'; editing the party only`);
    const roster = this.roster(ctx);
    // 고정 출격 (통합 할 일 8): the hunt's (or, editing only, the lobby's chapter's) fixed members.
    this.fixed = fixedMembers(ctx.pack, ctx.progress, this.runId, this.max);
    // 과열 (spec 2026-12-21-lobby-care-overheat §2): an overheated member cannot sortie, so a draft for a
    // run leaves him out, except a fixed member, who stays (the primary sends him to 과열 진정);
    // editing the party only keeps him where he is. The fixed members stand first.
    const start = Array.isArray(data?.draft) ? data.draft : ctx.progress.party;
    const kept = start.filter(id => roster.includes(id) && (this.runId === null || this.fixed.includes(id) || !this.hot(id, ctx)));
    this.draft = withFixed(kept, this.fixed, this.max);
    this.selected = data?.selected && roster.includes(data.selected) ? data.selected : this.draft[0] ?? roster[0] ?? '';
    this.note = '';
    centerCamera(this);
    addVeiledStage(this, t, 'garage', VEIL);

    // Top band (§3.1): back plate, title, wallet, menu plate (GameMenu: settings and help).
    this.back = new Button(this, BACK.x, BACK.y, { label: '뒤로', variant: 'plate', icon: 'back', theme: t, onTap: () => this.leave() }).setName('back');
    const title = addText(this, t, 'subheading', '편성', col.text).setOrigin(0, 0.5).setPosition(TITLE.x, TITLE.cy);
    if (this.runId) {
      // Which hunt this party is for, after the title.
      addText(this, t, 'caption', runTitle(ctx.pack, this.runId), col.textDim).setOrigin(0, 0.5).setPosition(title.x + title.width + t.space[5], TITLE.cy);
    }
    this.wallet = new ResourceBar(this, { currency: ctx.progress.currency, theme: t });
    const m = slots(t).menu;
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, theme: t, onTap: () => this.openMenu(),
    }).setName('menu');

    const entering: Phaser.GameObjects.Container[] = [];
    this.makeSlots().forEach(p => entering.push(p));
    this.ownedW = OWNED.w;
    this.add.graphics().fillGradientStyle(hexToInt(col.bg), hexToInt(col.bg), hexToInt(col.bg), hexToInt(col.bg), 0, 0.98, 0, 0.98)
      .fillRect(950, 0, 1200, 1080).setDepth(-1);
    this.rosterButton = new Button(this, ROSTER.x, ROSTER.y, {
      label: '전체 명단  +', width: ROSTER.w, height: ROSTER.h, variant: 'secondary', theme: t,
      // False (no tap sound) only when the picker is open already (openRoster).
      onTap: () => openRoster(this, roster, this.selected, id => this.tapChip(id), this.draft, this.fixed),
    }).setName('roster-list');
    addText(this, t, 'labelSmall', '출격 대원', col.paper).setPosition(72, 116);
    entering.push(this.makeOwnedRow(roster));
    if (this.runId) entering.push(this.makeFoes(this.runId));
    this.detail = new PartyDetail(this, DETAIL, {
      theme: t, stats: STAT_KEYS, sold: new Set(ctx.pack.upgrades.map(u => u.stat)), onUpgrade: stat => this.openUpgrade(stat),
      onTab: () => this.publish(),
    });
    entering.push(this.detail.panel, this.detail.head);
    entering.push(this.makeSummary());
    entering.push(this.makeCta());
    const sweep = this.makeSweep();
    if (sweep) entering.push(sweep);
    this.refresh();

    // Rhythm: the slots come in left to right, then the row, the detail, the summary, the button.
    const mo = t.motion;
    entering.forEach((c, i) => {
      const y = c.y;
      c.setAlpha(0).setY(y + t.space[5]);
      this.tweens.add({
        targets: c, alpha: 1, y, duration: mo.panelIn.ms, ease: mo.panelIn.ease, delay: i * mo.stagger.ms,
        onComplete: () => {
          // The fade-in ends at full strength: a primary that starts off (기간 종료, an empty party,
          // a hot 고정 member at the event hub) takes its dimmed look back.
          if (c === this.cta || c === this.sweepBtn) (c as Button).setDisabled((c as Button).disabled);
          if (i === entering.length - 1) { this.ready = true; this.publish(); }
        },
      });
    });
    wipeIn(this, t);
    this.publish();
  }

  // --- building ------------------------------------------------------------------------------

  /**
   * `?run=<id>` (a test or dev address, as runSession.ts defaultRunId reads it for the run screens)
   * on the screen's first start when the address opened it (`?scene=Party`); undefined on every
   * later start, so a 편성 tile after it never heads for that run.
   */
  private addressRun(): string | undefined {
    if (this.addressRead) return undefined;
    this.addressRead = true;
    return startSceneFromAddress() === 'Party' ? params.get('run') ?? undefined : undefined;
  }

  /** The roster characters the pack knows, in roster order. */
  private roster(ctx: GameCtx = getCtx(this)): string[] {
    return ctx.progress.roster.filter(id => ctx.pack.characters[id]);
  }

  /** partyMax slots across the party row, each with a tap zone (one the screen takes sounds the button tap); refresh() fills them. */
  private makeSlots(): Phaser.GameObjects.Container[] {
    const t = this.theme, gap = t.space[3];
    const w = (SLOTS.w - (this.max - 1) * gap) / this.max;
    return Array.from({ length: this.max }, (_, i) => {
      const rect = { x: SLOTS.x + i * (w + gap), y: SLOTS.y, w, h: SLOTS.h };
      const box = this.add.container(rect.x, rect.y), content = this.add.container(0, 0);
      const outer = framePoints(w, SLOTS.h, t.shape.frameCut);
      const edge = this.add.graphics()
        .lineStyle(4, hexToInt(t.colors.surge)).strokePoints(vecs(insetPolygon(outer, 1)), true, true).setVisible(false);
      const hit = this.add.zone(0, 0, w, SLOTS.h).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => { if (this.tapSlot(i)) soundCue(this, 'ui.tap'); });
      box.add([content, edge, hit]);
      this.slotViews.push({ box, content, edge, rect, art: null });
      return box;
    });
  }

  /** The owned row: a chip per roster character, then a dark one per character still to join; drag scrolls it when it overflows. */
  private makeOwnedRow(roster: readonly string[]): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space, pitch = CHIP.w + sp[4];
    const holder = this.add.container(0, 0);
    this.row = this.add.container(0, 0);
    holder.add(this.row);
    const ctx = getCtx(this), left = -CHIP.w / 2, top = -CHIP.h / 2;
    const outline = tagPoints(CHIP.w, CHIP.h, t.shape.tagCut).map(p => ({ x: p.x + left, y: p.y + top }));
    roster.forEach((id, i) => {
      const x = OWNED.x + i * pitch, y = OWNED.y;
      const body = this.add.container(x + CHIP.w / 2, y + CHIP.h / 2);
      const pick = faceArt(textureResolver(this.textures), id);
      const face = this.add.image(0, 0, portraitTexture(this, t, 'party-chip', CHIP.w, CHIP.h, {
        shape: (w, h) => tagPoints(w, h, t.shape.tagCut), char: id, art: pick?.key ?? null, focusY: pick?.focusY ?? 0, band: 0.36,
      })).setScale(1 / BAKE);
      const edge = this.add.graphics().lineStyle(3, hexToInt(col.gold)).strokePoints(vecs(insetPolygon(outline, 1)), true, true);
      const name = addText(this, t, 'caption', '', col.text).setOrigin(0.5).setPosition(0, -top - 19);
      fitText(name, characterName(ctx.pack, id), { w: CHIP.w - 2 * sp[2], h: 34 });
      const level = addText(this, t, 'numberSmall', `LV ${levelOf(ctx.progress, id, ctx.tuning)}`, col.gold).setOrigin(0, 0.5).setPosition(left + sp[3], top + 32);
      const lv = this.add.container(0, 0, [this.add.graphics().fillStyle(hexToInt(col.bg), 0.78).fillRect(left + 2, top + 18, level.width + 2 * sp[3] - 4, 28), level]);
      // A member's tag: verdigris 편성, or gold 고정 for a 고정 출격 member (he is always in the party).
      const fixed = this.fixed.includes(id);
      const tagFace = this.add.graphics().fillStyle(hexToInt(fixed ? col.gold : col.accent2)).fillRect(0, 0, CHIP.tagW, CHIP.tagH);
      const tagText = addText(this, t, 'caption', fixed ? FIXED_LABEL : '편성', col.bg).setOrigin(0.5).setPosition(CHIP.tagW / 2, CHIP.tagH / 2);
      const tag = this.add.container(CHIP.w / 2 - CHIP.tagW, top, [tagFace, tagText]);
      const hit = this.add.zone(0, 0, CHIP.w, CHIP.h).setInteractive({ useHandCursor: true });
      const heat = this.hot(id, ctx) ? [addStateTag(this, t, { x: left, y: top + 50, w: 72, h: 30 }, '과열', col.danger)] : [];
      body.add([face, lv, name, tag, ...heat, edge, hit]);
      this.row.add(body);
      this.chips.set(id, { body, edge, tag, rect: { x, y, w: CHIP.w, h: CHIP.h }, art: pick?.key ?? null });
      // Press: tapDown / tapUp from the chip's centre; a tap (not a drag) toggles membership and sounds the button tap.
      const press = (scale: number, m: { ms: number; ease: string }): void => {
        this.tweens.killTweensOf(body);
        this.tweens.add({ targets: body, scale, duration: m.ms, ease: m.ease });
      };
      hit.on('pointerdown', () => press(t.shape.pressScale, t.motion.tapDown));
      hit.on('pointerout', () => press(1, t.motion.tapUp));
      hit.on('pointerup', (p: Phaser.Input.Pointer) => {
        press(1, t.motion.tapUp);
        if (p.getDistance() <= sp[4] && this.tapChip(id)) soundCue(this, 'ui.tap');
      });
    });
    // Who is still to come: unlit frames, as many as fit the row (no name, no face: the story tells),
    // a season's character first with 기간 한정 and his name (charactersToCome).
    const room = Math.floor((this.ownedW + sp[4]) / pitch);
    this.toCome = charactersToCome(ctx.pack, ctx.progress, ctx.clock.now()).slice(0, Math.max(0, room - roster.length));
    this.toCome.forEach((c, k) => {
      const frame = this.add.container(OWNED.x + (roster.length + k) * pitch + CHIP.w / 2, OWNED.y + CHIP.h / 2);
      const g = this.add.graphics();
      g.fillStyle(hexToInt(col.bg), 0.55).fillPoints(vecs(outline), true)
        .lineStyle(t.shape.edge, hexToInt(c.limited ? col.accent : col.panelEdge), c.limited ? LIMITED_EDGE_ALPHA : 0.7).strokePoints(vecs(insetPolygon(outline, 1)), true, true);
      drawLock(g, t, -15, -17, 30, mix(col.panelEdge, col.textDim, 0.4));
      frame.add(g);
      if (c.limited) {
        const pill = addPill(this, t, 0, 0, EVENT_LIMITED_TEXT, col.accent, 'solid');
        frame.add(pill.setPosition(-pillWidth(pill) / 2, top + sp[3]));
        const name = addText(this, t, 'caption', '', col.textDim).setOrigin(0.5).setPosition(0, -top - 19);
        fitText(name, characterName(ctx.pack, c.id), { w: CHIP.w - 2 * sp[2], h: 34 });
        frame.add(name);
      }
      holder.add(frame);
    });

    // Drag scrolls the row between its first and last chip; chips outside the row are hidden.
    const scrollMax = Math.max(0, roster.length * pitch - sp[4] - this.ownedW);
    let from: number | null = null;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!rosterOpen(this) && p.worldY >= OWNED.y && p.worldY < OWNED.y + OWNED.h && p.worldX < OWNED.x + this.ownedW) from = this.row.x;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (from === null || !p.isDown || scrollMax === 0) return;
      this.row.x = Math.max(-scrollMax, Math.min(0, from + (p.x - p.downX)));
      this.clipRow();
    });
    this.input.on('pointerup', () => { from = null; });
    this.clipRow();
    return holder;
  }

  /** Hides the chips that do not lie wholly inside the owned row (it scrolls). */
  private clipRow(): void {
    for (const c of this.chips.values()) {
      const x = c.rect.x + this.row.x;
      c.body.setVisible(x >= OWNED.x && x + CHIP.w <= OWNED.x + this.ownedW);
    }
  }

  /** The run's enemies beside the owned row: each kind's picture, name and weaknesses; refresh() lights the ones the party covers. */
  private makeFoes(runId: string): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space, ctx = getCtx(this), foes = runFoes(ctx.pack, runId);
    const box = this.add.container(BAND.x, BAND.y), g = this.add.graphics();
    const outer = tagPoints(FOES.w, BAND.h, t.shape.tagCut);
    g.fillStyle(hexToInt(col.bg), 0.62).fillPoints(vecs(outer), true)
      .lineStyle(HAIRLINE, hexToInt(col.panelEdge)).strokePoints(vecs(insetPolygon(outer, HAIRLINE / 2)), true, true)
      .fillStyle(hexToInt(col.danger)).fillRect(0, t.shape.tagCut, 4, BAND.h - t.shape.tagCut);
    box.add([g, addText(this, t, 'caption', '토벌 대상', col.textDim).setPosition(sp[5], sp[3])]);
    const w = Math.min(FOES.cellW, (FOES.w - 2 * sp[4]) / foes.length);
    foes.forEach((f, i) => {
      const def = ctx.pack.enemies[f.id], x = sp[5] + i * w, h = Math.min(FOES.pic, w * 0.45);
      const look = foeLook(this, f.id, { x: 0, y: 0, w: h, h });
      const pic = this.add.image(x + h / 2, BAND.h - sp[2], look.key).setOrigin(look.originX, look.originY).setScale(look.scale);
      const tx = x + h + sp[3], name = addText(this, t, 'caption', '', f.last ? col.gold : col.text).setOrigin(0, 1).setPosition(tx, 82);
      fitText(name, f.count > 1 ? `${def.name} ×${f.count}` : def.name, { w: w - h - sp[4], h: 44 });
      const marks = this.add.graphics();
      box.add([pic, name, marks]);
      this.foeCells.push({ g: marks, weak: def.weak ?? [], x: tx, y: 108 });
    });
    return box;
  }

  /**
   * The summary on the band: total power, member count and the attack types the party covers, in
   * parts of their own with a line between. The whole band when nothing else is on it (each type's
   * name beside its plate), its right side beside a run's enemies (each name under a smaller
   * plate, critique 15). The note line is over the band.
   */
  private makeSummary(): Panel {
    const t = this.theme, col = t.colors, sp = t.space, wide = this.runId === null;
    const x = wide ? BAND.x : BAND.x + FOES.w + sp[4], w = BAND.x + BAND.w - x;
    const panel = new Panel(this, x, BAND.y, w, BAND.h, { variant: 'default', theme: t });
    const rule = this.add.graphics(), types = this.add.graphics(), label = 36, value = 88, pad = wide ? sp[6] : sp[5];
    const head = (at: number, text: string): Phaser.GameObjects.Text => addText(this, t, 'caption', text, col.textDim).setOrigin(0, 0.5).setPosition(at, label);
    const parts: Phaser.GameObjects.GameObject[] = [rule, types];
    const countX = wide ? 330 : 168, typeX = wide ? 540 : 270, step = wide ? 164 : 50;
    for (const at of [countX, typeX]) rule.fillStyle(hexToInt(col.panelEdge), 0.8).fillRect(at - pad, 28, 1, BAND.h - 56);
    parts.push(head(pad, '총 전투력'), head(countX, '편성'), head(typeX, wide ? '공격할 수 있는 약점' : '공격 유형'));
    const power = addText(this, t, wide ? 'numberLarge' : 'numberStat', '0', col.text).setOrigin(0, 0.5).setPosition(pad, value);
    const count = addText(this, t, 'numberStat', '', col.text).setOrigin(0, 0.5).setPosition(countX, value);
    const plate = wide ? 44 : NARROW_PLATE.size;
    const typeAt = ATTACK_TYPES.map((_, i) => ({ x: typeX + 22 + i * step, y: wide ? value : NARROW_PLATE.y, size: plate }));
    const typeNames = ATTACK_TYPES.map((type, i) => wide
      ? addText(this, t, 'labelSmall', TYPE_NAMES[type], col.text).setOrigin(0, 0.5).setPosition(typeAt[i].x + 22 + sp[3], value)
      : addText(this, t, 'caption', TYPE_NAMES[type], col.text).setOrigin(0.5).setPosition(typeAt[i].x, NARROW_PLATE.nameY));
    const dot = this.add.graphics(), note = addText(this, t, 'caption', '', col.text).setOrigin(0, 0.5).setPosition(NOTE.x + 2 * sp[3], NOTE.cy);
    panel.add([...parts, power, count, ...typeNames]);
    this.summary = { power, count, types, typeAt, typeNames, note, dot };
    return panel;
  }

  /** True when this screen's run is a season hunt that no open event leads to at ctx.clock.now(). */
  private runShut(): boolean {
    const ctx = getCtx(this);
    return this.runId !== null && seasonShut(ctx.pack, ctx.clock.now()).runs.has(this.runId);
  }

  /**
   * The primary button: 출격 for a run once Run exists, else 편성 완료; 기간 종료 for a season hunt
   * that closed; 먼저 진정 headed for a run while a 고정 출격 member is overheated, unless the event hub
   * opened it (heldAtHub: then it stays off; see the file comment).
   */
  private makeCta(): Button {
    const t = this.theme, r = slots(t).cta;
    const sortie = this.runId !== null && isImplemented('Run');
    this.shut = this.runShut();
    const calm = !this.shut && this.hub === null && this.calmFirst().length > 0;
    this.ctaLabel = this.shut ? SHUT_LABEL : calm ? CALM_LABEL : sortie ? '출격' : '편성 완료';
    this.ctaSub = this.runId !== null && !sortie && !this.shut && !calm ? '출격 준비 중' : '';
    this.cta = new Button(this, r.x, r.y, {
      label: this.ctaLabel, variant: 'primary', sub: this.ctaSub || undefined, theme: t, onTap: () => this.complete(),
    }).setName('cta');
    return this.cta;
  }

  /**
   * 소탕 left of the primary, for a run the player has won at least once (its record's clears) and
   * that can be played here (Run and Result exist); null otherwise. Its popup says whether the
   * record holds every medal yet (openSweepPopup).
   */
  private makeSweep(): Button | null {
    const ctx = getCtx(this), t = this.theme, r = slots(t).cta;
    if (this.runId === null || !isImplemented('Run') || !isImplemented('Result') || huntRecord(ctx.progress, this.runId).clears < 1) return null;
    this.sweepBtn = new Button(this, r.x - t.space[5] - SWEEP_W, r.y + (r.h - t.sizes.secondaryH) / 2, {
      label: '소탕', variant: 'secondary', width: SWEEP_W, theme: t, onTap: () => this.openSweepPopup(),
    }).setName('sweep');
    return this.sweepBtn;
  }

  // --- state ---------------------------------------------------------------------------------

  /** Re-reads the draft and progress into every readout. */
  private refresh(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    const stats = statsOf(ctx), weights = ctx.tuning.powerWeights;
    this.slotViews.forEach((v, i) => this.paintSlot(v, this.draft[i] ?? null, ctx));
    for (const [id, c] of this.chips) {
      c.edge.setVisible(id === this.selected);
      c.tag.setVisible(this.draft.includes(id));
    }
    if (this.selected) {
      this.detail.show(this.selected, ctx.progress, ctx.pack, ctx.tuning);
      this.bond = nextBond(ctx.pack, ctx.progress, stats, this.selected, ctx.clock.now());
      this.detail.showBond(this.bond, statsAsked(ctx.pack, this.bond, this.selected));
    } else this.bond = null;

    const s = this.summary;
    s.power.setText(formatNumber(partyPower(this.draft, stats, weights)));
    s.count.setText(`${this.draft.length} / ${this.max}`);
    // The attack types the party can strike with, and the run's weaknesses they reach.
    const has = this.covered(ctx);
    s.types.clear();
    ATTACK_TYPES.forEach((type, i) => drawTypePlate(s.types, t, type, s.typeAt[i].x, s.typeAt[i].y, s.typeAt[i].size, has.has(type)));
    s.typeNames.forEach((n, i) => n.setColor(has.has(ATTACK_TYPES[i]) ? col.text : col.textDim));
    for (const f of this.foeCells) {
      f.g.clear();
      f.weak.forEach((type, i) => drawTypePlate(f.g, t, type, f.x + 17 + i * 42, f.y, 34, has.has(type)));
    }
    const empty = this.draft.length === 0;
    // A hot 고정 출격 member's line stands whenever no tap has just said something else.
    const hotNote = this.note ? '' : this.calmNote(ctx);
    const warn = empty || hotNote !== '';
    const note = empty ? '한 명 이상 편성하세요' : this.note || hotNote;
    fitText(s.note.setColor(warn ? col.text : col.textDim), note, { w: BAND.w - 2 * sp[3], h: 34 });
    s.dot.clear();
    if (note) {
      const d = sp[3];
      s.dot.fillStyle(hexToInt(warn ? col.danger : col.textDim)).fillCircle(NOTE.x + d / 2, NOTE.cy, d / 2);
    }
    this.cta.setDisabled(this.shut || !isPartyValid(this.draft, this.max) || this.heldAtHub(ctx));
    // 소탕 is off whenever 출격 could not go: also while a hot 고정 member waits for 먼저 진정.
    this.sweepBtn?.setDisabled(!this.canGo(ctx));
    this.wallet.setCurrency(ctx.progress.currency);
  }

  /**
   * The 고정 출격 members who must be calmed before this screen's hunt can start (core care.ts
   * hotFixed), in fixed order; [] when it heads for no run (editing only sends no one to care).
   */
  private calmFirst(ctx: GameCtx = getCtx(this)): string[] {
    return this.runId === null ? [] : hotFixed(ctx.progress, this.fixed, ctx.tuning);
  }

  /**
   * True when a hot 고정 출격 member holds a hunt the event hub opened: the primary stays off, as the
   * care room it would open leads back only to the lobby (see the file comment).
   */
  private heldAtHub(ctx: GameCtx = getCtx(this)): boolean {
    return this.hub !== null && !this.shut && this.calmFirst(ctx).length > 0;
  }

  /**
   * The note line for calmFirst: "<A가> 과열이라 진정해야 출격할 수 있어요" (all of them named), or
   * "<A가> 과열이라 로비의 케어에서 진정한 뒤 출격할 수 있어요" at the event hub (heldAtHub: the
   * button cannot take him there), or '' when there is none.
   */
  private calmNote(ctx: GameCtx = getCtx(this)): string {
    if (this.shut) return '';
    const names = this.calmFirst(ctx).map(id => characterName(ctx.pack, id));
    if (names.length === 0) return '';
    const who = names.length === 1 ? names[0]
      : `${names.slice(0, -2).map(n => `${n}, `).join('')}${josa(names[names.length - 2], '과와')} ${names[names.length - 1]}`;
    return `${josa(who, '이가')} 과열이라 ${this.hub === null ? '진정해야' : '로비의 케어에서 진정한 뒤'} 출격할 수 있어요`;
  }

  /** True when the draft could go out now: a valid party, no hot 고정 member, the season still open. */
  private canGo(ctx: GameCtx = getCtx(this)): boolean {
    return !this.shut && isPartyValid(this.draft, this.max) && this.calmFirst(ctx).length === 0;
  }

  /** True when `id` is overheated (he cannot be put in the party). */
  private hot(id: string, ctx: GameCtx = getCtx(this)): boolean {
    return isOverheated(ctx.progress, id, ctx.tuning);
  }

  /** The attack types the draft party can strike with. */
  private covered(ctx: GameCtx = getCtx(this)): Set<AttackType> {
    return new Set(this.draft.flatMap(id => attackTypesOf(id, ctx.progress, ctx.pack, ctx.tuning)));
  }

  /** Draws one slot: a member's picture with his number, level, name, power and attack types, or the unlit empty frame. */
  private paintSlot(v: SlotView, id: string | null, ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, w = v.rect.w, h = v.rect.h, i = this.slotViews.indexOf(v);
    v.content.removeAll(true);
    v.edge.setVisible(id !== null && id === this.selected);
    const y = SLOTS.y - (id !== null && id === this.selected ? 14 : 0);
    v.box.setY(y);
    v.rect.y = y;
    v.art = null;
    const no = addText(this, t, 'numberSmall', String(i + 1).padStart(2, '0'), id ? col.gold : col.textDim).setPosition(sp[4], sp[3]);
    if (id) {
      const resolve = textureResolver(this.textures);
      v.art = resolve('party_' + id) ?? resolve(portraitKey(id)) ?? resolve(id + '_battle_neutral');
      const face = this.add.image(0, 0, portraitTexture(this, t, 'party-slot', w, h, {
        shape: (cw, ch) => framePoints(cw, ch, t.shape.frameCut), char: id, art: v.art, band: 0.52,
      })).setOrigin(0).setScale(1 / BAKE);
      // The number and the level stay readable over any hair.
      const shade = this.add.graphics().fillGradientStyle(hexToInt(col.ink), hexToInt(col.ink), hexToInt(col.ink), hexToInt(col.ink), 0.78, 0.78, 0, 0).fillRect(3, 3, w - 6, 84);
      const foot = h - sp[5], marks = this.add.graphics();
      const power = addText(this, t, 'numberStat', formatNumber(combatPower(effectiveStats(id, ctx.progress, ctx.pack), ctx.tuning.powerWeights)), col.text)
        .setOrigin(0, 0.5).setPosition(sp[4], foot - 14);
      const label = addText(this, t, 'caption', roleOf(id, ctx.pack), col.flare).setPosition(sp[4], foot - 119);
      const name = addText(this, t, 'label', '', col.text).setOrigin(0, 0.5).setPosition(sp[4], foot - 62);
      const lv = addText(this, t, 'numberSmall', `LV ${levelOf(ctx.progress, id, ctx.tuning)}`, col.gold).setOrigin(1, 0.5).setPosition(w - sp[3], 32);
      fitText(name, characterName(ctx.pack, id), { w: w - sp[6], h: 48 });
      const types = attackTypesOf(id, ctx.progress, ctx.pack, ctx.tuning);
      types.forEach((type, k) => drawTypePlate(marks, t, type, w - sp[3] - 14 - (types.length - 1 - k) * 32, foot - 14, 28, true));
      v.content.add([face, shade, no, name, lv, power, label, marks]);
      // State tags down the left edge under the number: 고정 (a 고정 출격 member), 과열.
      const tags: [string, string][] = [];
      if (this.fixed.includes(id)) tags.push([FIXED_LABEL, col.gold]);
      if (this.hot(id, ctx)) tags.push(['과열', col.danger]);
      tags.forEach(([word, color], k) => v.content.add(
        addStateTag(this, t, { x: 0, y: SLOT_TAG.y + k * (SLOT_TAG.h + SLOT_TAG.gap), w: SLOT_TAG.w, h: SLOT_TAG.h }, word, color),
      ));
    } else {
      const g = this.add.graphics(), outer = framePoints(w, h, t.shape.frameCut), cx = w / 2, cy = h / 2 - sp[5], a = CROSS.arm, k = CROSS.stroke;
      g.fillStyle(hexToInt(col.bg), 0.74).fillPoints(vecs(outer), true)
        .lineStyle(t.shape.edge, hexToInt(col.panelEdge), 0.8).strokePoints(vecs(insetPolygon(outer, 1)), true, true)
        .fillStyle(hexToInt(mix(col.panelEdge, col.textDim, 0.3))).fillRect(cx - a, cy - k / 2, 2 * a, k).fillRect(cx - k / 2, cy - a, k, 2 * a);
      v.content.add([g, no, addText(this, t, 'caption', '비어 있음', col.textDim).setOrigin(0.5, 0).setPosition(cx, cy + a + sp[4])]);
    }
  }

  // --- actions -------------------------------------------------------------------------------

  /**
   * A chip tap (or a pick in 전체 명단): in or out of the party (first empty slot); the detail panel
   * shows that character. A 고정 출격 member stays, and the note line says so. False when the screen
   * takes no tap now (leaving, a popup or the menu open): nothing happens.
   */
  private tapChip(id: string): boolean {
    if (this.leaving || this.modal || this.gameMenu) return false;
    if (!this.draft.includes(id) && this.hot(id)) {
      this.selected = id;
      this.note = `${josa(characterName(getCtx(this).pack, id), '은는')} 과열 상태입니다 · 케어에서 진정시키세요`;
      this.refresh();
      this.publish();
      return true;
    }
    const r = toggleMember(this.draft, id, this.max, this.fixed);
    this.draft = r.party;
    this.selected = id;
    const name = characterName(getCtx(this).pack, id);
    this.note = r.change === 'full' ? `편성은 최대 ${this.max}명입니다` : r.change === 'fixed' ? `${josa(name, '은는')} 고정 출격이라 뺄 수 없어요` : '';
    this.refresh();
    this.publish();
    return true;
  }

  /** A slot tap: the detail panel shows that member; false (nothing happens) on an empty slot or while the screen takes no tap. */
  private tapSlot(i: number): boolean {
    const id = this.draft[i];
    if (this.leaving || this.modal || this.gameMenu || !id) return false;
    this.selected = id;
    this.note = '';
    this.refresh();
    this.publish();
    return true;
  }

  /**
   * 강화 on a cell: the confirm popup for the selected character's next level of `stat`. False (the
   * button sounds no tap) when nothing opens: leaving, a popup or the menu still up (one closing
   * included), the stat not sold or not affordable.
   */
  private openUpgrade(stat: keyof StatBlock): boolean {
    if (this.leaving || this.modal || this.gameMenu) return false;
    const ctx = getCtx(this);
    const row = statRows(this.selected, ctx.progress, ctx.pack).find(r => r.stat === stat);
    if (!row || !row.affordable) return false;
    // What this 강화 would do for his 결속 장면 (the popup says it before he buys).
    const after = buyUpgrade(ctx.progress, this.selected, stat, ctx.pack);
    const bond = this.upgradeBond = 'error' in after ? null : upgradeBond(ctx.pack, ctx.progress, after, this.selected, ctx.clock.now());
    const { modal, confirm } = openUpgrade(this, this.theme, {
      name: characterName(ctx.pack, this.selected), row, currency: ctx.progress.currency,
      bond: bond ? { line: UPGRADE_BOND_LINES[bond.kind], detail: bond.kind === 'opens' ? bond.title : bond.condition } : undefined,
    }, () => this.buy(stat), () => {
      this.modal = null;
      this.confirm = null;
      this.upgradeBond = null;
      this.callBondWhenFree();
      this.publish();
    });
    this.modal = modal;
    this.modalKind = 'upgrade';
    this.confirm = confirm;
    this.time.delayedCall(this.theme.motion.panelIn.ms, () => this.publish());
    this.publish();
    return true;
  }

  /**
   * The popup's 강화: buys one level, saves, counts the wallet down and pops the rise off the value.
   * False (no tap sound) for a tap on the popup while it closes, which buys nothing; true otherwise,
   * also when the purchase fails (the popup closes).
   */
  private buy(stat: keyof StatBlock): boolean {
    if (!this.modal || this.modal.closing) return false;
    const ctx = getCtx(this);
    const before = statRows(this.selected, ctx.progress, ctx.pack).find(r => r.stat === stat);
    const next = buyUpgrade(ctx.progress, this.selected, stat, ctx.pack);
    this.confirm?.setDisabled(true);
    this.modal.close();
    if ('error' in next) return true;
    const id = this.selected, learned = newlyLearned(id, ctx.progress, next, ctx.pack, ctx.tuning);
    // A 결속 장면 this 강화 opened is asked about once the popup and LearnCall have gone.
    const opened = bondsOpened(ctx.pack, ctx.progress, next, ctx.clock.now(), id)[0];
    this.pendingBond = opened ? { sceneId: opened.id, title: opened.title } : null;
    void commitProgress(this, next);
    this.refresh();
    if (learned.length > 0) {
      this.learning = true;
      callLearned(this, this.theme, ctx.pack, characterName(ctx.pack, id), learned, () => { this.learning = false; this.callBondWhenFree(); this.publish(); });
    }
    const value = this.detail.valueText(stat), t = this.theme;
    if (value && before?.gain != null) {
      const m = t.motion.damagePop, at = value.getWorldTransformMatrix();
      const pop = addText(this, t, 'numberStat', `+${formatStat(stat, before.gain)}`, t.colors.accent2)
        .setOrigin(0, 1).setPosition(at.tx, at.ty).setDepth(1);
      this.tweens.add({ targets: pop, y: pop.y - t.space[7], alpha: 0, duration: m.ms, ease: m.ease, onComplete: () => pop.destroy() });
    }
    this.publish();
    return true;
  }

  /** Asks about the 결속 장면 a bought 강화 opened, once no popup, LearnCall or menu is up. */
  private callBondWhenFree(): void {
    if (!this.pendingBond || this.modal || this.learning || this.gameMenu || this.leaving) return;
    const scene = this.pendingBond;
    this.pendingBond = null;
    this.openBondCall(scene.sceneId, scene.title);
  }

  /**
   * "새 결속 장면": the scene's title and what seeing it first gives, then 나중에 (closes) and 지금
   * 보기 (plays it; the story comes back to this screen). Neither sounds a tap while the popup closes.
   */
  private openBondCall(sceneId: string, title: string): void {
    const t = this.theme, col = t.colors, sp = t.space, ctx = getCtx(this), def = ctx.pack.scenes[sceneId];
    const line = (k: 'subheading' | 'label' | 'caption'): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    // what seeing it first would change now, 히트 as this save would take it, his release included (bondView.ts callGains)
    const gains = def ? callGains(ctx.pack, ctx.progress, def, ctx.tuning) : [];
    const h = 2 * sp[6] + line('subheading') + sp[5] + line('label') + (gains.length ? sp[3] + line('caption') : 0) + sp[6] + t.sizes.buttonH;
    const modal = new Modal(this, { x: (SAFE.w - BOND_CALL.w) / 2, y: Math.round((SAFE.h - h) / 2), w: BOND_CALL.w, h }, {
      title: '새 결속 장면', closeLabel: null, theme: t,
      onClose: () => { if (this.modal === modal) this.modal = null; this.bondCall = null; this.publish(); },
    });
    const b = modal.contentRect(), parts: Phaser.GameObjects.GameObject[] = [];
    const name = addText(this, t, 'label', '', col.text).setOrigin(0, 0.5).setPosition(b.x, b.y + line('label') / 2);
    fitText(name, title, { w: b.w, h: line('label') });
    parts.push(name);
    let gain: Phaser.GameObjects.Text | null = null;
    if (gains.length) {
      gain = addText(this, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(b.x, b.y + line('label') + sp[3] + line('caption') / 2);
      fitText(gain, `처음 볼 때 ${gains.join(', ')}`, { w: b.w, h: line('caption') });
      parts.push(gain);
    }
    const by = b.y + b.h - t.sizes.buttonH;
    const play = new Button(this, b.x + b.w - BOND_CALL.playW, by, {
      label: '지금 보기', variant: 'primary', width: BOND_CALL.playW, theme: t, onTap: () => this.playBond(sceneId),
    }).setName('bond-play');
    const later = new Button(this, play.x - sp[5] - BOND_CALL.laterW, by, {
      label: '나중에', variant: 'secondary', width: BOND_CALL.laterW, height: t.sizes.buttonH, theme: t,
      // False (no tap sound) for a tap while the popup already closes.
      onTap: () => { if (modal.closing) return false; modal.close(); return true; },
    }).setName('bond-later');
    parts.push(play, later);
    modal.panel.add(parts);
    this.modal = modal;
    this.modalKind = 'bond';
    this.bondCall = { sceneId, title, modal, gains: gain, play, later };
    this.time.delayedCall(t.motion.panelIn.ms, () => this.publish());
    this.publish();
  }

  /**
   * 지금 보기 on "새 결속 장면": the scene, which comes back to this screen as it is now at its end.
   * False (no tap sound) when it plays nothing: leaving, or the popup closing or gone.
   */
  private playBond(sceneId: string): boolean {
    if (this.leaving || !this.modal || this.modal.closing || this.modalKind !== 'bond') return false;
    const party: PartyData = { ...(this.runId ? { runId: this.runId, ...carry(this.hub) } : {}), draft: [...this.draft], selected: this.selected };
    return this.go('Story', { sceneId, from: 'Party', party } satisfies StoryData);
  }

  /**
   * The primary: saves the draft as progress.party, then 출격 — the run's intro story first while
   * it is unseen (RunDef `intro`), else the Run — or back to the lobby. 먼저 진정 (a 고정 출격 member
   * overheated, calmFirst) saves it too and opens the care room on him; from the event hub such a
   * member holds the hunt and nothing happens (heldAtHub). False (the button sounds no tap) when
   * nothing happens: leaving, a popup or the menu still up (one closing included), the draft unable
   * to go; true when it goes, and when a season found closed turns it off (closeSeason).
   */
  private complete(): boolean {
    if (this.leaving || this.modal || this.gameMenu || this.shut || !isPartyValid(this.draft, this.max) || this.heldAtHub()) return false;
    if (this.runShut()) { this.closeSeason(); return true; }
    const ctx = getCtx(this), next = { ...ctx.progress, party: [...this.draft] };
    void commitProgress(this, next);
    // heldAtHub returned above, so a hot 고정 member here came from the lobby: his care room.
    const calm = this.calmFirst(ctx)[0];
    if (calm) return this.go('Care', { char: calm } satisfies CareData);
    if (this.runId === null || !isImplemented('Run')) return this.leave();
    // The run's intro story comes first while it is unseen (story.ts runIntro); its end starts the run.
    const intro = isImplemented('Story') ? runIntro(ctx.pack, next, this.runId) : null;
    if (intro) return this.go('Story', { sceneId: intro, run: this.runId, ...carry(this.hub) } satisfies StoryData);
    return this.go('Run', { runId: this.runId, ...carry(this.hub) });
  }

  /**
   * 소탕's popup: 「소탕할까요?」 when the record holds every medal of the run (core/sweep.ts canSweep),
   * with what one sweep pays and who in the draft it would leave overheated; else 「아직 소탕할 수
   * 없어요」 with the run's medals. A season that closed while the screen was up turns 출격 and 소탕 off
   * instead, as complete() does. False (the button sounds no tap) when nothing happens: leaving, a
   * popup or the menu still up (one closing included), the draft unable to go.
   */
  private openSweepPopup(): boolean {
    if (this.leaving || this.modal || this.gameMenu || this.runId === null || !this.canGo()) return false;
    if (this.runShut()) { this.closeSeason(); return true; }
    const ctx = getCtx(this), runId = this.runId, title = runTitle(ctx.pack, runId);
    const closed = (): void => { this.modal = null; this.confirm = null; this.sweepWarn = ''; this.callBondWhenFree(); this.publish(); };
    if (canSweep(ctx.progress, ctx.pack, runId)) {
      const pay = sweepPay(ctx.pack, runId, ctx.tuning);
      const overheat = this.draft.filter(id => fatigueOf(ctx.progress, id) + pay.heat >= ctx.tuning.overheatAt).map(id => characterName(ctx.pack, id));
      const { modal, confirm, warn } = openSweep(this, this.theme, { title, pay, overheat }, () => this.sweep(), closed);
      this.modal = modal;
      this.modalKind = 'sweep';
      this.confirm = confirm;
      this.sweepWarn = warn;
    } else {
      const goals = sweepMedals(ctx.progress, ctx.pack, runId);
      const medals = goals.map(m => ({ name: MEDAL_NAMES[m.id], has: m.has }));
      const hint = goals.some(m => m.id === 'rally' && !m.has)
        ? `총공세 · 전원 협공 ${ctx.tuning.medalRallies}회 이상 (한 번의 토벌 기준)\n약점을 노려 적이 쓰러지기 전에 자세를 무너뜨리세요.`
        : undefined;
      this.modal = openSweepLocked(this, this.theme, title, medals, closed, hint);
      this.modalKind = 'sweepLocked';
    }
    this.modal.once(Modal.OPENED, () => this.publish());
    this.publish();
    return true;
  }

  /**
   * The popup's 소탕: saves the draft as progress.party (as 출격 does) and settles the run without its
   * battles on the result screen (runSession.ts beginSweep). The way back to the event hub goes along.
   * False (no tap sound) for a tap that does nothing: leaving, the popup closing or gone, the draft
   * unable to go; true otherwise (a season found closed or a sweep that cannot start closes the popup).
   */
  private sweep(): boolean {
    if (this.leaving || !this.modal || this.modal.closing || this.modalKind !== 'sweep' || this.runId === null || !this.canGo()) return false;
    // The season may have closed while the popup was up: no sweep then either.
    if (this.runShut()) { this.modal.close(); this.closeSeason(); return true; }
    const ctx = getCtx(this);
    this.confirm?.setDisabled(true);
    void commitProgress(this, { ...ctx.progress, party: [...this.draft] });
    if (!beginSweep(this, this.runId, this.draft, this.hub)) { this.modal.close(); return true; }
    return this.go('Result');
  }

  /** The season of this screen's hunt closed while it was up: 출격 reads 기간 종료, and it and 소탕 turn off. */
  private closeSeason(): void {
    this.shut = true;
    this.ctaLabel = SHUT_LABEL;
    this.cta.setLabel(SHUT_LABEL).setDisabled(true);
    this.sweepBtn?.setDisabled(true);
    this.publish();
  }

  /**
   * Back where the screen came from: the event hub for an event's hunt, else the lobby. False (the
   * back plate sounds no tap) when the screen is leaving already.
   */
  private leave(): boolean {
    if (this.hub) return this.go('Event', hubData(this.hub));
    return this.go('Lobby');
  }

  /**
   * The menu popup (settings, help). False (the plate sounds no tap) when it does not open: leaving,
   * a popup or the menu still up (one closing included).
   */
  private openMenu(): boolean {
    if (this.leaving || this.modal || this.gameMenu) return false;
    this.gameMenu = new GameMenu(this, this.theme, { onChange: () => this.publish(), onClose: () => { this.gameMenu = null; this.callBondWhenFree(); this.publish(); } });
    this.publish();
    return true;
  }

  /** Wipes to `key`; the draft is dropped unless complete() saved it first. False when the screen is leaving already (nothing happens). */
  private go(key: 'Lobby' | 'Run' | 'Story' | 'Event' | 'Care' | 'Result', data?: object): boolean {
    if (this.leaving) return false;
    this.leaving = true;
    this.modal?.close();
    this.gameMenu?.close();
    this.publish();
    wipeTo(this, this.theme, key, data);
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const ctx = getCtx(this);
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    const buttons = this.detail.buttons();
    const rows = this.selected ? statRows(this.selected, ctx.progress, ctx.pack) : [];
    publishState(this, 'party', {
      ready: this.ready && !this.leaving,
      mode: this.runId ? 'sortie' : 'edit',
      runId: this.runId,
      max: this.max,
      fixed: [...this.fixed],
      hotFixed: this.shut ? null : this.calmFirst(ctx)[0] ?? null,
      slots: Array.from({ length: this.max }, (_, i) => this.draft[i] ?? null),
      art: { slots: this.slotViews.map(v => v.art), chips: Object.fromEntries([...this.chips].map(([id, c]) => [id, c.art])) },
      toCome: this.toCome.map(c => ({ ...c })),
      selected: this.selected,
      level: this.selected ? levelOf(ctx.progress, this.selected, ctx.tuning) : 0,
      detail: this.detail.view(),
      types: ATTACK_TYPES.filter(t => this.covered(ctx).has(t)),
      foes: this.runId ? runFoes(ctx.pack, this.runId).map(f => f.id) : [],
      stats: Object.fromEntries(rows.map(r => {
        const b = buttons.get(r.stat);
        return [r.stat, {
          value: r.value, text: this.detail.valueText(r.stat)?.text ?? '', level: r.level, maxLevel: r.maxLevel,
          cost: r.cost, gain: r.gain, buy: b ? btn(b) : null,
        }];
      })),
      currency: ctx.progress.currency,
      power: partyPower(this.draft, statsOf(ctx), ctx.tuning.powerWeights),
      count: this.summary.count.text,
      note: this.summary.note.text,
      cta: { ...btn(this.cta), label: this.ctaLabel, sub: this.ctaSub },
      // 소탕 (통합 할 일 15의 2): its button (null when the run was never won) and the open popup's warning.
      sweep: this.sweepBtn ? { ...btn(this.sweepBtn), open: this.runId !== null && canSweep(ctx.progress, ctx.pack, this.runId), warn: this.sweepWarn || null } : null,
      modal: this.modal ? this.modalKind : this.gameMenu ? 'menu' : null,
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
      confirm: this.confirm ? btn(this.confirm) : null,
      bond: this.bond ? {
        sceneId: this.bond.sceneId, title: this.bond.title, ready: this.bond.ready, met: this.bond.met, total: this.bond.total, ratio: this.bond.ratio,
        ...this.detail.bondView(),
      } : null,
      upgradeBond: this.modal && this.modalKind === 'upgrade' && this.upgradeBond ? {
        ...this.upgradeBond, line: UPGRADE_BOND_LINES[this.upgradeBond.kind],
      } : null,
      bondCall: this.bondCall ? {
        sceneId: this.bondCall.sceneId, title: this.bondCall.title,
        gains: this.bondCall.gains ? { text: this.bondCall.gains.text, rect: rectOf(this.bondCall.gains.getBounds()) } : null,
        content: worldContent(this.bondCall.modal),
        play: { rect: this.bondCall.play.bounds(), enabled: !this.bondCall.play.disabled && !this.modal?.closing },
        later: { rect: this.bondCall.later.bounds(), enabled: !this.bondCall.later.disabled && !this.modal?.closing },
      } : null,
      targets: {
        back: this.back.bounds(),
        menu: btn(this.menu),
        wallet: this.wallet.bounds(),
        roster: this.rosterButton.bounds(),
        slots: this.slotViews.map(v => ({ ...v.rect })),
        chips: Object.fromEntries([...this.chips].map(([id, c]) => [id, { ...c.rect, x: c.rect.x + this.row.x }])),
      },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
