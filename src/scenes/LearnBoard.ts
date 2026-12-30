// The party detail's 스킬 and 특성 boards (docs/ui/ui-direction.md §3.6): one list at a time, with
// the battle's skill symbols. 스킬: his starting skills, the one he learns, his ultimate. 특성: his
// traits (seven for 태호, 이준 and 무진 since 통합 할 일 15의 3). What he has not learned yet is dim
// and says when he learns it.
import type * as Phaser from 'phaser';
import { skillIcon } from '../ui/skillIcons';
import { effectLine, learnList, learnText } from '../core/growth';
import { skillEffect } from '../core/labels';
import type { Progress } from '../core/progress';
import type { Tuning } from '../core/tuning';
import type { AttackType, ContentPack, SkillDef } from '../core/types';
import { drawTypeMark, typeColor } from '../ui/battleMarks';
import { hexToInt } from '../ui/color';
import type { Rect } from '../ui/layout';
import { drawIcon, type LineIcon } from '../ui/marks';
import { addGlyph } from '../ui/statIcons';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** What a cell's mark plate shows. */
type Mark = { type: AttackType } | { icon: LineIcon } | { glyph: 'ultimate' | 'trait' };

/** One cell: its name and effect, its mark, the 열기 (skills), and when it is learned (null: it is). */
type LearnCell = { id: string; name: string; text: string; mark: Mark; hue: string; heat: number; at: string | null };


/** Which list the board shows: his skills and ultimate, or his traits. */
export type LearnPart = 'skills' | 'traits';

/** The board's cells for `char` as the save has him: his skills then his ultimate, and his traits. */
function cellsOf(theme: Theme, char: string, p: Progress, pack: ContentPack, tuning: Tuning): Record<LearnPart, LearnCell[]> {
  const col = theme.colors, def = pack.characters[char], all = learnList(char, p, pack, tuning);
  const skill = (s: SkillDef, at: string | null, ult = false): LearnCell => ({
    id: s.id, name: s.name, text: skillEffect(s), heat: s.heat ?? 0, at,
    mark: ult ? { glyph: 'ultimate' } : s.type ? { type: s.type } : { icon: s.kind === 'heal' ? 'cross' : 'shield' },
    hue: ult ? col.gold : s.type ? typeColor(theme, s.type) : s.kind === 'heal' ? col.accent2 : col.textDim,
  });
  const taught = all.filter(l => l.kind === 'skill').map(l => skill(pack.skills[l.id], l.learned ? null : learnText(l.at)));
  const traits = all.filter(l => l.kind === 'trait')
    .map((l): LearnCell => ({ id: l.id, name: l.name, text: effectLine(l.text), heat: 0, at: l.learned ? null : learnText(l.at), mark: { glyph: 'trait' }, hue: col.gold }));
  const ult = def.ultimate ? pack.skills[def.ultimate] : undefined;
  return { skills: [...def.skills.map(id => skill(pack.skills[id], null)), ...taught, ...(ult ? [skill(ult, null, true)] : [])], traits };
}

/** The board inside `rect` (the panel's own coordinates); show() fills it, setPart() picks the list. */
export class LearnBoard {
  /** Everything the board draws: the panel holds it, and the tab shows or hides it. */
  readonly box: Phaser.GameObjects.Container;
  private shown: { id: string; learned: boolean }[] = [];
  private cells: Record<LearnPart, LearnCell[]> = { skills: [], traits: [] };
  private part: LearnPart = 'skills';

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, private readonly rect: Rect) {
    this.box = scene.add.container(0, 0);
  }

  /** What the board holds, both lists in order (skills, ultimate, traits): each thing's id and whether he has learned it (for the checks). */
  view(): { id: string; learned: boolean }[] {
    return this.shown;
  }

  /** The list it draws now and the ids in it, in order (for the checks). */
  partView(): { part: LearnPart; ids: string[] } {
    return { part: this.part, ids: this.cells[this.part].map(c => c.id) };
  }

  /** Fills the board for `char` as `p` has him. */
  show(char: string, p: Progress, pack: ContentPack, tuning: Tuning): void {
    this.cells = cellsOf(this.theme, char, p, pack, tuning);
    this.shown = [...this.cells.skills, ...this.cells.traits].map(c => ({ id: c.id, learned: c.at === null }));
    this.draw();
  }

  /** Shows `part`'s list. */
  setPart(part: LearnPart): void {
    if (part === this.part) return;
    this.part = part;
    this.draw();
  }

  private draw(): void {
    this.box.removeAll(true);
    const r = this.rect, rows = this.cells[this.part], height = Math.min(86, r.h / Math.max(1, rows.length));
    rows.forEach((c, i) => this.cell(c, { x: r.x, y: r.y + i * height, w: r.w, h: height }, skillIcon(this.scene, c.id)));
  }

  private cell(c: LearnCell, r: Rect, icon: string | null): void {
    const s = this.scene, t = this.theme, col = t.colors, learned = c.at === null;
    const g = s.add.graphics(), mx = r.x + 41, my = r.y + r.h / 2, size = Math.min(72, r.h - 6);
    g.fillStyle(hexToInt(col.panelEdge), 0.56).fillRect(r.x, r.y + r.h - 1, r.w, 1);
    this.box.add(g);
    if (icon) this.box.add(s.add.image(mx, my, icon).setDisplaySize(size, size).setAlpha(learned ? 1 : 0.48));
    else if ('type' in c.mark) drawTypeMark(g, c.mark.type, mx, my, 36, col.paper);
    else if ('icon' in c.mark) drawIcon(g, t, c.mark.icon, mx, my, 36, col.flare);
    else this.box.add(addGlyph(s, t, c.mark.glyph, mx, my, 26, col.flare, 48).setAlpha(learned ? 1 : 0.48));
    const state = c.at ?? (c.heat ? '열기 ' + (c.heat > 0 ? '+' : '') + c.heat : '');
    const name = addText(s, t, 'labelSmall', '', learned ? col.paper : col.textDim).setOrigin(0, 0.5).setPosition(r.x + 93, my - 15);
    const badge = addText(s, t, 'caption', '', col.flare).setOrigin(1, 0.5).setPosition(r.x + r.w - 12, my - 15);
    const text = addText(s, t, 'caption', '', col.textDim).setOrigin(0, 0.5).setPosition(r.x + 93, my + 16);
    fitText(name, c.name, { w: r.w - 310, h: 30 });
    fitText(badge, state, { w: 190, h: 30 });
    fitText(text, c.text.replace(/\n/g, ' '), { w: r.w - 104, h: 30 }, 0.6);
    this.box.add([name, badge, text]);
  }
}
