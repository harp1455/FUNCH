// LearnBoard: a character's skills and traits on the party screen (docs/ui/ui-direction.md §3.6;
// spec 2026-12-22-battle-break §5, §9). Two rows of cells: his skills, the ones levels teach after
// the ones he starts with, then his ultimate and his traits. A cell shows its kind's mark (the
// attack type; a shield or a cross; a diamond for a trait, a crown for the ultimate), its name, the
// 열기 it costs or gains and what it does. One he has yet to learn is hatched, its words dim, and
// says when he learns it — nothing is hidden (§3.12).
import type * as Phaser from 'phaser';
import { effectLine, learnList, learnText } from '../core/growth';
import { skillEffect } from '../core/labels';
import type { Progress } from '../core/progress';
import type { Tuning } from '../core/tuning';
import type { AttackType, ContentPack, SkillDef } from '../core/types';
import { drawFlame, drawTypeMark, typeColor } from '../ui/battleMarks';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { drawDiamond, drawHatch, drawIcon, drawLock, type LineIcon } from '../ui/marks';
import { insetPolygon, tagPoints } from '../ui/shapes';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** What a cell's mark plate shows. */
type Mark = { type: AttackType } | { icon: LineIcon } | { trait: true };

/** One cell: its name and effect, its mark, the 열기 (skills), and when it is learned (null: it is). */
type LearnCell = { id: string; name: string; text: string; mark: Mark; hue: string; heat: number; at: string | null };

/** The mark plate, and a flame's size and pitch at a cell's top right. */
const MARK = 40, FLAME = { size: 20, pitch: 18 } as const;

/** The board's cells for `char` as the save has him: skills first, then the ultimate and the traits. */
function cellsOf(theme: Theme, char: string, p: Progress, pack: ContentPack, tuning: Tuning): { skills: LearnCell[]; rest: LearnCell[] } {
  const col = theme.colors, def = pack.characters[char], all = learnList(char, p, pack, tuning);
  const skill = (s: SkillDef, at: string | null, ult = false): LearnCell => ({
    id: s.id, name: s.name, text: skillEffect(s), heat: s.heat ?? 0, at,
    mark: ult ? { icon: 'crown' } : s.type ? { type: s.type } : { icon: s.kind === 'heal' ? 'cross' : 'shield' },
    hue: ult ? col.gold : s.type ? typeColor(theme, s.type) : s.kind === 'heal' ? col.accent2 : col.textDim,
  });
  const taught = all.filter(l => l.kind === 'skill').map(l => skill(pack.skills[l.id], l.learned ? null : learnText(l.at)));
  const traits = all.filter(l => l.kind === 'trait')
    .map((l): LearnCell => ({ id: l.id, name: l.name, text: effectLine(l.text), heat: 0, at: l.learned ? null : learnText(l.at), mark: { trait: true }, hue: col.gold }));
  const ult = def.ultimate ? pack.skills[def.ultimate] : undefined;
  return { skills: [...def.skills.map(id => skill(pack.skills[id], null)), ...taught], rest: [...(ult ? [skill(ult, null, true)] : []), ...traits] };
}

/** The board inside `rect` (the panel's own coordinates); show() fills it. */
export class LearnBoard {
  /** Everything the board draws: the panel holds it, and the tab shows or hides it. */
  readonly box: Phaser.GameObjects.Container;
  private shown: { id: string; learned: boolean }[] = [];

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, private readonly rect: Rect) {
    this.box = scene.add.container(0, 0);
  }

  /** What the board shows, in order: each thing's id and whether he has learned it (for the checks). */
  view(): { id: string; learned: boolean }[] {
    return this.shown;
  }

  /** Fills the board for `char` as `p` has him. */
  show(char: string, p: Progress, pack: ContentPack, tuning: Tuning): void {
    this.box.removeAll(true);
    const { skills, rest } = cellsOf(this.theme, char, p, pack, tuning), r = this.rect, gap = this.theme.space[3];
    this.shown = [...skills, ...rest].map(c => ({ id: c.id, learned: c.at === null }));
    const cols = Math.max(4, skills.length, rest.length), w = (r.w - (cols - 1) * gap) / cols, h = (r.h - gap) / 2;
    [skills, rest].forEach((row, y) => row.forEach((c, x) => this.cell(c, { x: r.x + x * (w + gap), y: r.y + y * (h + gap), w, h })));
  }

  private cell(c: LearnCell, r: Rect): void {
    const s = this.scene, t = this.theme, col = t.colors, sp = t.space, learned = c.at === null;
    const g = s.add.graphics();
    const outer = tagPoints(r.w, r.h, sp[3]).map(p => ({ x: p.x + r.x, y: p.y + r.y })), hue = learned ? c.hue : col.panelEdge;
    g.fillStyle(hexToInt(mix(col.panelEdge, hue, learned ? 0.4 : 0))).fillPoints(vecs(outer), true);
    g.fillStyle(hexToInt(learned ? mix(col.panel, hue, 0.12) : mix(col.panel, col.bg, 0.55))).fillPoints(vecs(insetPolygon(outer, t.shape.edge)), true);
    if (!learned) drawHatch(g, t, r, sp[3]);
    // The mark's plate: solid in the kind's colour once learned, a lock until then.
    const mx = r.x + sp[3] + MARK / 2, my = r.y + sp[3] + MARK / 2;
    g.fillStyle(hexToInt(hue), learned ? 1 : 0.55).fillPoints(vecs(tagPoints(MARK, MARK, sp[2]).map(p => ({ x: p.x + mx - MARK / 2, y: p.y + my - MARK / 2 }))), true);
    if (!learned) drawLock(g, t, mx - 11, my - 12, 22, col.text);
    else if ('type' in c.mark) drawTypeMark(g, c.mark.type, mx, my, 26, col.bg);
    else if ('icon' in c.mark) drawIcon(g, t, c.mark.icon, mx, my, 24, col.bg);
    else drawDiamond(g, t, mx, my, 10, col.bg, true);
    const parts: Phaser.GameObjects.GameObject[] = [g];
    let right = r.x + r.w - sp[3];
    if (c.at !== null) {
      const at = addText(s, t, 'caption', c.at, col.gold).setOrigin(1, 0.5).setPosition(right, my);
      parts.push(at);
      right -= at.width + sp[2];
    } else if (c.heat !== 0) {
      const n = Math.abs(c.heat), x = right - FLAME.size / 2;
      for (let i = 0; i < n; i++) drawFlame(g, x - i * FLAME.pitch, my, FLAME.size, c.heat < 0 ? col.accent : col.gold);
      right = x - (n - 1) * FLAME.pitch - FLAME.size / 2 - sp[2];
      if (c.heat > 0) {
        g.fillStyle(hexToInt(col.gold)).fillRect(right - 10, my - 1.5, 12, 3).fillRect(right - 5.5, my - 6, 3, 12);
        right -= 16;
      }
    }
    const nameX = mx + MARK / 2 + sp[3], name = addText(s, t, 'labelSmall', '', learned ? col.text : col.textDim).setOrigin(0, 0.5).setPosition(nameX, my);
    fitText(name, c.name, { w: right - nameX, h: MARK });
    const text = addText(s, t, 'caption', '', learned ? mix(col.text, col.textDim, 0.3) : col.textDim, { wrapWidth: r.w - 2 * sp[3] })
      .setPosition(r.x + sp[3], my + MARK / 2 + 6).setText(c.text);
    this.box.add([...parts, name, text]);
  }
}
