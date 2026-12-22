// SkillBoard: the battle's skill panel (docs/ui/ui-direction.md §3.8 스킬 판), the screen's real
// main action — a tap acts at once, so it is not the Primary blade. Three 232×168 cells, each a
// Tag-shaped face with the skill's line icon (sword / cross / shield, by kind), its name and its
// effect ("적 1명 · 피해"). A skill on cooldown is dimmed with the turns left in big numbers at the
// top right; a skill waiting for its target has the gold edge. Unused cells are hatched. In the
// battle the cells swap, dim and pulse in motion (show(views, true) with a BoardMotion).
import * as Phaser from 'phaser';
import { skillEffect } from '../core/labels';
import type { SkillDef } from '../core/types';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { drawHatch, drawIcon, type LineIcon } from '../ui/marks';
import { insetPolygon, tagPoints } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { sameView } from './battleRhythm';

/** One cell as shown: its skill, turns of cooldown left, and whether it takes taps / is armed. */
export type SkillCellView = { skill: SkillDef; cooldown: number; enabled: boolean; armed: boolean };

/**
 * How the board moves in the battle (§3.8, battle feel findings C2/C6): `pace` turns a motion time
 * into the battle's speed; cells drop `outPx` going out and rise `inPx` coming in; usable cells
 * pulse to `pulseScale` while the player's turn waits; `rested` is called when a cell's move ends
 * (the battle publishes its state for the checks then).
 */
export type BoardMotion = { pace: (ms: number) => number; outPx: number; inPx: number; pulseScale: number; rested?: () => void };

const ICON_OF: Record<SkillDef['kind'], LineIcon> = { damage: 'sword', heal: 'cross', guard: 'shield', charge: 'sword' };

type Cell = {
  box: Phaser.GameObjects.Container; face: Phaser.GameObjects.Container; g: Phaser.GameObjects.Graphics; name: Phaser.GameObjects.Text;
  effect: Phaser.GameObjects.Text; cd: Phaser.GameObjects.Text; rect: Rect; view: SkillCellView | null; drawn: SkillCellView | null | undefined;
  swapping: boolean; pulse: Phaser.Tweens.Tween | null; fade: Phaser.Tweens.Tween | null;
};

/** The skill board at `rect` (world px) with `cells` cells across it. */
export class SkillBoard {
  private readonly cells: Cell[] = [];
  private readonly cellW: number;

  /** Makes the board; `onTap` gets the tapped skill's id (only for cells that take taps). */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, rect: Rect, count: number, onTap: (id: string) => void, private readonly motion: BoardMotion | null = null) {
    const t = theme, sp = t.space, gap = sp[5];
    this.cellW = (rect.w - (count - 1) * gap) / count;
    for (let i = 0; i < count; i++) {
      const r = { x: rect.x + i * (this.cellW + gap), y: rect.y, w: this.cellW, h: rect.h };
      const box = scene.add.container(r.x + r.w / 2, r.y + r.h / 2);
      const g = scene.add.graphics();
      const name = addText(scene, t, 'labelSmall', '', t.colors.text).setPosition(-r.w / 2 + sp[4], r.h / 2 - sp[4] - t.text.caption.size * t.text.caption.lineHeight - sp[1]).setOrigin(0, 1);
      const effect = addText(scene, t, 'caption', '', t.colors.textDim).setPosition(-r.w / 2 + sp[4], r.h / 2 - sp[4]).setOrigin(0, 1);
      const cd = addText(scene, t, 'numberLarge', '', t.colors.text).setOrigin(1, 0).setPosition(r.w / 2 - sp[4], -r.h / 2 + sp[3]);
      // The face moves (swap, dim, pulse); the box takes the press; the hit zone stays put.
      const face = scene.add.container(0, 0, [g, name, effect, cd]);
      const hit = scene.add.zone(0, 0, r.w, r.h).setInteractive({ useHandCursor: true });
      const cell: Cell = { box, face, g, name, effect, cd, rect: r, view: null, drawn: undefined, swapping: false, pulse: null, fade: null };
      const press = (scale: number, m: { ms: number; ease: string }): void => {
        scene.tweens.killTweensOf(box);
        scene.tweens.add({ targets: box, scale, duration: m.ms, ease: m.ease });
      };
      hit.on('pointerdown', () => { if (cell.view?.enabled) press(t.shape.pressScale, t.motion.tapDown); });
      hit.on('pointerout', () => press(1, t.motion.tapUp));
      hit.on('pointerup', () => {
        press(1, t.motion.tapUp);
        if (cell.view?.enabled) onTap(cell.view.skill.id);
      });
      box.add([face, hit]);
      this.cells.push(cell);
    }
    this.show([]);
  }

  /**
   * Every cell's world rect, skill id (null when unused), whether it takes taps, how far its face
   * is off its resting place now (`faceY`, px; 0 once a swap or fade has ended), and whether it
   * pulses the "your turn" cue (`pulsing`).
   */
  targets(): { id: string | null; rect: Rect; enabled: boolean; faceY: number; pulsing: boolean }[] {
    return this.cells.map(c => ({ id: c.view?.skill.id ?? null, rect: { ...c.rect }, enabled: c.view?.enabled ?? false, faceY: c.face.y, pulsing: c.pulse !== null }));
  }

  /**
   * Shows the acting member's skills in order (cells past them are hatched); what a cell takes
   * (its view, so its taps) changes at once. With `animate` (and a BoardMotion) a cell whose skill
   * changes swaps — out over motion boardOut, in over panelIn, staggerTight apart; a cell that only
   * dims or brightens fades over dim (rising the rest of the way if that cuts its swap-in short).
   * With `waiting` (the player's turn waits and nothing is armed, a cell or the ultimate) the
   * usable cells pulse (turnPulse). A cell whose view is unchanged is not redrawn.
   */
  show(views: readonly SkillCellView[], animate = false, waiting = false): void {
    const t = this.theme, m = t.motion, mo = animate ? this.motion : null;
    let order = 0;
    this.cells.forEach((c, i) => {
      const v = views[i] ?? null;
      c.view = v;
      this.pulse(c, waiting && v?.enabled === true);
      if (c.swapping) return; // the swap draws the latest view when it comes back in
      if (c.drawn !== undefined && sameView(flat(c.drawn), flat(v))) return;
      const swap = c.drawn === undefined || (c.drawn?.skill.id ?? null) !== (v?.skill.id ?? null);
      if (!mo || c.drawn === undefined) {
        this.draw(c);
        this.stopFade(c);
        c.face.setY(0).setAlpha(this.alphaOf(v));
        return;
      }
      if (!swap) {
        // A dim that cuts a swap-in short takes the face the rest of the way up with it.
        this.draw(c);
        this.fadeTo(c, { y: 0, alpha: this.alphaOf(v) }, mo.pace(m.dim.ms), m.dim.ease, 0);
        return;
      }
      const delay = mo.pace(order++ * m.staggerTight.ms);
      c.swapping = true;
      this.fadeTo(c, { y: mo.outPx, alpha: 0 }, mo.pace(m.boardOut.ms), m.boardOut.ease, delay, () => {
        c.swapping = false;
        this.draw(c);
        c.face.setY(mo.inPx);
        this.fadeTo(c, { y: 0, alpha: this.alphaOf(c.view) }, mo.pace(m.panelIn.ms), m.panelIn.ease, 0);
      });
    });
  }

  private alphaOf(v: SkillCellView | null): number {
    return !v || v.enabled || v.armed ? 1 : this.theme.shape.disabledAlpha;
  }

  /** One y / alpha move of a cell's face (the last one wins; it ends exactly on the cell's latest look). */
  private fadeTo(c: Cell, to: { y?: number; alpha: number }, ms: number, ease: string, delay: number, done?: () => void): void {
    this.stopFade(c);
    c.fade = this.scene.tweens.add({
      targets: c.face, ...to, duration: Math.max(1, ms), ease, delay,
      onComplete: () => {
        c.fade = null;
        if (done) return done();
        c.face.setAlpha(this.alphaOf(c.view));
        this.motion?.rested?.();
      },
    });
  }

  private stopFade(c: Cell): void {
    c.fade?.remove();
    c.fade = null;
  }

  /** The "your turn" cue: a usable cell's face breathes to BoardMotion pulseScale and back. */
  private pulse(c: Cell, on: boolean): void {
    if (on === (c.pulse !== null) || (on && !this.motion)) return;
    c.pulse?.remove();
    c.pulse = null;
    c.face.setScale(1);
    if (!on || !this.motion) return;
    const m = this.theme.motion.turnPulse;
    c.pulse = this.scene.tweens.add({ targets: c.face, scale: this.motion.pulseScale, duration: m.ms, ease: m.ease, yoyo: true, repeat: -1 });
  }

  /** Draws a cell's face for its current view. */
  private draw(c: Cell): void {
    const t = this.theme, col = t.colors, sh = t.shape, sp = t.space, v = c.view, w = c.rect.w, h = c.rect.h;
    c.drawn = v;
    const outer = tagPoints(w, h, sh.tagCut).map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
    c.g.clear();
    c.g.fillStyle(hexToInt(v?.armed ? col.gold : col.panelEdge), v ? 1 : sh.disabledAlpha).fillPoints(vecs(outer), true);
    c.g.fillStyle(hexToInt(v ? col.panel : col.bg)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
    if (!v) {
      drawHatch(c.g, t, { x: -w / 2, y: -h / 2, w, h }, sp[3]);
      c.name.setText('');
      c.effect.setText('');
      c.cd.setText('');
      return;
    }
    const ink = v.skill.kind === 'heal' ? col.accent2 : col.text;
    const icon = sp[8];
    drawIcon(c.g, t, ICON_OF[v.skill.kind], -w / 2 + sp[4] + icon / 2, -h / 2 + sp[4] + icon / 2, icon * 0.75, ink);
    c.name.setText(v.skill.name);
    c.effect.setText(skillEffect(v.skill));
    c.cd.setText(v.cooldown > 0 ? String(v.cooldown) : '');
  }
}

/** A cell's view as plain values, for the unchanged-view check. */
function flat(v: SkillCellView | null): Record<string, unknown> | null {
  return v && { id: v.skill.id, cooldown: v.cooldown, enabled: v.enabled, armed: v.armed };
}
