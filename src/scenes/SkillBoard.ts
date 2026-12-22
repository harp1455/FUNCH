// SkillBoard: the battle's skill cells (docs/ui/ui-direction.md §3.8 스킬 판; spec 2026-12-22-battle-
// break §9), the screen's real main action. Each cell is a tag-shaped face with a slanted band in
// its attack type's colour (강타 ember, 연타 brass, 제압 verdigris; a guard or a heal has its line
// icon), the 열기 it costs or gains as flames, its name and two lines of what it does. "약점" lights
// over a cell that would strike a weakness now. The armed cell is lifted with a gold edge. A cell on
// cooldown shows the turns left; one the team has too little 열기 for is dim with its flames red; one
// not learned yet is hatched and says when it will be. Cells swap, dim and pulse in motion.
import * as Phaser from 'phaser';
import { skillEffect } from '../core/labels';
import type { SkillDef } from '../core/types';
import { drawFlame, drawTypeMark, typeColor } from '../ui/battleMarks';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { drawHatch, drawIcon, drawLock } from '../ui/marks';
import { insetPolygon, slantOffset, tagPoints } from '../ui/shapes';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { sameView } from './battleRhythm';

/**
 * One cell as shown: its skill, turns of cooldown left, whether it takes taps / is armed, whether it
 * would strike a weakness now, and whether only the 열기 is short. A cell with `locked` shows a
 * skill he has yet to learn, and when.
 */
export type SkillCellView = { skill: SkillDef; cooldown: number; enabled: boolean; armed: boolean; weak?: boolean; short?: boolean; locked?: string };

/**
 * How the board moves in the battle (§3.8, battle feel findings C2/C6): `pace` turns a motion time
 * into the battle's speed; cells drop `outPx` going out and rise `inPx` coming in; usable cells
 * pulse to `pulseScale` while the player's turn waits; `rested` is called when a cell's move ends
 * (the battle publishes its state for the checks then).
 */
export type BoardMotion = { pace: (ms: number) => number; outPx: number; inPx: number; pulseScale: number; rested?: () => void };

/** How far (world px) the armed cell is lifted. */
const LIFT = 10;
/** The type mark's box at a cell's top left, and a flame's size and pitch at its top right. */
const MARK = 52, FLAME = { size: 26, pitch: 24 } as const;

type Cell = {
  box: Phaser.GameObjects.Container; face: Phaser.GameObjects.Container; g: Phaser.GameObjects.Graphics; name: Phaser.GameObjects.Text;
  effect: Phaser.GameObjects.Text; cd: Phaser.GameObjects.Text; tag: Phaser.GameObjects.Container; rect: Rect; view: SkillCellView | null; drawn: SkillCellView | null | undefined;
  swapping: boolean; pulse: Phaser.Tweens.Tween | null; fade: Phaser.Tweens.Tween | null;
};

/** The skill board at `rect` (world px) with `cells` cells across it. */
export class SkillBoard {
  private readonly cells: Cell[] = [];
  private readonly cellW: number;

  /** Makes the board; `onTap` gets the tapped skill's id (only for cells that take taps). */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, rect: Rect, count: number, onTap: (id: string) => void, private readonly motion: BoardMotion | null = null, depth = 0) {
    const t = theme, sp = t.space, gap = sp[4];
    this.cellW = (rect.w - (count - 1) * gap) / count;
    for (let i = 0; i < count; i++) {
      const r = { x: rect.x + i * (this.cellW + gap), y: rect.y, w: this.cellW, h: rect.h };
      const box = scene.add.container(r.x + r.w / 2, r.y + r.h / 2).setDepth(depth);
      const g = scene.add.graphics();
      const left = -r.w / 2 + sp[4];
      const name = addText(scene, t, 'labelSmall', '', t.colors.text).setPosition(left, -r.h / 2 + 88).setOrigin(0, 0.5);
      const effect = addText(scene, t, 'caption', '', t.colors.text, { wrapWidth: r.w - 2 * sp[4] }).setPosition(left, -r.h / 2 + 112).setOrigin(0, 0);
      const cd = addText(scene, t, 'numberLarge', '', t.colors.text).setOrigin(1, 0).setPosition(r.w / 2 - sp[4], -r.h / 2 + sp[2]);
      const word = addText(scene, t, 'caption', '약점', t.colors.bg).setOrigin(0.5), tw = word.width + 2 * sp[3], lean = slantOffset(32, t.shape.slantDeg);
      const plate = scene.add.graphics().fillStyle(hexToInt(t.colors.gold)).fillPoints(vecs([{ x: -tw / 2 + lean, y: -16 }, { x: tw / 2 + lean, y: -16 }, { x: tw / 2, y: 16 }, { x: -tw / 2, y: 16 }]), true);
      const tag = scene.add.container(left + MARK + sp[3] + tw / 2, -r.h / 2 + sp[4] + 10, [plate, word]).setVisible(false);
      // The face moves (swap, dim, pulse); the box takes the press; the hit zone stays put.
      const face = scene.add.container(0, 0, [g, name, effect, cd, tag]);
      const hit = scene.add.zone(0, 0, r.w, r.h).setInteractive({ useHandCursor: true });
      const cell: Cell = { box, face, g, name, effect, cd, tag, rect: r, view: null, drawn: undefined, swapping: false, pulse: null, fade: null };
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
   * Every cell's world rect, skill id (null when unused or not learned), whether it takes taps, how
   * far its face is off its resting place now (`faceY`, px; 0 once a swap or fade has ended), and
   * whether it pulses the "your turn" cue (`pulsing`).
   */
  targets(): { id: string | null; rect: Rect; enabled: boolean; faceY: number; pulsing: boolean }[] {
    return this.cells.map(c => ({
      id: c.view && c.view.locked === undefined ? c.view.skill.id : null, rect: { ...c.rect }, enabled: c.view?.enabled ?? false,
      faceY: c.face.y - this.restY(c.view), pulsing: c.pulse !== null,
    }));
  }

  /**
   * Shows the acting member's skills in order (cells past them are hatched); what a cell takes
   * (its view, so its taps) changes at once. With `animate` (and a BoardMotion) a cell whose skill
   * changes swaps — out over motion boardOut, in over panelIn, staggerTight apart; a cell that only
   * dims, brightens or is armed moves over dim (rising the rest of the way if that cuts its swap-in
   * short). With `waiting` (the player's turn waits) the usable cells that are not armed pulse
   * (turnPulse). A cell whose view is unchanged is not redrawn.
   */
  show(views: readonly SkillCellView[], animate = false, waiting = false): void {
    const t = this.theme, m = t.motion, mo = animate ? this.motion : null;
    let order = 0;
    this.cells.forEach((c, i) => {
      const v = views[i] ?? null;
      c.view = v;
      this.pulse(c, waiting && v?.enabled === true && !v.armed && v.weak === true);
      if (c.swapping) return; // the swap draws the latest view when it comes back in
      if (c.drawn !== undefined && sameView(flat(c.drawn), flat(v))) return;
      const swap = c.drawn === undefined || (c.drawn?.skill.id ?? null) !== (v?.skill.id ?? null);
      if (!mo || c.drawn === undefined) {
        this.draw(c);
        this.stopFade(c);
        c.face.setY(this.restY(v)).setAlpha(this.alphaOf(v));
        return;
      }
      if (!swap) {
        // A dim that cuts a swap-in short takes the face the rest of the way up with it.
        this.draw(c);
        this.fadeTo(c, { y: this.restY(v), alpha: this.alphaOf(v) }, mo.pace(m.dim.ms), m.dim.ease, 0);
        return;
      }
      const delay = mo.pace(order++ * m.staggerTight.ms);
      c.swapping = true;
      this.fadeTo(c, { y: mo.outPx, alpha: 0 }, mo.pace(m.boardOut.ms), m.boardOut.ease, delay, () => {
        c.swapping = false;
        this.draw(c);
        c.face.setY(mo.inPx);
        this.fadeTo(c, { y: this.restY(c.view), alpha: this.alphaOf(c.view) }, mo.pace(m.panelIn.ms), m.panelIn.ease, 0);
      });
    });
  }

  private restY(v: SkillCellView | null): number {
    return v?.armed ? -LIFT : 0;
  }

  private alphaOf(v: SkillCellView | null): number {
    return !v || v.enabled || v.armed ? 1 : v.locked !== undefined ? 0.7 : this.theme.shape.disabledAlpha;
  }

  /** One y / alpha move of a cell's face (the last one wins; it ends exactly on the cell's latest look). */
  private fadeTo(c: Cell, to: { y: number; alpha: number }, ms: number, ease: string, delay: number, done?: () => void): void {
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

  /** The cue on a cell that would strike a weakness: its face breathes to BoardMotion pulseScale and back. */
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
    const t = this.theme, col = t.colors, sh = t.shape, sp = t.space, v = c.view, w = c.rect.w, h = c.rect.h, g = c.g;
    const before = c.drawn;
    c.drawn = v;
    const outer = tagPoints(w, h, sh.tagCut).map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
    const hue = !v || v.locked !== undefined ? col.panelEdge : v.skill.type ? typeColor(t, v.skill.type) : v.skill.kind === 'heal' ? col.accent2 : col.textDim;
    g.clear();
    if (v?.armed) g.fillStyle(hexToInt(col.gold), 0.3).fillPoints(vecs(insetPolygon(outer, -7)), true);
    g.fillStyle(hexToInt(v?.armed ? col.gold : v ? mix(col.panelEdge, hue, 0.45) : col.panelEdge), v ? 1 : sh.disabledAlpha).fillPoints(vecs(outer), true);
    const face = insetPolygon(outer, v?.armed ? 2 * sh.edge : sh.edge);
    g.fillStyle(hexToInt(v ? mix(col.panel, hue, v.armed ? 0.24 : 0.1) : col.bg), v ? 1 : 0.8).fillPoints(vecs(face), true);
    if (!v || v.locked !== undefined) drawHatch(g, t, { x: -w / 2, y: -h / 2, w, h }, sp[3]);
    c.tag.setVisible(v?.weak === true && v.cooldown === 0 && !v.short);
    c.cd.setText(v && v.cooldown > 0 ? String(v.cooldown) : '');
    if (!v) {
      c.name.setText('');
      c.effect.setText('');
      return;
    }
    // The type's slanted band with its mark.
    const top = -h / 2 + 2, left = -w / 2 + 2, lean = slantOffset(MARK, sh.slantDeg);
    g.fillStyle(hexToInt(hue), v.locked === undefined ? 1 : 0.4).fillPoints(vecs([
      { x: left + sh.tagCut, y: top }, { x: left + sp[4] + MARK + lean, y: top }, { x: left + sp[4] + MARK, y: top + MARK }, { x: left, y: top + MARK }, { x: left, y: top + sh.tagCut },
    ]), true);
    const mx = left + (sp[4] + MARK) / 2 + 3, my = top + MARK / 2;
    if (v.locked !== undefined) drawLock(g, t, mx - 13, my - 14, 26, col.text);
    else if (v.skill.type) drawTypeMark(g, v.skill.type, mx, my, 32, col.bg);
    else drawIcon(g, t, v.skill.kind === 'heal' ? 'cross' : 'shield', mx, my, 32, col.bg);
    // The 열기: what it costs as lit flames, what it gains as a plus and flames.
    const heat = v.skill.heat ?? 0, n = Math.abs(heat), fx = w / 2 - sp[4] - FLAME.size / 2;
    if (v.locked === undefined && v.cooldown === 0) {
      for (let i = 0; i < n; i++) drawFlame(g, fx - i * FLAME.pitch, -h / 2 + 30, FLAME.size, heat < 0 ? (v.short ? col.danger : col.accent) : col.gold);
      if (heat > 0) {
        const px = fx - n * FLAME.pitch;
        g.fillStyle(hexToInt(col.gold)).fillRect(px - 8, -h / 2 + 28, 16, 4).fillRect(px - 2, -h / 2 + 22, 4, 16);
      }
    }
    if (before?.skill.id === v.skill.id && before.locked === v.locked) return;
    fitText(c.name, v.skill.name, { w: w - 2 * sp[4], h: 34 });
    c.effect.setText(v.locked ?? skillEffect(v.skill)).setColor(v.locked === undefined ? mix(col.text, col.textDim, 0.35) : col.textDim);
  }
}

/** A cell's view as plain values, for the unchanged-view check. */
function flat(v: SkillCellView | null): Record<string, unknown> | null {
  return v && { id: v.skill.id, cooldown: v.cooldown, enabled: v.enabled, armed: v.armed, weak: v.weak === true, short: v.short === true, locked: v.locked ?? null };
}
