// Run — 토벌 진행, the hub between battles (docs/ui/ui-direction.md §3.7). Eye path: the current
// node on the rail → the augments and the party's state under it → 다음 전투.
//   title     "토벌 · <run title>" in the top band. No back plate: the way out of a run is
//             토벌 포기, a Danger button held for config dangerHoldMs, top right — the far corner
//             from the primary so it is not pressed by mistake. Giving up ends the run as lost
//             (core onBattleEnd 'lose') and goes to the result: 토벌 실패, the reduced exp.
//   rail      one octagon node per battle along the rail (three at 380 · 860 · 1340 as in the
//             doc; other counts spread over the same 960). Cleared nodes carry a gold CLEAR
//             stamp and the rail behind them turns gold; the current node has the ember edge and
//             blinks. Normal nodes show a sword, the last the crown. Between two nodes a diamond
//             fills once an augment was taken there. Names under the nodes: "1전" … "n전 · 우두머리".
//   augments  the augments taken so far (crest + name); a tap opens their descriptions.
//   party     AllyCard per party slot (partyMax), hp as carried from the last battle.
//   primary   다음 전투 → Battle.
// Started with { runId } (the party screen's 출격, the result's 다시 토벌) it begins that run with
// the saved party. Started without data it shows the run in progress; with none (a dev address,
// ?scene=Run[&run=<id>]) it begins the default run (runSession.defaultRunId).
import * as Phaser from 'phaser';
import { characterName, runTitle } from '../core/labels';
import { onBattleEnd } from '../core/run';
import { effectiveStats } from '../core/stats';
import { addBackdrop } from '../ui/backdrop';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, slots, type Rect } from '../ui/layout';
import { drawCrest, drawDiamond, drawIcon } from '../ui/marks';
import type { Modal } from '../ui/Modal';
import { insetPolygon, platePoints } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { AllyCard, rarityColor } from './AllyCard';
import { openAugmentInfo } from './augmentInfo';
import { getCtx } from './ctx';
import { publishState } from './hookState';
import { beginRun, getRun, sessionFor, setRun, type RunSession } from './runSession';
import { uiBounds } from './uiBounds';

/** What starts the run hub: a run to begin, or nothing (the run in progress). */
export type RunData = { runId?: string };

// §3.7 layout (world px).
const TITLE = { x: 184, cy: 48 } as const;
const ABANDON = { x: 1600, y: 16 } as const;
const RAIL = { x: 480, y: 406, w: 960, h: 8 } as const;
/** Battle nodes: 200×200 octagons whose centres run along the rail from its left end to its right. */
const NODE = { y: 310, size: 200, nameY: 528, nameH: 40 } as const;
const AUG_DIAMOND = 56;
const AUG_ROW = { x: 72, y: 600, w: 1776, h: 120, icon: 88 } as const;
const PARTY_ROW = { x: 72, y: 840, w: 1240, h: 168, gap: 20 } as const;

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
  private cards: AllyCard[] = [];
  private modal: Modal | null = null;

  constructor() { super('Run'); }

  create(data?: RunData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    this.ready = false;
    this.leaving = false;
    this.modal = null;
    this.nodeRects = [];
    this.augRects = [];
    this.cards = [];
    this.input.enabled = true;
    centerCamera(this);
    addBackdrop(this, t);

    const session = data?.runId ? beginRun(this, data.runId) : sessionFor(this, ['battle', 'pick', 'won', 'lost']);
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
    addText(this, t, 'subheading', `토벌 · ${runTitle(ctx.pack, rs.runId)}`, col.text).setOrigin(0, 0.5).setPosition(TITLE.x, TITLE.cy);
    this.abandon = new Button(this, ABANDON.x, ABANDON.y, {
      label: '토벌 포기', variant: 'danger', theme: t, tuning: ctx.tuning, onTap: () => this.giveUp(),
    }).setName('abandon');

    const entering: Phaser.GameObjects.Container[] = [];
    entering.push(this.makeRail(n));
    entering.push(this.makeAugments());
    entering.push(this.makeParty());
    const r = slots(t).cta;
    this.cta = new Button(this, r.x, r.y, {
      label: '다음 전투', variant: 'primary', sub: `${rs.index + 1}/${n}`, theme: t, onTap: () => this.go('Battle'),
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

  /** The rail, its nodes (cleared / current / ahead), the augment diamonds and the node names. */
  private makeRail(n: number): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sh = t.shape, rs = this.session.rs;
    const box = this.add.container(0, 0);
    const g = this.add.graphics();
    box.add(g);
    const cx = (i: number): number => (n === 1 ? RAIL.x + RAIL.w / 2 : RAIL.x + (i * RAIL.w) / (n - 1));
    const cy = RAIL.y + RAIL.h / 2;
    // The rail: gold up to the current node.
    g.fillStyle(hexToInt(col.panelEdge)).fillRect(RAIL.x, RAIL.y, RAIL.w, RAIL.h);
    g.fillStyle(hexToInt(col.gold)).fillRect(RAIL.x, RAIL.y, cx(rs.index) - RAIL.x, RAIL.h);
    // Diamonds between nodes: filled once an augment was taken after that battle.
    for (let i = 0; i < n - 1; i++) {
      drawDiamond(g, t, (cx(i) + cx(i + 1)) / 2, cy, AUG_DIAMOND / 2, rs.augments.length > i ? col.gold : col.panelEdge, rs.augments.length > i);
    }
    for (let i = 0; i < n; i++) {
      const x = cx(i) - NODE.size / 2, done = i < rs.index, now = i === rs.index, last = i === n - 1;
      this.nodeRects.push({ x, y: NODE.y, w: NODE.size, h: NODE.size });
      const node = this.add.container(x, NODE.y);
      const ng = this.add.graphics();
      const outer = platePoints(NODE.size, NODE.size, NODE.size * 0.22);
      ng.fillStyle(hexToInt(now ? col.accent : done ? col.gold : col.panelEdge)).fillPoints(vecs(outer), true);
      ng.fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, sh.edge * (now ? 2 : 1))), true);
      drawIcon(ng, t, last ? 'crown' : 'sword', NODE.size / 2, NODE.size / 2, NODE.size * 0.36, done ? col.textDim : now ? col.text : col.panelEdge);
      node.add(ng);
      if (done) {
        // The CLEAR stamp: a gold slab across the node, tilted like the blade.
        const stamp = this.add.container(NODE.size / 2, NODE.size / 2).setAngle(-sh.slantDeg);
        const label = addText(this, t, 'numberStat', 'CLEAR', col.bg).setOrigin(0.5);
        const pad = t.space[3];
        const slab = this.add.graphics().fillStyle(hexToInt(col.gold))
          .fillRect(-label.width / 2 - pad, -label.height / 2, label.width + 2 * pad, label.height);
        stamp.add([slab, label]);
        node.add(stamp);
      }
      if (now) {
        // The current node's ember ring blinks; its face stays solid over the rail.
        const ring = this.add.graphics().lineStyle(sh.edge * 2, hexToInt(col.accent)).strokePoints(vecs(insetPolygon(outer, -sh.edge * 3)), true, true);
        node.add(ring);
        const m = t.motion.blink;
        this.tweens.add({ targets: ring, alpha: 0, duration: m.ms / 2, ease: m.ease, yoyo: true, repeat: -1 });
      }
      box.add(node);
      const name = addText(this, t, 'labelSmall', `${i + 1}전${last ? ' · 우두머리' : ''}`, now ? col.text : col.textDim)
        .setOrigin(0.5).setPosition(cx(i), NODE.nameY + NODE.nameH / 2);
      box.add(name);
    }
    return box;
  }

  /** The augments taken so far: crest + name each; a tap opens their descriptions. */
  private makeAugments(): Phaser.GameObjects.Container {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    const box = this.add.container(0, 0);
    const owned = this.session.rs.augments;
    const label = addText(this, t, 'caption', '획득 증강', col.textDim).setPosition(AUG_ROW.x, AUG_ROW.y - t.text.caption.size - sp[2]);
    box.add(label);
    if (owned.length === 0) {
      box.add(addText(this, t, 'body', '아직 얻은 증강이 없습니다', col.textDim).setOrigin(0, 0.5).setPosition(AUG_ROW.x, AUG_ROW.y + AUG_ROW.h / 2));
      return box;
    }
    let x = AUG_ROW.x;
    const y = AUG_ROW.y + (AUG_ROW.h - AUG_ROW.icon) / 2;
    for (const id of owned) {
      const a = ctx.pack.augments[id];
      const g = this.add.graphics();
      drawCrest(g, t, x, y, AUG_ROW.icon, rarityColor(t, a.rarity));
      const name = addText(this, t, 'caption', a.name, col.text).setOrigin(0, 0.5).setPosition(x + AUG_ROW.icon + sp[3], AUG_ROW.y + AUG_ROW.h / 2);
      const w = AUG_ROW.icon + sp[3] + name.width;
      const hit = this.add.zone(x, AUG_ROW.y, w, AUG_ROW.h).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => this.showAugments());
      this.augRects.push({ x, y: AUG_ROW.y, w, h: AUG_ROW.h });
      box.add([g, name, hit]);
      x += w + sp[7];
    }
    return box;
  }

  /** The party row: one AllyCard per party slot, hp as carried. */
  private makeParty(): Phaser.GameObjects.Container {
    const ctx = getCtx(this), t = this.theme, max = ctx.tuning.partyMax, gap = PARTY_ROW.gap;
    const w = (PARTY_ROW.w - (max - 1) * gap) / max;
    const box = this.add.container(0, 0);
    const party = this.partyView();
    for (let i = 0; i < max; i++) {
      const card = new AllyCard(this, t, PARTY_ROW.x + i * (w + gap), PARTY_ROW.y, w, PARTY_ROW.h, ctx.tuning.battle.lowHpRatio);
      const m = party[i];
      card.show(m ? { name: characterName(ctx.pack, m.id), char: m.id, hp: m.hp, max: m.max } : null);
      this.cards.push(card);
      box.add(card);
    }
    return box;
  }

  /** Every party member's carried hp and max hp (run mods included; a missing hp is full). */
  private partyView(): { id: string; hp: number; max: number }[] {
    const ctx = getCtx(this), rs = this.session.rs;
    return rs.party.map(id => {
      const max = effectiveStats(id, ctx.progress, ctx.pack, rs.mods).hp;
      return { id, hp: rs.partyHp[id] ?? max, max };
    });
  }

  // --- actions -------------------------------------------------------------------------------

  private showAugments(): void {
    if (this.leaving || this.modal) return;
    const ctx = getCtx(this);
    this.modal = openAugmentInfo(this, this.theme, '획득 증강', this.session.rs.augments.map(id => ctx.pack.augments[id]), () => {
      this.modal = null;
      this.publish();
    });
    this.publish();
  }

  /** 토벌 포기 (after the hold): the run ends as lost; the result shows the reduced exp, or nothing before its first battle. */
  private giveUp(): void {
    if (this.leaving) return;
    const ctx = getCtx(this);
    const rs = onBattleEnd(this.session.rs, 'lose', {}, ctx.pack, ctx.rng);
    setRun(this, { ...this.session, rs });
    this.go('Result');
  }

  private go(key: 'Battle' | 'Result'): void {
    if (this.leaving || (key === 'Battle' && this.modal)) return;
    this.leaving = true;
    this.modal?.close();
    this.publish();
    wipeTo(this, this.theme, key);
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
      party: this.partyView(),
      art: this.cards.map(c => c.portraitArt),
      cta: { ...btn(this.cta), label: '다음 전투' },
      abandon: btn(this.abandon),
      modal: this.modal ? 'augments' : null,
      targets: { nodes: this.nodeRects.map(r => ({ ...r })), augments: this.augRects.map(r => ({ ...r })) },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
