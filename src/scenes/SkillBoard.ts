import * as Phaser from 'phaser';
import { bake, pictureOf } from '../ui/bake';
import { skillEffect } from '../core/labels';
import type { SkillDef } from '../core/types';
import { drawFlame, drawTypeMark } from '../ui/battleMarks';
import { hexToInt, mix } from '../ui/color';
import type { Rect } from '../ui/layout';
import { drawIcon, drawLock } from '../ui/marks';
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

type Cell = {
  box: Phaser.GameObjects.Container; face: Phaser.GameObjects.Container; g: Phaser.GameObjects.Graphics; name: Phaser.GameObjects.Text;
  effect: Phaser.GameObjects.Text; cd: Phaser.GameObjects.Text; tag: Phaser.GameObjects.Container; rect: Rect; view: SkillCellView | null; drawn: SkillCellView | null | undefined;
  symbol: Phaser.GameObjects.Image; heat: Phaser.GameObjects.Text; swapping: boolean; pulse: Phaser.Tweens.Tween | null; fade: Phaser.Tweens.Tween | null;
};

/** The skill board at `rect` (world px) with `cells` cells across it. */
export class SkillBoard {
  private readonly symbols = new Map<string, string>();
  private readonly cells: Cell[] = [];
  private readonly cellW: number;

  /** Makes the board; `onTap` gets the tapped skill's id (only for cells that take taps). */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, rect: Rect, count: number, onTap: (id: string) => void, private readonly motion: BoardMotion | null = null, depth = 0) {
    const t = theme, sp = t.space, gap = sp[4];
    const atlas = pictureOf(scene, 'skill_ink');
    const rows = [
      ['taeho_strike', 'taeho_hold', 'taeho_wall', 'taeho_backdraft'],
      ['ijun_strike', 'ijun_rush', 'ijun_hook', 'ijun_duck'],
      ['doyun_strike', 'doyun_tune', 'doyun_needle', 'doyun_all'],
      ['mujin_strike', 'mujin_beast', 'mujin_rend', 'mujin_howl'],
      ['giseok_strike', 'giseok_press', 'giseok_slam', 'giseok_anchor'],
    ];
    if (atlas) rows.forEach((row, j) => row.forEach((id, i) => {
      const tex = bake(scene, 'skill-' + id, 192, 192, c => {
        const w = atlas.w / 4, h = atlas.h / 5;
        c.drawImage(atlas.src, i * w + 2, j * h + 2, w - 4, h - 4, 0, 0, 192, 192);
        const data = c.getImageData(0, 0, 192, 192), d = data.data;
        for (let p = 0; p < d.length; p += 4) d[p + 3] = Math.min(255, Math.max(0, Math.max(d[p], d[p + 1], d[p + 2]) - 35) * 2);
        c.putImageData(data, 0, 0);
      }, 1);
      this.symbols.set(id, tex);
    }));
    this.cellW = (rect.w - (count - 1) * gap) / count;
    for (let i = 0; i < count; i++) {
      const r = { x: rect.x + i * (this.cellW + gap), y: rect.y, w: this.cellW, h: rect.h };
      const box = scene.add.container(r.x + r.w / 2, r.y + r.h / 2).setDepth(depth);
      const g = scene.add.graphics();
      const left = -r.w / 2 + sp[4];
      const name = addText(scene, t, 'cue', '', t.colors.paper).setPosition(left + 104, 10).setOrigin(0, 0.5);
      const effect = addText(scene, t, 'caption', '', t.colors.paper).setPosition(0, 60).setOrigin(0.5);
      const cd = addText(scene, t, 'labelSmall', '', t.colors.flare).setOrigin(1, 0.5).setPosition(r.w / 2 - sp[4], -52);
      const heat = addText(scene, t, 'cue', '', t.colors.paper).setOrigin(1, 0.5).setPosition(r.w / 2 - sp[4], -52);
      const word = addText(scene, t, 'caption', '약점', t.colors.flare).setOrigin(0, 0.5);
      const tag = scene.add.container(left + 104, -52, [word]).setVisible(false);
      const symbol = scene.add.image(left + 43, -12, 'skill_ink').setVisible(false);
      // The face moves (swap, dim, pulse); the box takes the press; the hit zone stays put.
      const face = scene.add.container(0, 0, [g, symbol, name, effect, cd, tag, heat]);
      const hit = scene.add.zone(0, 0, r.w, r.h).setInteractive({ useHandCursor: true });
      const cell: Cell = { box, face, g, symbol, heat, name, effect, cd, tag, rect: r, view: null, drawn: undefined, swapping: false, pulse: null, fade: null };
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
    const t = this.theme, col = t.colors, v = c.view, w = c.rect.w, h = c.rect.h, g = c.g;
    const before = c.drawn;
    c.drawn = v;
    const x = -w / 2, y = -h / 2;
    g.clear().fillStyle(hexToInt(v?.armed ? col.blue : col.ink)).fillRoundedRect(x, y, w, h, 10);
    g.lineStyle(v?.armed ? 4 : 2, hexToInt(v?.armed ? col.surge : col.paper), v?.armed ? 1 : 0.24).strokeRoundedRect(x, y, w, h, 10);
    if (v?.armed) g.fillStyle(hexToInt(col.surge)).fillRect(-48, -y - 5, 96, 6);
    c.tag.setVisible(v?.weak === true && v.cooldown === 0 && !v.short);
    c.cd.setText(v && v.cooldown > 0 ? '대기 ' + v.cooldown : '');
    c.heat.setText('');
    c.symbol.setVisible(false);
    if (!v) {
      c.name.setText('');
      c.effect.setText('');
      return;
    }
    const custom = 'skill_' + v.skill.id;
    const key = this.scene.textures.exists(custom) ? custom : this.symbols.get(v.skill.id);
    if (key) c.symbol.setTexture(key).setDisplaySize(100, 100).setVisible(true).setAlpha(v.locked ? 0.4 : 1);
    else if (v.skill.type) drawTypeMark(g, v.skill.type, x + 60, -12, 54, col.paper);
    else drawIcon(g, t, v.skill.kind === 'heal' ? 'cross' : 'shield', x + 60, -12, 54, col.paper);
    const heat = v.skill.heat ?? 0;
    if (v.locked) drawLock(g, t, -x - 44, -68, 26, col.paper);
    else if (v.cooldown === 0 && heat !== 0) {
      c.heat.setText((heat > 0 ? '+' : '−') + Math.abs(heat)).setColor(v.short ? col.shock : col.paper);
      drawFlame(g, -x - 74, -52, 26, v.short ? col.shock : col.flare);
    }
    if (before?.skill.id === v.skill.id && before.locked === v.locked) return;
    fitText(c.name, v.skill.name, { w: w - 130, h: 41 });
    fitText(c.effect, (v.locked ?? skillEffect(v.skill)).replace(/\n/g, ' '), { w: w - 20, h: 32 }, 0.62);
    c.effect.setColor(v.locked ? col.flare : mix(col.paper, col.ice, 0.2));
  }
}

/** A cell's view as plain values, for the unchanged-view check. */
function flat(v: SkillCellView | null): Record<string, unknown> | null {
  return v && { id: v.skill.id, cooldown: v.cooldown, enabled: v.enabled, armed: v.armed, weak: v.weak === true, short: v.short === true, locked: v.locked ?? null };
}
