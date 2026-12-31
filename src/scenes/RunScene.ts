// Run — 토벌 진행, the hub between battles (docs/ui/ui-direction.md §3.7; spec 2026-12-22-battle-
// break §9), standing in the place the hunt is in. Eye path: the current battle on the rail → the
// augments and the party's state under it → 다음 전투.
//   title     the run's title in the top band, the run's medal goals after it (rounds against
//             the par, 협공 called, nobody fallen). No back plate: the way out of a run is
//             토벌 포기, a Danger button held for config dangerHoldMs, top right — the far corner
//             from the primary so it is not pressed by mistake. Giving up ends the run as lost
//             (core onBattleEnd 'lose') and goes to the result: 토벌 실패, the reduced exp.
//   rail      a wide plate per battle along the rail, its enemies standing in it over their names
//             and weaknesses (lit when the party can strike them). Cleared ones are dark under a gold
//             CLEAR stamp and the rail behind them turns gold; the current one has the ember edge and
//             blinks; the last carries the crown and 우두머리. Between two plates a diamond fills once
//             an augment was taken there.
//   augments  the augments taken so far, each with the body part it grows; a tap opens their
//             descriptions. Beside them, the sets they add up to (core/perks.ts setViews). Their
//             caption names whose body they change (통합 할 일 12, core run.ts bodyOwner): "강태호의
//             몸 · 이번 토벌의 변화 2".
//   party     the members' battle cards: hp and gauge as carried from the last battle.
//   primary   전투 시작, then 다음 전투 → Battle.
// Started with { runId } (the party screen's 출격, the result's 다시 토벌) it begins that run with
// the saved party; `from: 'Event'` and `eventId` (eventRoute.ts) keep the way back to the event
// hub in the run session, for the result. Started without data it shows the run in progress; with none (a dev address,
// ?scene=Run[&run=<id>]) it begins the default run (runSession.defaultRunId).
import * as Phaser from 'phaser';
import { characterName, runTitle } from '../core/labels';
import { medalGoals } from '../core/grade';
import { attackTypesOf } from '../core/party';
import { setViews } from '../core/perks';
import { bodyOwner, onBattleEnd } from '../core/run';
import { effectiveStats } from '../core/stats';
import { battleArt, textureResolver } from '../ui/art';
import { bake, BAKE, pictureOf, drawCover } from '../ui/bake';
import { drawTypePlate } from '../ui/battleMarks';
import { Button } from '../ui/Button';
import { hexToInt, mix, rgba } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, slots, type Rect } from '../ui/layout';
import { drawDiamond, drawIcon, drawStar } from '../ui/marks';
import type { Modal } from '../ui/Modal';
import { fill, light, vgrad, within } from '../ui/paint';
import { Panel } from '../ui/Panel';
import { insetPolygon, tagPoints } from '../ui/shapes';
import { soundCue } from '../ui/soundCue';
import { addEmbers, addVeiledStage, foeLook, stageTexture } from '../ui/stage';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { openAugmentInfo } from './augmentInfo';
import { addAugmentCard, addSetRows } from './augmentLook';
import { getCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { publishState } from './hookState';
import { eventReturnOf } from './eventRoute';
import { beginRun, getRun, sessionFor, setRun, type RunSession } from './runSession';
import { uiBounds } from './uiBounds';
import { AllyFigure } from './UnitFigure';

/** What starts the run hub: a run to begin (and the event hub to return to after it), or nothing (the run in progress). */
export type RunData = { runId?: string; from?: 'Event'; eventId?: string };

// §3.7 layout (world px).
const TITLE = { x: 72, cy: 48 } as const;
const ABANDON = { x: 1600, y: 16 } as const;
/** The medal goals after the title, up to the way out. */
const GOALS = { right: 1552, y: 20, w: 208, h: 56, gap: 12 } as const;
/** Battle plates: `h` high across the safe width, up to `w` wide with the rail showing in the gaps between them. */
const NODE = { x: 72, y: 128, area: 1776, w: 440, h: 280, gap: 96, foot: 64 } as const;
const AUG_DIAMOND = 44;
const AUG_ROW = { x: 72, y: 472, w: 1240, h: 172, cardW: 236, gap: 15 } as const;
const PARTY_ROW = { x: 72, y: 692, w: 232, h: 348, gap: 20 } as const;
const SETS = { x: 1368, y: 436, w: 480, h: 468 } as const;
/** How dark the place behind the hub is. */
const VEIL = 0.42;

/** The run hub. */
export class RunScene extends Phaser.Scene {
  private theme!: Theme;
  private session!: RunSession;
  private ready = false;
  private leaving = false;
  private cta!: Button;
  private abandon!: Button;
  private nodeRects: Rect[] = [];
  private augRects: Rect[] = [];
  private cards: AllyFigure[] = [];
  private modal: Modal | null = null;

  constructor() { super('Run'); }

  create(data?: RunData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    screenMusic(this, 'run');
    this.ready = false;
    this.leaving = false;
    this.modal = null;
    this.nodeRects = [];
    this.augRects = [];
    this.cards = [];
    this.input.enabled = true;
    centerCamera(this);
    const session = data?.runId ? beginRun(this, data.runId, eventReturnOf(data)) : sessionFor(this, ['battle', 'pick', 'won', 'lost']);
    if (!session) {
      this.leaving = true;
      wipeTo(this, t, 'Lobby');
      return;
    }
    this.session = session;
    // A run past its battle goes on where it belongs (e.g. a reload into ?scene=Run mid-pick).
    const away = { pick: 'Augment', won: 'Result', lost: 'Result', battle: null }[session.rs.status];
    if (away) {
      this.leaving = true;
      this.scene.start(away, {});
      return;
    }

    const rs = session.rs, def = ctx.pack.runs[rs.runId], n = def.battles.length;
    addVeiledStage(this, t, def.stage ?? 'gym', VEIL);
    addEmbers(this, ctx.tuning.battle.embers, hexToInt(mix(col.accent, col.gold, 0.4)));
    addText(this, t, 'subheading', runTitle(ctx.pack, rs.runId), col.text).setOrigin(0, 0.5).setPosition(TITLE.x, TITLE.cy);
    this.abandon = new Button(this, ABANDON.x, ABANDON.y, {
      label: '토벌 포기', variant: 'danger', theme: t, tuning: ctx.tuning, onTap: () => this.giveUp(),
    }).setName('abandon');

    const entering: Phaser.GameObjects.Container[] = [];
    entering.push(this.makeRail(n));
    entering.push(this.makeGoals());
    entering.push(this.makeAugments());
    entering.push(this.makeSets());
    entering.push(this.makeParty());
    const r = slots(t).cta;
    this.cta = new Button(this, r.x, r.y, {
      label: this.ctaLabel(), variant: 'primary', sub: `${rs.index + 1}/${n}`, theme: t, onTap: () => this.go('Battle'),
    }).setName('cta');
    entering.push(this.cta);

    // Rhythm: rail, augments, party, then the button, each panelIn after a stagger.
    const mo = t.motion;
    entering.forEach((c, i) => {
      const y = c.y;
      c.setAlpha(0).setY(y + sp[5]);
      this.tweens.add({
        targets: c, alpha: 1, y, duration: mo.panelIn.ms, ease: mo.panelIn.ease, delay: i * mo.stagger.ms,
        onComplete: i === entering.length - 1 ? () => { this.ready = true; this.publish(); } : undefined,
      });
    });
    wipeIn(this, t);
    this.publish();
  }

  // --- building ------------------------------------------------------------------------------

  /** The rail, a plate per battle with its enemies (cleared / current / ahead) and the augment diamonds between them. */
  private makeRail(n: number): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, rs = this.session.rs;
    const box = this.add.container(0, 0), g = this.add.graphics();
    box.add(g);
    const w = Math.floor(Math.min(NODE.w, (NODE.area - (n - 1) * NODE.gap) / n)), pitch = n === 1 ? 0 : (NODE.area - w) / (n - 1);
    const left = (i: number): number => (n === 1 ? NODE.x + (NODE.area - w) / 2 : NODE.x + i * pitch), cy = NODE.y + NODE.h / 2;
    for (let i = 0; i < n - 1; i++) {
      // The way from one battle to the next: gold once walked, an augment's diamond on it.
      const a = left(i) + w, b = left(i + 1), walked = i < rs.index, taken = rs.augments.length > i + (this.opened() ? 1 : 0);
      g.fillStyle(hexToInt(walked ? col.gold : col.panelEdge)).fillRect(a, cy - 3, b - a, 6);
      g.fillStyle(hexToInt(col.bg));
      drawDiamond(g, t, (a + b) / 2, cy, AUG_DIAMOND / 2 + 6, col.bg, true);
      drawDiamond(g, t, (a + b) / 2, cy, AUG_DIAMOND / 2, taken ? col.gold : col.panelEdge, taken);
    }
    for (let i = 0; i < n; i++) {
      this.nodeRects.push({ x: left(i), y: NODE.y, w, h: NODE.h });
      box.add(this.makeNode(i, i === n - 1, left(i), w));
    }
    return box;
  }

  /** True when the run opened with an augment pick (its augments then lead its battles by one). */
  private opened(): boolean {
    return getCtx(this).pack.runs[this.session.rs.runId].openingPick === true;
  }

  /** The plate of battle `i`: its enemies over its number, their names and weaknesses. */
  private makeNode(i: number, last: boolean, x: number, w: number): Phaser.GameObjects.Container {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, sh = t.shape, rs = this.session.rs, h = NODE.h;
    const done = i < rs.index, now = i === rs.index, foes = ctx.pack.runs[rs.runId].battles[i];
    const node = this.add.container(x, NODE.y), outer = tagPoints(w, h, 5), state = done ? 'done' : now ? 'now' : 'ahead';
    const place = stageTexture(this, ctx.pack.runs[rs.runId].stage ?? 'gym');
    const face = this.add.image(0, 0, bake(this, `run-node-${place}-${i}-${state}-${last}-${w}`, w, h, c => {
      fill(c, outer, done ? mix(col.panelEdge, col.gold, 0.45) : now ? col.accent : last ? mix(col.panelEdge, col.danger, 0.7) : col.panelEdge);
      const inner = insetPolygon(outer, now ? 2 * sh.edge : sh.edge);
      within(c, inner, () => {
        const heat = last ? col.danger : col.accent;
        c.fillStyle = vgrad(c, 0, h, [[0, mix(col.bg, col.panel, 0.8)], [1, mix(col.bg, heat, done ? 0.06 : 0.2)]]);
        c.fillRect(0, 0, w, h);
        const pic = pictureOf(this, place);
        if (pic) {
          drawCover(c, pic, { x: -i * w, y: 0, w: w * ctx.pack.runs[rs.runId].battles.length, h }, 0.6);
          c.fillStyle = rgba(col.ink, now ? 0.28 : done ? 0.85 : 0.65);
          c.fillRect(0, 0, w, h);
        }
        if (!done) light(c, w / 2, h * 0.72, w * 0.42, [[0, rgba(heat, now ? 0.5 : 0.3)], [1, rgba(heat, 0)]]);
        c.fillStyle = rgba(col.bg, 0.72);
        c.fillRect(0, h - NODE.foot, w, NODE.foot);
      });
    })).setOrigin(0).setScale(1 / BAKE);
    node.add(face);
    // The enemies on the plate's floor, the ones behind a little higher; dark once beaten.
    const floor = h - NODE.foot - sp[1], single = foes.length === 1, size = single ? (last ? 214 : 196) : Math.min(196, (w - 2 * sp[4]) / foes.length * 1.3);
    const step = (w - 2 * sp[4] - size) / Math.max(1, foes.length - 1), span = Math.min(step, size * 0.86);
    foes.forEach((id, k) => {
      const look = foeLook(this, id, { x: 0, y: 0, w: size, h: size });
      const pic = this.add.image(w * (last ? 0.46 : 0.5) + (k - (foes.length - 1) / 2) * span, floor - (k % 2 ? sp[4] : 0), look.key).setOrigin(look.originX, look.originY).setScale(look.scale);
      if (done) pic.setTint(hexToInt(col.panelEdge));
      node.add(pic);
      if (now) this.tweens.add({ targets: pic, scaleY: look.scale * ctx.tuning.battle.breathScale, duration: t.motion.idleBreath.ms / 2, delay: k * 260, ease: t.motion.idleBreath.ease, yoyo: true, repeat: -1 });
    });
    // Its number (the crown for the last), then what stands there and how to break it.
    const g = this.add.graphics(), fy = h - NODE.foot / 2, no = addText(this, t, 'numberLarge', String(i + 1), done ? col.textDim : now ? col.accent : col.text).setPosition(sp[6], sp[2]);
    node.add([g, no]);
    if (last) {
      drawIcon(g, t, 'crown', w - 44, 42, 38, done ? col.textDim : col.gold);
      node.add(addText(this, t, 'caption', '우두머리', done ? col.textDim : col.gold).setOrigin(1, 0.5).setPosition(w - 24, 80));
    }
    const has = new Set(rs.party.flatMap(id => attackTypesOf(id, ctx.progress, ctx.pack, ctx.tuning)));
    const weak = [...new Set(foes.flatMap(id => ctx.pack.enemies[id].weak ?? []))];
    if (!done) weak.forEach((type, k) => drawTypePlate(g, t, type, w - sp[5] - 16 - (weak.length - 1 - k) * 42, fy, 34, has.has(type)));
    const kinds = [...new Set(foes)].map(id => { const c = foes.filter(f => f === id).length; return `${ctx.pack.enemies[id].name}${c > 1 ? ` ×${c}` : ''}`; });
    const name = addText(this, t, 'labelSmall', '', done ? col.textDim : col.text).setOrigin(0, 0.5).setPosition(sp[5], fy);
    fitText(name, kinds.join(' · '), { w: w - 2 * sp[5] - (done ? 0 : weak.length * 42 + sp[2]), h: NODE.foot - 8 });
    node.add(name);
    if (done) {
      // The CLEAR stamp: a gold slab across the plate, tilted like the blade.
      const label = addText(this, t, 'numberLarge', 'CLEAR', col.bg).setOrigin(0.5), pad = sp[5];
      const slab = this.add.graphics().fillStyle(hexToInt(col.gold)).fillRect(-label.width / 2 - pad, -label.height / 2, label.width + 2 * pad, label.height);
      node.add(this.add.container(w / 2, floor / 2 + sp[4], [slab, label]).setAngle(-sh.slantDeg / 2));
    }
    if (now) {
      // The current battle's ember ring blinks; its face stays solid over the rail.
      const ring = this.add.graphics().lineStyle(sh.edge * 2, hexToInt(col.accent)).strokePoints(vecs(insetPolygon(outer, -sh.edge * 4)), true, true), m = t.motion.blink;
      node.add(ring);
      this.tweens.add({ targets: ring, alpha: 0, duration: m.ms / 2, ease: m.ease, yoyo: true, repeat: -1 });
    }
    return node;
  }

  /** The run's medal goals, right of the title: each a star (the medals' mark) with its name and how it stands. */
  private makeGoals(): Phaser.GameObjects.Container {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, goals = medalGoals(this.session.rs, ctx.pack, ctx.tuning);
    const box = this.add.container(0, 0), g = this.add.graphics();
    box.add(g);
    goals.forEach((goal, i) => {
      const x = GOALS.right - (goals.length - i) * (GOALS.w + GOALS.gap) + GOALS.gap, cy = GOALS.y + GOALS.h / 2;
      const color = goal.state === 'met' ? col.gold : goal.state === 'missed' ? col.panelEdge : col.textDim;
      g.fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRect(x, GOALS.y, GOALS.w, GOALS.h).fillStyle(hexToInt(color)).fillRect(x, GOALS.y + GOALS.h - 2, GOALS.w, 2);
      drawStar(g, t, x + sp[4] + 10, cy, 13, color, goal.state === 'met');
      const words = (text: string, y: number, c: string): Phaser.GameObjects.Text => {
        const o = addText(this, t, 'caption', '', c).setOrigin(0, 0.5).setPosition(x + sp[4] + 32, y);
        fitText(o, text, { w: GOALS.w - sp[4] - 40, h: 30 });
        return o;
      };
      box.add([words(goal.name, cy - 12, goal.state === 'missed' ? col.textDim : col.text), words(goal.note, cy + 13, color === col.panelEdge ? col.textDim : color)]);
    });
    return box;
  }

  /** The augments taken so far, a card each; a tap opens their descriptions (and sounds the button tap). */
  private makeAugments(): Phaser.GameObjects.Container {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    const box = this.add.container(0, 0), owned = this.session.rs.augments, who = this.bodyOf();
    const head = owned.length === 0 ? '이번 토벌의 변화' : who === null ? `이번 토벌의 변화 ${owned.length}` : `${characterName(ctx.pack, who)}의 몸 · 이번 토벌의 변화 ${owned.length}`;
    box.add(addText(this, t, 'caption', head, col.text).setPosition(AUG_ROW.x, AUG_ROW.y - t.text.caption.size - sp[3]));
    if (owned.length === 0) {
      box.add(addText(this, t, 'body', '아직 얻은 증강이 없습니다', col.textDim).setOrigin(0, 0.5).setPosition(AUG_ROW.x, AUG_ROW.y + AUG_ROW.h / 2));
      return box;
    }
    const w = Math.floor(Math.min(AUG_ROW.cardW, (AUG_ROW.w - (owned.length - 1) * AUG_ROW.gap) / owned.length));
    owned.forEach((id, i) => {
      const r = { x: AUG_ROW.x + i * (w + AUG_ROW.gap), y: AUG_ROW.y, w, h: AUG_ROW.h };
      const hit = this.add.zone(r.x, r.y, r.w, r.h).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => { if (this.showAugments()) soundCue(this, 'ui.tap'); });
      this.augRects.push(r);
      box.add([addAugmentCard(this, t, ctx.pack.augments[id], r), hit]);
    });
    return box;
  }

  /** Whose body the run's augments changed (core bodyOwner), once it holds one; else null. */
  private bodyOf(): string | null {
    const rs = (getRun(this) ?? this.session).rs;
    return rs.augments.length > 0 ? bodyOwner(rs) : null;
  }

  /** The sets the augments add up to, on a panel over the primary button. */
  private makeSets(): Phaser.GameObjects.Container {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, views = setViews(this.session.rs.augments, ctx.pack, true);
    const panel = new Panel(this, SETS.x, SETS.y, SETS.w, SETS.h, { variant: 'default', theme: t }), c = panel.content();
    panel.add(addText(this, t, 'caption', '부위 조합 · 같은 부위를 모으면 강해진다', col.textDim).setPosition(c.x, c.y - sp[2]));
    const top = c.y + sp[6];
    panel.add(addSetRows(this, t, views, { x: c.x, y: top, w: c.w, h: c.y + c.h - top + sp[5] }));
    return panel;
  }

  /** The party: each member's battle card, hp and gauge as carried. */
  private makeParty(): Phaser.GameObjects.Container {
    const ctx = getCtx(this), t = this.theme, art = textureResolver(this.textures), box = this.add.container(0, 0);
    this.partyView().forEach((m, i) => {
      const slot = { x: PARTY_ROW.x + i * (PARTY_ROW.w + PARTY_ROW.gap), y: PARTY_ROW.y, w: PARTY_ROW.w, h: PARTY_ROW.h };
      const card = new AllyFigure(this, t, m.id, slot, m.id, characterName(ctx.pack, m.id), battleArt(art, m.id), ctx.pack.characters[m.id].ultimate !== undefined, ctx.tuning.battle.lowHpRatio, box, () => {}, ctx.pack.runs[this.session.rs.runId].stage ?? 'gym');
      card.show({ hp: m.hp, stats: { hp: m.max }, guard: false, cover: false, counter: 0 }, m.ult / Math.max(1, ctx.tuning.ultMax), null);
      if (m.hp <= 0) card.box.setAlpha(t.shape.disabledAlpha);
      this.cards.push(card);
    });
    return box;
  }

  /** Every party member's carried hp, max hp (run mods included; a missing hp is full) and gauge. */
  private partyView(): { id: string; hp: number; max: number; ult: number }[] {
    const ctx = getCtx(this), rs = this.session.rs;
    return rs.party.map(id => {
      const max = effectiveStats(id, ctx.progress, ctx.pack, rs.mods).hp;
      return { id, hp: rs.partyHp[id] ?? max, max, ult: rs.partyUlt[id] ?? 0 };
    });
  }

  // --- actions -------------------------------------------------------------------------------

  private ctaLabel(): string {
    return this.session.rs.index === 0 ? '전투 시작' : '다음 전투';
  }

  /** Opens the descriptions of the run's augments; false (nothing happens) while leaving or with a popup open. */
  private showAugments(): boolean {
    if (this.leaving || this.modal) return false;
    const ctx = getCtx(this);
    this.modal = openAugmentInfo(this, this.theme, '획득 증강', this.session.rs.augments.map(id => ctx.pack.augments[id]), () => {
      this.modal = null;
      this.publish();
    });
    this.publish();
    return true;
  }

  /**
   * 토벌 포기 (after the hold): the run ends as lost; the result shows the reduced exp, or nothing
   * before its first battle. False (the hold sounds no tap) while the screen is leaving already.
   */
  private giveUp(): boolean {
    if (this.leaving) return false;
    const ctx = getCtx(this);
    const rs = onBattleEnd(this.session.rs, 'lose', {}, ctx.pack, ctx.rng);
    setRun(this, { ...this.session, rs });
    return this.go('Result');
  }

  /**
   * Wipes to `key`. False (전투 시작 sounds no tap) when nothing happens: the screen leaving already,
   * or, for the battle, the augment list still up (closing included).
   */
  private go(key: 'Battle' | 'Result'): boolean {
    if (this.leaving || (key === 'Battle' && this.modal)) return false;
    this.leaving = true;
    this.modal?.close();
    this.publish();
    wipeTo(this, this.theme, key);
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const ctx = getCtx(this), s = getRun(this) ?? this.session, rs = s.rs;
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    publishState(this, 'run', {
      ready: this.ready && !this.leaving,
      runId: rs.runId,
      title: runTitle(ctx.pack, rs.runId),
      index: rs.index,
      battles: ctx.pack.runs[rs.runId].battles.length,
      status: rs.status,
      augments: [...rs.augments],
      body: this.bodyOf(),
      party: this.partyView(),
      art: Array.from({ length: ctx.tuning.partyMax }, (_, i) => this.cards[i]?.art ?? null),
      sets: setViews(rs.augments, ctx.pack).map(v => ({ tag: v.tag, have: v.have, on: v.steps.filter(x => x.on).length })),
      goals: medalGoals(rs, ctx.pack, ctx.tuning).map(({ id, note, state }) => ({ id, note, state })),
      cta: { ...btn(this.cta), label: this.ctaLabel() },
      abandon: btn(this.abandon),
      modal: this.modal ? 'augments' : null,
      targets: { nodes: this.nodeRects.map(r => ({ ...r })), augments: this.augRects.map(r => ({ ...r })) },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
