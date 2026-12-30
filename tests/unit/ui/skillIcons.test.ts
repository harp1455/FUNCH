// Vitest: the icon sheets (src/ui/skillIcons.ts, guide 08) name every skill and ultimate of the base
// pack once, and each character's first three traits (the ones after level 6 show the trait mark
// until a sheet draws them), so a new sheet needs no code.
import { describe, expect, it } from 'vitest';
import characters from '../../../data/base/characters.json';
import { ICON_SHEETS } from '../../../src/ui/skillIcons';

const cells = (sheet: string): string[] => ICON_SHEETS[sheet].flat();

describe('ICON_SHEETS', () => {
  it('has a row a character in four cells', () => {
    for (const rows of Object.values(ICON_SHEETS)) {
      expect(rows).toHaveLength(Object.keys(characters).length);
      for (const row of rows) expect(row).toHaveLength(4);
    }
  });

  it('puts each character\'s first three traits, in the pack\'s order, and his ultimate on the traits\' sheet', () => {
    // The traits after level 6 (통합 할 일 15의 3) came after the sheet was drawn: they show the trait mark.
    expect(ICON_SHEETS.trait_ink).toEqual(Object.values(characters).map(c => [...c.traits.slice(0, 3).map(t => t.id), c.ultimate]));
  });

  it('never gives one id two cells', () => {
    const all = [...cells('skill_ink'), ...cells('trait_ink')];
    expect(new Set(all).size).toBe(all.length);
  });
});
