// OrderStrip: the battle's turn-order strip (docs/ui/ui-direction.md §3.8 행동 순서): the actor's
// chip big (120×80) with an `accent` band, then the queue (104×64, enemy chips with a `danger`
// band), then "NEXT ›". A chip is the unit's face, baked once per unit and size, with its short
// name at the foot (ui/text fitText). The chips are made once and kept (battle feel findings P1):
// each chip follows its unit by uid, so a queue that advances moves chips instead of rebuilding
// them, and a chip's frame and name are redrawn only when what it shows changes.
// Motion (§3.3, all divided by the battle speed): the old head leaves left (panelOut), the rest
// slide one slot left (panelIn, staggerTight apart), the new head grows in from config
// fxChipLeadScale (chipLead), a chip new to the queue fades in at its slot (panelIn), and when the
// fight ends every chip leaves (panelOut, staggerTight apart).
import * as Phaser from 'phaser';
import { BAKE, bake, paintFace, type FaceOf, type Picture } from '../ui/bake';
import { rgba } from '../ui/color';
import { fill, vgrad, within } from '../ui/paint';
import { insetPolygon, tagPoints } from '../ui/shapes';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { orderMoves } from './battleRhythm';

/** One queued unit as its chip shows it; `thumb` is its face's texture for a chip w×h (big: the head's), framed (chipTexture). */
export type OrderChipView = { uid: string; name: string; side: 'ally' | 'enemy'; thumb: (w: number, h: number, big: boolean) => string };

/** The strip's geometry (world px): its rect, the chip sizes and the band on top of each chip. */
export type OrderGeometry = { x: number; y: number; w: number; h: number; chipW: number; chipH: number; nowW: number; nowH: number; band: number };

/**
 * A chip's texture, w×h world px, once per game per `key`: the tag frame with its band on top —
 * `accent` for the head, else `danger` for an enemy — holding an ally's face or an enemy's picture.
 */
export function chipTexture(
  scene: Phaser.Scene, t: Theme, key: string, w: number, h: number, big: boolean, bandH: number,
  who: { ally: FaceOf } | { foe: Picture | null },
): string {
  const col = t.colors, foe = 'foe' in who;
  return bake(scene, `chip-${key}-${w}x${h}-${big}`, w, h, c => {
    const outer = tagPoints(w, h, t.shape.tagCut / 2), face = insetPolygon(outer, t.shape.edge);
    fill(c, outer, big ? col.text : col.panelEdge);
    if (foe) {
      within(c, face, () => {
        c.fillStyle = vgrad(c, 0, h, [[0, '#4A2A20'], [1, '#1E1512']]);
        c.fillRect(0, 0, w, h);
        // The drawing's head: its middle, a little above the centre.
        if (who.foe) {
          const side = Math.min(who.foe.w, who.foe.h) * 0.66;
          c.drawImage(who.foe.src, (who.foe.w - side) / 2, who.foe.h * 0.1, side, (side * h) / w, 0, 0, w, h);
        }
      });
    } else paintFace(c, t, face, { x: 0, y: 0, w, h }, who.ally);
    within(c, face, () => {
      c.fillStyle = vgrad(c, h * 0.45, h, [[0, rgba(col.bg, 0)], [1, rgba(col.bg, 0.85)]]);
      c.fillRect(0, h * 0.45, w, h * 0.55);
      c.fillStyle = big ? col.accent : foe ? col.danger : col.accent2;
      c.fillRect(0, 0, w, bandH);
    });
  });
}

type Chip = {
  box: Phaser.GameObjects.Container;
  /** The unit's face in its frame. */
  pic: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  uid: string | null;
  /** The unit's whole name (the label may show it shrunk, on two lines or cut). */
  name: string;
  /** Whether the label was last fitted to the head chip (true) or a queue chip (false); null: not fitted yet. */
  fittedNow: boolean | null;
};

/** The turn-order strip, bound to one scene. */
export class OrderStrip {
  /** The unit whose chip leads the strip, or null. */
  head: string | null = null;
  /** How many times a new unit's chip came forward to lead the strip. */
  ins = 0;
  private readonly pool: Chip[] = [];
  private readonly shown = new Map<string, Chip>();
  private readonly next: Phaser.GameObjects.Text;
  private queue: string[] = [];
  private readonly slots: number;

  /**
   * Makes the strip (empty) at `depth`. `ms` turns a theme duration into the battle's current
   * speed (1×, or 2× at half time); `leadScale` is config fxChipLeadScale.
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly geo: OrderGeometry,
    depth: number,
    private readonly ms: (ms: number) => number,
    private readonly leadScale: number,
  ) {
    const sp = theme.space;
    this.slots = Math.floor((geo.w - geo.nowW - sp[8] - sp[8]) / (geo.chipW + sp[2])) + 1;
    // Two spare chips cover the moment the leaving chips are still on their way out.
    for (let i = 0; i < this.slots + 2; i++) this.pool.push(this.makeChip(depth));
    this.next = addText(scene, theme, 'numberSmall', 'NEXT ›', theme.colors.textDim).setOrigin(0, 0.5)
      .setPosition(geo.x, geo.y + geo.h - geo.chipH / 2).setDepth(depth).setVisible(false);
  }

  /**
   * How many shown chips have a name wider or taller than the room inside the chip (0 when every
   * name fits; the checks read it).
   */
  get overflow(): number {
    let n = 0;
    for (const chip of this.shown.values()) {
      const room = this.labelRoom(chip.fittedNow ?? false);
      const l = chip.label;
      if (l.width * l.scaleX > room.w + 0.5 || l.height * l.scaleY > room.h + 0.5) n += 1;
    }
    return n;
  }

  /** The room for a name inside the head chip (`now`) or a queue chip: the frame less its band and a margin. */
  private labelRoom(now: boolean): { w: number; h: number } {
    const g = this.geo, sp = this.theme.space;
    return { w: (now ? g.nowW : g.chipW) - sp[2] * 2, h: (now ? g.nowH : g.chipH) * 0.6 };
  }

  /** How many chips the strip shows at most. */
  get room(): number {
    return this.slots;
  }

  /**
   * Shows `queue` (the actor first). Nothing is redrawn when the queue has not changed; with
   * `animate` off (the first draw) every chip is put in place at once.
   */
  show(queue: readonly OrderChipView[], animate = true): void {
    const q = queue.slice(0, this.slots);
    const uids = q.map(c => c.uid);
    if (uids.join('\n') === this.queue.join('\n')) return;
    const t = this.theme, m = t.motion, sp = t.space;
    const moves = orderMoves(this.queue, uids);
    this.queue = uids;
    let order = 0;
    for (const uid of moves.leaving) {
      const chip = this.shown.get(uid)!;
      this.shown.delete(uid);
      this.leave(chip, animate ? order++ : -1);
    }
    const prevHead = this.head;
    this.head = uids[0] ?? null;
    q.forEach((c, i) => {
      let chip = this.shown.get(c.uid);
      const entering = !chip;
      if (!chip) {
        chip = this.take();
        this.shown.set(c.uid, chip);
        chip.uid = c.uid;
        chip.name = c.name;
        chip.fittedNow = null;
      }
      this.dress(chip, c, i === 0);
      const x = this.centerX(i);
      this.scene.tweens.killTweensOf(chip.box);
      chip.box.setVisible(true).setY(this.bottom());
      if (!animate) {
        chip.box.setPosition(x, this.bottom()).setAlpha(1).setScale(1);
      } else if (entering) {
        chip.box.setPosition(x, this.bottom() + sp[5]).setAlpha(0).setScale(1);
        this.scene.tweens.add({ targets: chip.box, y: this.bottom(), alpha: 1, duration: this.ms(m.panelIn.ms), ease: m.panelIn.ease, delay: this.ms(i * m.staggerTight.ms) });
      } else {
        chip.box.setAlpha(1).setScale(1);
        this.scene.tweens.add({ targets: chip.box, x, duration: this.ms(m.panelIn.ms), ease: m.panelIn.ease, delay: this.ms(i * m.staggerTight.ms) });
      }
    });
    if (this.head !== null && this.head !== prevHead) {
      const chip = this.shown.get(this.head)!;
      if (animate) {
        chip.box.setScale(this.leadScale);
        this.scene.tweens.add({ targets: chip.box, scale: 1, duration: this.ms(m.chipLead.ms), ease: m.chipLead.ease });
      }
      this.ins += 1;
    }
    // "NEXT ›" after the last chip, moving with it (the last chip's stagger).
    this.next.setVisible(q.length > 0);
    if (q.length > 0) {
      const x = this.leftX(q.length - 1) + (q.length === 1 ? this.geo.nowW : this.geo.chipW) + sp[2] + sp[2];
      this.scene.tweens.killTweensOf(this.next);
      if (animate) {
        this.scene.tweens.add({
          targets: this.next, x, duration: this.ms(m.panelIn.ms), ease: m.panelIn.ease, delay: this.ms((q.length - 1) * m.staggerTight.ms),
        });
      } else this.next.setX(x);
    }
  }

  // --- chips ---------------------------------------------------------------------------------

  private makeChip(depth: number): Chip {
    const box = this.scene.add.container(0, 0).setDepth(depth).setVisible(false);
    const pic = this.scene.add.image(0, 0, '__DEFAULT').setOrigin(0.5, 1).setVisible(false);
    const label = addText(this.scene, this.theme, 'caption', '', this.theme.colors.text).setOrigin(0.5, 1);
    label.setStroke(this.theme.colors.bg, 5);
    box.add([pic, label]);
    return { box, pic, label, uid: null, name: '', fittedNow: null };
  }

  /** Shows a chip as the head (big, accent band, bright name) or in the queue. */
  private dress(chip: Chip, c: OrderChipView, now: boolean): void {
    if (chip.fittedNow === now) return;
    const t = this.theme, g = this.geo;
    chip.pic.setTexture(c.thumb(now ? g.nowW : g.chipW, now ? g.nowH : g.chipH, now)).setScale(1 / BAKE).setVisible(true);
    fitText(chip.label, chip.name, this.labelRoom(now));
    chip.fittedNow = now;
    chip.label.setPosition(0, -t.space[1] / 2);
  }

  /** A free chip: one that shows nothing, else one still on its way out (the first in the pool; it is taken over mid-exit). */
  private take(): Chip {
    const free = this.pool.find(c => c.uid === null && !c.box.visible) ?? this.pool.find(c => c.uid === null);
    if (free) return free;
    throw new Error('order strip: no free chip'); // the pool holds room + 2: unreachable
  }

  /** The chip leaves left and fades (`order` staggers several; -1 hides it at once). */
  private leave(chip: Chip, order: number): void {
    const t = this.theme, m = t.motion;
    chip.uid = null;
    this.scene.tweens.killTweensOf(chip.box);
    if (order < 0) {
      chip.box.setVisible(false);
      return;
    }
    this.scene.tweens.add({
      targets: chip.box, x: chip.box.x - (this.geo.chipW + t.space[2]), alpha: 0,
      duration: this.ms(m.panelOut.ms), ease: m.panelOut.ease, delay: this.ms(order * m.staggerTight.ms),
      onComplete: () => { if (chip.uid === null) chip.box.setVisible(false); },
    });
  }

  private bottom(): number {
    return this.geo.y + this.geo.h;
  }

  /** The left edge of slot `i`: the head slot is wider. */
  private leftX(i: number): number {
    const g = this.geo, gap = this.theme.space[2];
    return i === 0 ? g.x : g.x + g.nowW + gap + (i - 1) * (g.chipW + gap);
  }

  private centerX(i: number): number {
    return this.leftX(i) + (i === 0 ? this.geo.nowW : this.geo.chipW) / 2;
  }
}
