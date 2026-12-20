// SkillBoard: the battle's skill panel (docs/ui/ui-direction.md §3.8 스킬 판), the screen's real
// main action — a tap acts at once, so it is not the Primary blade. Three 232×168 cells, each a
// Tag-shaped face with the skill's line icon (sword / cross / shield, by kind), its name and its
// effect ("적 1명 · 피해"). A skill on cooldown is dimmed with the turns left in big numbers at the
// top right; a skill waiting for its target has the gold edge. Unused cells are hatched.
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

const ICON_OF: Record<SkillDef['kind'], LineIcon> = { damage: 'sword', heal: 'cross', guard: 'shield' };

/** The skill board at `rect` (world px) with `cells` cells across it. */
export class SkillBoard {
  private readonly cells: {
    box: Phaser.GameObjects.Container; g: Phaser.GameObjects.Graphics; name: Phaser.GameObjects.Text;
    effect: Phaser.GameObjects.Text; cd: Phaser.GameObjects.Text; rect: Rect; view: SkillCellView | null; drawn: boolean;
  }[] = [];
  private readonly cellW: number;

  /** Makes the board; `onTap` gets the tapped skill's id (only for cells that take taps). */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, rect: Rect, count: number, onTap: (id: string) => void) {
    const t = theme, sp = t.space, gap = sp[5];
    this.cellW = (rect.w - (count - 1) * gap) / count;
    for (let i = 0; i < count; i++) {
      const r = { x: rect.x + i * (this.cellW + gap), y: rect.y, w: this.cellW, h: rect.h };
      const box = scene.add.container(r.x + r.w / 2, r.y + r.h / 2);
      const g = scene.add.graphics();
      const name = addText(scene, t, 'labelSmall', '', t.colors.text).setPosition(-r.w / 2 + sp[4], r.h / 2 - sp[4] - t.text.caption.size * t.text.caption.lineHeight - sp[1]).setOrigin(0, 1);
      const effect = addText(scene, t, 'caption', '', t.colors.textDim).setPosition(-r.w / 2 + sp[4], r.h / 2 - sp[4]).setOrigin(0, 1);
      const cd = addText(scene, t, 'numberLarge', '', t.colors.text).setOrigin(1, 0).setPosition(r.w / 2 - sp[4], -r.h / 2 + sp[3]);
      const hit = scene.add.zone(0, 0, r.w, r.h).setInteractive({ useHandCursor: true });
      const cell = { box, g, name, effect, cd, rect: r, view: null as SkillCellView | null, drawn: false };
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
      box.add([g, name, effect, cd, hit]);
      this.cells.push(cell);
    }
    this.show([]);
  }

  /** Every cell's world rect, skill id (null when unused) and whether it takes taps. */
  targets(): { id: string | null; rect: Rect; enabled: boolean }[] {
    return this.cells.map(c => ({ id: c.view?.skill.id ?? null, rect: { ...c.rect }, enabled: c.view?.enabled ?? false }));
  }

  /** Shows the acting member's skills in order (cells past them are hatched). A cell whose view is unchanged is not redrawn. */
  show(views: readonly SkillCellView[]): void {
    const t = this.theme, col = t.colors, sh = t.shape, sp = t.space;
    const flat = (v: SkillCellView | null): Record<string, unknown> | null =>
      v && { id: v.skill.id, cooldown: v.cooldown, enabled: v.enabled, armed: v.armed };
    this.cells.forEach((c, i) => {
      const v = views[i] ?? null, w = c.rect.w, h = c.rect.h;
      const same = c.drawn && sameView(flat(c.view), flat(v));
      c.view = v;
      if (same) return;
      c.drawn = true;
      const outer = tagPoints(w, h, sh.tagCut).map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
      c.g.clear();
      c.g.fillStyle(hexToInt(v?.armed ? col.gold : col.panelEdge), v ? 1 : sh.disabledAlpha).fillPoints(vecs(outer), true);
      c.g.fillStyle(hexToInt(v ? col.panel : col.bg)).fillPoints(vecs(insetPolygon(outer, sh.edge)), true);
      if (!v) {
        drawHatch(c.g, t, { x: -w / 2, y: -h / 2, w, h }, sp[3]);
        c.name.setText('');
        c.effect.setText('');
        c.cd.setText('');
        c.box.setAlpha(1);
        return;
      }
      const ink = v.skill.kind === 'heal' ? col.accent2 : col.text;
      const icon = sp[8];
      drawIcon(c.g, t, ICON_OF[v.skill.kind], -w / 2 + sp[4] + icon / 2, -h / 2 + sp[4] + icon / 2, icon * 0.75, ink);
      c.name.setText(v.skill.name);
      c.effect.setText(skillEffect(v.skill));
      c.cd.setText(v.cooldown > 0 ? String(v.cooldown) : '');
      c.box.setAlpha(v.enabled || v.armed ? 1 : sh.disabledAlpha);
    });
  }
}
