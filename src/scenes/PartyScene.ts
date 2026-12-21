// Party — 편성 (docs/ui/ui-direction.md §3.6, R13, R26). Eye path: the party row on top (the team
// now) → the owned row under it (who could swap in) → the detail panel → the primary button.
//   slots     tuning.partyMax slots across the safe width (five 336x400 with the shipped config):
//             a member's standing-art slot (the standing's head to hips when it is loaded, else a
//             bust placeholder), "01".."05",
//             name and 전투력; an empty slot shows an engraved cross and "비어 있음". The member
//             shown in the detail panel has the gold edge. A slot tap shows that member there.
//   owned     one 136x152 chip per roster character, its face from the bust (src/ui/art.ts
//             faceArt; drag scrolls when the row overflows). A tap
//             puts the character into the first empty slot, or takes a member out (the slots
//             after it close up); either way the detail panel shows that character. A full party
//             takes no one and says so. Members carry the verdigris "편성" tag.
//   detail    PartyDetail: six stats, each upgrade bought through a confirm popup (buyUpgrade),
//             saved at once (commitProgress) and counted off the wallet.
//   summary   total 전투력 (core combatPower, weights from config), "편성 n / partyMax", the
//             relation bonus slot (inactive) and a note line: why 편성 완료 is off, or that the
//             party is full.
//   primary   the draft party is saved as progress.party only here, never with 0 members
//             (disabled, and the note says why). Opened from the lobby's 출격 the screen carries
//             { runId }: then the primary reads 출격 and saves and starts the Run scene with
//             { runId } — once Run exists (isImplemented). Until then it stays 편성 완료 (save,
//             back to the lobby) with "출격 준비 중" beside the label. Opened without a run (the
//             lobby's 편성 tile, ?scene=Party) it is 편성 완료.
//   back      the back plate returns to the lobby and drops the unsaved draft; upgrades bought
//             here are already saved.
import * as Phaser from 'phaser';
import { isOverheated } from '../core/care';
import { characterName, formatStat, runTitle } from '../core/labels';
import { isPartyValid, partyPower, combatPower, statRows, toggleMember } from '../core/party';
import { STAT_KEYS, buyUpgrade, effectiveStats } from '../core/stats';
import type { StatBlock } from '../core/types';
import { isImplemented } from '../startup';
import { faceArt, portraitKey, textureResolver } from '../ui/art';
import { addCoverArt } from '../ui/artImage';
import { addBackdrop, drawBust } from '../ui/backdrop';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, slots, type Rect } from '../ui/layout';
import type { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { ResourceBar } from '../ui/ResourceBar';
import { HAIRLINE, framePoints, insetPolygon, tagPoints } from '../ui/shapes';
import { addStateTag } from '../ui/marks';
import { addText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { commitProgress, getCtx, statsOf, type GameCtx } from './ctx';
import { GameMenu } from './GameMenu';
import { publishState } from './hookState';
import { PartyDetail, openUpgrade } from './PartyDetail';
import { uiBounds } from './uiBounds';

/** What starts the party screen: the run the lobby's 출격 heads for, if any. */
export type PartyData = { runId?: string };

// §3.1 / §3.6 layout (world px).
const BACK = { x: 72, y: 16 } as const;
const TITLE = { x: 184, cy: 48 } as const;
/** The party row: partyMax slots share this width, gutters of space[5] between them. */
const SLOTS = { x: 72, y: 120, w: 1776, h: 400, artH: 320 } as const;
const OWNED = { x: 72, y: 552, w: 1776, h: 152 } as const;
const CHIP = { w: 136, h: 152, portraitH: 104, tagW: 60, tagH: 30 } as const;
const DETAIL = { x: 72, y: 736, w: 1264, h: 304 } as const;
const SUMMARY = { x: 1368, y: 736, w: 480, h: 176 } as const;
/** The engraved cross of an empty slot: arm length and stroke. */
const CROSS = { arm: 36, stroke: 4 } as const;

/** One party slot: its frame (gold when it holds the detail panel's member) and what it shows. */
type SlotView = { panel: Panel; content: Phaser.GameObjects.Container; art: string | null };
/** One owned-row chip; `art` is the picture its face shows (null: the placeholder). */
type ChipView = { body: Phaser.GameObjects.Container; face: Phaser.GameObjects.Graphics; tag: Phaser.GameObjects.Container; rect: Rect; art: string | null };

/** The party screen. */
export class PartyScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private runId: string | null = null;
  private max = 0;
  /** The party being edited; saved as progress.party only by the primary button. */
  private draft: string[] = [];
  /** The character the detail panel shows. */
  private selected = '';
  private note = '';
  private slotViews: SlotView[] = [];
  private chips = new Map<string, ChipView>();
  private row!: Phaser.GameObjects.Container;
  private detail!: PartyDetail;
  private summary!: {
    power: Phaser.GameObjects.Text; count: Phaser.GameObjects.Text; countLabel: Phaser.GameObjects.Text;
    note: Phaser.GameObjects.Text; dot: Phaser.GameObjects.Graphics;
  };
  private cta!: Button;
  private ctaLabel = '';
  private ctaSub = '';
  private back!: Button;
  private menu!: Button;
  private wallet!: ResourceBar;
  private modal: Modal | null = null;
  private gameMenu: GameMenu | null = null;
  private confirm: Button | null = null;

  constructor() { super('Party'); }

  create(data?: PartyData): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors;
    this.ready = false;
    this.leaving = false;
    this.modal = null;
    this.gameMenu = null;
    this.confirm = null;
    this.slotViews = [];
    this.chips = new Map();
    this.input.enabled = true;
    this.max = ctx.tuning.partyMax;
    this.runId = data?.runId && ctx.pack.runs[data.runId] ? data.runId : null;
    if (data?.runId && !this.runId) console.warn(`party: unknown run '${data.runId}'; editing the party only`);
    const roster = this.roster(ctx);
    // 과열 (spec 2026-12-21-lobby-care-overheat §2): an overheated member cannot sortie, so a draft for a
    // run leaves him out; editing the party only keeps him where he is.
    this.draft = ctx.progress.party.filter(id => roster.includes(id) && (this.runId === null || !this.hot(id, ctx))).slice(0, this.max);
    this.selected = this.draft[0] ?? roster[0] ?? '';
    this.note = '';
    centerCamera(this);
    addBackdrop(this, t);

    // Top band (§3.1): back plate, title, wallet, menu plate (GameMenu: settings and help).
    this.back = new Button(this, BACK.x, BACK.y, { label: '뒤로', variant: 'plate', icon: 'back', theme: t, onTap: () => this.go('Lobby') }).setName('back');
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
    entering.push(this.makeOwnedRow(roster));
    this.detail = new PartyDetail(this, DETAIL, {
      theme: t, stats: STAT_KEYS, sold: new Set(ctx.pack.upgrades.map(u => u.stat)), onUpgrade: stat => this.openUpgrade(stat),
    });
    entering.push(this.detail.panel, this.detail.tab);
    entering.push(this.makeSummary());
    entering.push(this.makeCta());
    this.refresh();

    // Rhythm: the slots come in left to right, then the row, the detail, the summary, the button.
    const mo = t.motion;
    entering.forEach((c, i) => {
      const y = c.y;
      c.setAlpha(0).setY(y + t.space[5]);
      this.tweens.add({
        targets: c, alpha: 1, y, duration: mo.panelIn.ms, ease: mo.panelIn.ease, delay: i * mo.stagger.ms,
        onComplete: i === entering.length - 1 ? () => { this.ready = true; this.publish(); } : undefined,
      });
    });
    wipeIn(this, t);
    this.publish();
  }

  // --- building ------------------------------------------------------------------------------

  /** The roster characters the pack knows, in roster order. */
  private roster(ctx: GameCtx = getCtx(this)): string[] {
    return ctx.progress.roster.filter(id => ctx.pack.characters[id]);
  }

  /** partyMax slot frames across the party row, each with a tap zone; refresh() fills them. */
  private makeSlots(): Panel[] {
    const t = this.theme, gap = t.space[5];
    const w = (SLOTS.w - (this.max - 1) * gap) / this.max;
    return Array.from({ length: this.max }, (_, i) => {
      const panel = new Panel(this, SLOTS.x + i * (w + gap), SLOTS.y, w, SLOTS.h, { variant: 'default', theme: t });
      const content = this.add.container(0, 0);
      const hit = this.add.zone(0, 0, w, SLOTS.h).setOrigin(0).setInteractive({ useHandCursor: true });
      hit.on('pointerup', () => this.tapSlot(i));
      panel.add([content, hit]);
      this.slotViews.push({ panel, content, art: null });
      return panel;
    });
  }

  /** The owned row: a chip per roster character; drag scrolls it when it is wider than the row. */
  private makeOwnedRow(roster: readonly string[]): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space, pitch = CHIP.w + sp[4];
    const holder = this.add.container(0, 0);
    this.row = this.add.container(0, 0);
    holder.add(this.row);
    const ctx = getCtx(this);
    roster.forEach((id, i) => {
      const x = OWNED.x + i * pitch, y = OWNED.y;
      const body = this.add.container(x + CHIP.w / 2, y + CHIP.h / 2);
      const face = this.add.graphics();
      const art = this.add.graphics();
      const left = -CHIP.w / 2, top = -CHIP.h / 2, e = t.shape.edge;
      const well = { x: left + e, y: top + t.shape.tagCut, w: CHIP.w - 2 * e, h: CHIP.portraitH - t.shape.tagCut };
      art.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.12))).fillRect(well.x, well.y, well.w, well.h);
      const pick = faceArt(textureResolver(this.textures), id);
      const picture = pick ? addCoverArt(this, pick, well) : null;
      if (!pick) drawBust(art, { x: left + sp[4], y: top + sp[3], w: CHIP.w - 2 * sp[4], h: CHIP.portraitH - sp[3] }, mix(col.bg, col.panelEdge, 0.3));
      const name = addText(this, t, 'labelSmall', characterName(ctx.pack, id), col.text).setOrigin(0.5)
        .setPosition(0, top + CHIP.portraitH + (CHIP.h - CHIP.portraitH) / 2);
      const tagFace = this.add.graphics().fillStyle(hexToInt(col.accent2)).fillRect(0, 0, CHIP.tagW, CHIP.tagH);
      const tagText = addText(this, t, 'caption', '편성', col.bg).setOrigin(0.5).setPosition(CHIP.tagW / 2, CHIP.tagH / 2);
      const tag = this.add.container(CHIP.w / 2 - CHIP.tagW, top, [tagFace, tagText]);
      const hit = this.add.zone(0, 0, CHIP.w, CHIP.h).setInteractive({ useHandCursor: true });
      const heat = this.hot(id, ctx) ? [addStateTag(this, t, { x: left, y: top + CHIP.portraitH - 30, w: 72, h: 30 }, '과열', col.danger)] : [];
      body.add([face, art, ...(picture ? [picture] : []), name, tag, ...heat, hit]);
      this.row.add(body);
      this.chips.set(id, { body, face, tag, rect: { x, y, w: CHIP.w, h: CHIP.h }, art: pick?.key ?? null });
      // Press: tapDown / tapUp from the chip's centre; a tap (not a drag) toggles membership.
      const press = (scale: number, m: { ms: number; ease: string }): void => {
        this.tweens.killTweensOf(body);
        this.tweens.add({ targets: body, scale, duration: m.ms, ease: m.ease });
      };
      hit.on('pointerdown', () => press(t.shape.pressScale, t.motion.tapDown));
      hit.on('pointerout', () => press(1, t.motion.tapUp));
      hit.on('pointerup', (p: Phaser.Input.Pointer) => {
        press(1, t.motion.tapUp);
        if (p.getDistance() <= sp[4]) this.tapChip(id);
      });
    });

    // Drag scrolls the row between its first and last chip; chips outside the row are hidden.
    const scrollMax = Math.max(0, roster.length * pitch - sp[4] - OWNED.w);
    let from: number | null = null;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.worldY >= OWNED.y && p.worldY < OWNED.y + OWNED.h) from = this.row.x;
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
      c.body.setVisible(x >= OWNED.x && x + CHIP.w <= OWNED.x + OWNED.w);
    }
  }

  /** The summary plate: total power, member count, the relation bonus slot (inactive) and the note line. */
  private makeSummary(): Panel {
    const t = this.theme, col = t.colors, sp = t.space;
    const panel = new Panel(this, SUMMARY.x, SUMMARY.y, SUMMARY.w, SUMMARY.h, { variant: 'default', theme: t });
    const c = panel.content(), right = c.x + c.w, top = sp[5];
    const powerLabel = addText(this, t, 'caption', '총 전투력', col.textDim).setPosition(c.x, top);
    const bonus = addText(this, t, 'caption', '관계 보너스 —', col.textDim).setOrigin(1, 0).setPosition(right, top).setAlpha(t.shape.disabledAlpha);
    const power = addText(this, t, 'numberLarge', '0', col.text).setPosition(c.x, powerLabel.y + powerLabel.height);
    const midY = power.y + power.height / 2;
    const count = addText(this, t, 'numberStat', '', col.text).setOrigin(1, 0.5).setPosition(right, midY);
    const countLabel = addText(this, t, 'caption', '편성', col.textDim).setOrigin(1, 0.5);
    const dot = this.add.graphics();
    const note = addText(this, t, 'caption', '', col.text).setPosition(c.x + sp[3] + sp[3], power.y + power.height + sp[2]);
    panel.add([powerLabel, bonus, power, count, countLabel, dot, note]);
    this.summary = { power, count, countLabel, note, dot };
    return panel;
  }

  /** The primary button: 출격 for a run once Run exists, else 편성 완료 (see the file comment). */
  private makeCta(): Button {
    const t = this.theme, r = slots(t).cta;
    const sortie = this.runId !== null && isImplemented('Run');
    this.ctaLabel = sortie ? '출격' : '편성 완료';
    this.ctaSub = this.runId !== null && !sortie ? '출격 준비 중' : '';
    this.cta = new Button(this, r.x, r.y, {
      label: this.ctaLabel, variant: 'primary', sub: this.ctaSub || undefined, theme: t, onTap: () => this.complete(),
    }).setName('cta');
    return this.cta;
  }

  // --- state ---------------------------------------------------------------------------------

  /** Re-reads the draft and progress into every readout. */
  private refresh(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space;
    const stats = statsOf(ctx), weights = ctx.tuning.powerWeights;
    this.slotViews.forEach((v, i) => this.paintSlot(v, this.draft[i] ?? null, ctx));
    for (const [id, c] of this.chips) {
      this.paintChip(c, id === this.selected);
      c.tag.setVisible(this.draft.includes(id));
    }
    if (this.selected) this.detail.show(characterName(ctx.pack, this.selected), statRows(this.selected, ctx.progress, ctx.pack));

    const s = this.summary;
    s.power.setText(formatNumber(partyPower(this.draft, stats, weights)));
    s.count.setText(`${this.draft.length} / ${this.max}`);
    s.countLabel.setPosition(s.count.x - s.count.width - sp[3], s.count.y);
    const empty = this.draft.length === 0;
    const note = empty ? '한 명 이상 편성하세요' : this.note;
    s.note.setText(note).setColor(empty ? col.text : col.textDim);
    s.dot.clear();
    if (note) {
      const d = sp[3];
      s.dot.fillStyle(hexToInt(empty ? col.danger : col.textDim)).fillRect(s.note.x - 2 * d, s.note.y + (s.note.height - d) / 2, d, d);
    }
    this.cta.setDisabled(!isPartyValid(this.draft, this.max));
    this.wallet.setCurrency(ctx.progress.currency);
  }

  /** True when `id` is overheated (he cannot be put in the party). */
  private hot(id: string, ctx: GameCtx = getCtx(this)): boolean {
    return isOverheated(ctx.progress, id, ctx.tuning);
  }

  /** Draws one slot: a member's art slot, number, name and power, or the empty engraving. */
  private paintSlot(v: SlotView, id: string | null, ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, e = t.shape.edge;
    const w = v.panel.faceW, i = this.slotViews.indexOf(v);
    v.content.removeAll(true);
    v.panel.setSelected(id !== null && id === this.selected);
    const g = this.add.graphics();
    v.content.add(g);
    v.art = null;
    const no = addText(this, t, 'numberSmall', String(i + 1).padStart(2, '0'), id ? col.gold : col.textDim).setPosition(sp[4], sp[3]);
    if (id) {
      // The art slot: the frame's inner face down to the name row, the bust standing in it.
      const inner = insetPolygon(framePoints(w, SLOTS.h, t.shape.frameCut), e);
      g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.12)))
        .fillPoints(vecs([inner[0], inner[1], inner[2], { x: inner[3].x, y: SLOTS.artH }, { x: inner[0].x, y: SLOTS.artH }]), true);
      const standing = textureResolver(this.textures)(portraitKey(id));
      if (standing) {
        v.content.add(addCoverArt(this, { key: standing, focusY: 0 }, { x: e, y: e, w: w - 2 * e, h: SLOTS.artH - e }));
        v.art = standing;
      } else drawBust(g, { x: sp[5], y: sp[6], w: w - 2 * sp[5], h: SLOTS.artH - sp[6] }, mix(col.bg, col.panelEdge, 0.3));
      const line = this.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(e, SLOTS.artH, w - 2 * e, HAIRLINE);
      v.content.add(line);
      const cy = SLOTS.artH + (SLOTS.h - SLOTS.artH) / 2;
      const power = addText(this, t, 'numberStat', formatNumber(combatPower(effectiveStats(id, ctx.progress, ctx.pack), ctx.tuning.powerWeights)), col.text)
        .setOrigin(1, 0.5).setPosition(w - sp[5], cy);
      const label = addText(this, t, 'caption', '전투력', col.textDim).setOrigin(1, 0.5).setPosition(power.x - power.width - sp[2], cy);
      const name = addText(this, t, 'label', characterName(ctx.pack, id), col.text).setOrigin(0, 0.5).setPosition(sp[5], cy);
      v.content.add([no, name, label, power]);
    } else {
      // An engraved cross: a dark cut with a lighter lip under it, and the words under that.
      const cx = w / 2, cy = SLOTS.artH / 2, a = CROSS.arm, k = CROSS.stroke;
      const cross = (dx: number, dy: number, color: string): void => {
        g.fillStyle(hexToInt(color)).fillRect(cx - a + dx, cy - k / 2 + dy, 2 * a, k).fillRect(cx - k / 2 + dx, cy - a + dy, k, 2 * a);
      };
      cross(0, HAIRLINE, col.panelEdge);
      cross(0, 0, col.bg);
      const empty = addText(this, t, 'caption', '비어 있음', col.textDim).setOrigin(0.5, 0).setPosition(cx, cy + a + sp[4]);
      v.content.add([no, empty]);
    }
  }

  /** A chip's face: the tag shape with a gold edge for the detail panel's character. */
  private paintChip(c: ChipView, selected: boolean): void {
    const t = this.theme, col = t.colors;
    const outer = tagPoints(CHIP.w, CHIP.h, t.shape.tagCut).map(p => ({ x: p.x - CHIP.w / 2, y: p.y - CHIP.h / 2 }));
    c.face.clear()
      .fillStyle(hexToInt(selected ? col.gold : col.panelEdge)).fillPoints(vecs(outer), true)
      .fillStyle(hexToInt(col.panel)).fillPoints(vecs(insetPolygon(outer, t.shape.edge)), true);
  }

  // --- actions -------------------------------------------------------------------------------

  /** A chip tap: in or out of the party (first empty slot); the detail panel shows that character. */
  private tapChip(id: string): void {
    if (this.leaving || this.modal || this.gameMenu) return;
    if (!this.draft.includes(id) && this.hot(id)) {
      this.selected = id;
      this.note = `${characterName(getCtx(this).pack, id)}은(는) 과열 상태입니다 · 케어에서 진정시키세요`;
      this.refresh();
      this.publish();
      return;
    }
    const r = toggleMember(this.draft, id, this.max);
    this.draft = r.party;
    this.selected = id;
    this.note = r.change === 'full' ? `편성은 최대 ${this.max}명입니다` : '';
    this.refresh();
    this.publish();
  }

  /** A slot tap: the detail panel shows that member (an empty slot does nothing). */
  private tapSlot(i: number): void {
    const id = this.draft[i];
    if (this.leaving || this.modal || this.gameMenu || !id) return;
    this.selected = id;
    this.note = '';
    this.refresh();
    this.publish();
  }

  /** 강화 on a cell: the confirm popup for the selected character's next level of `stat`. */
  private openUpgrade(stat: keyof StatBlock): void {
    if (this.leaving || this.modal || this.gameMenu) return;
    const ctx = getCtx(this);
    const row = statRows(this.selected, ctx.progress, ctx.pack).find(r => r.stat === stat);
    if (!row || !row.affordable) return;
    const { modal, confirm } = openUpgrade(this, this.theme, {
      name: characterName(ctx.pack, this.selected), row, currency: ctx.progress.currency,
    }, () => this.buy(stat), () => { this.modal = null; this.confirm = null; this.publish(); });
    this.modal = modal;
    this.confirm = confirm;
    this.time.delayedCall(this.theme.motion.panelIn.ms, () => this.publish());
    this.publish();
  }

  /** The popup's 강화: buys one level, saves, counts the wallet down and pops the rise off the value. */
  private buy(stat: keyof StatBlock): void {
    if (!this.modal || this.modal.closing) return;
    const ctx = getCtx(this);
    const before = statRows(this.selected, ctx.progress, ctx.pack).find(r => r.stat === stat);
    const next = buyUpgrade(ctx.progress, this.selected, stat, ctx.pack);
    this.confirm?.setDisabled(true);
    this.modal.close();
    if ('error' in next) return;
    void commitProgress(this, next);
    this.refresh();
    const value = this.detail.valueText(stat), t = this.theme;
    if (value && before?.gain != null) {
      const m = t.motion.damagePop, at = value.getWorldTransformMatrix();
      const pop = addText(this, t, 'numberStat', `+${formatStat(stat, before.gain)}`, t.colors.accent2)
        .setOrigin(0, 1).setPosition(at.tx, at.ty).setDepth(1);
      this.tweens.add({ targets: pop, y: pop.y - t.space[7], alpha: 0, duration: m.ms, ease: m.ease, onComplete: () => pop.destroy() });
    }
    this.publish();
  }

  /** The primary: saves the draft as progress.party, then 출격 (Run) or back to the lobby. */
  private complete(): void {
    if (this.leaving || this.modal || this.gameMenu || !isPartyValid(this.draft, this.max)) return;
    const ctx = getCtx(this);
    void commitProgress(this, { ...ctx.progress, party: [...this.draft] });
    if (this.runId !== null && isImplemented('Run')) this.go('Run', { runId: this.runId });
    else this.go('Lobby');
  }

  /** Wipes to `key`; the draft is dropped unless complete() saved it first. */
  /** The menu popup (settings, help). */
  private openMenu(): void {
    if (this.leaving || this.modal || this.gameMenu) return;
    this.gameMenu = new GameMenu(this, this.theme, { onChange: () => this.publish(), onClose: () => { this.gameMenu = null; this.publish(); } });
    this.publish();
  }

  private go(key: 'Lobby' | 'Run', data?: object): void {
    if (this.leaving) return;
    this.leaving = true;
    this.modal?.close();
    this.gameMenu?.close();
    this.publish();
    wipeTo(this, this.theme, key, data);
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
      slots: Array.from({ length: this.max }, (_, i) => this.draft[i] ?? null),
      art: { slots: this.slotViews.map(v => v.art), chips: Object.fromEntries([...this.chips].map(([id, c]) => [id, c.art])) },
      selected: this.selected,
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
      modal: this.modal ? 'upgrade' : this.gameMenu ? 'menu' : null,
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
      confirm: this.confirm ? btn(this.confirm) : null,
      targets: {
        back: this.back.bounds(),
        menu: btn(this.menu),
        wallet: this.wallet.bounds(),
        slots: this.slotViews.map(v => v.panel.bounds()),
        chips: Object.fromEntries([...this.chips].map(([id, c]) => [id, { ...c.rect, x: c.rect.x + this.row.x }])),
      },
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
