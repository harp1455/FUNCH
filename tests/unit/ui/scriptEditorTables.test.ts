// The script editor's copies of game tables: its background examples (tools/script-editor/src/core/places.ts)
// against the game's backdrop table (each example's words give its picture, and every row of the
// table has an example), and its copy of the sound table. Spec:
// docs/superpowers/specs/2026-12-31-script-editor-polish-design.md §2.3-2.4
import { describe, expect, it } from 'vitest';
import table from '../../../data/backdrops.json';
import soundTable from '../../../data/sounds.json';
import editorSounds from '../../../tools/script-editor/src/vendor/game/sounds.json';
import { PLACES } from '../../../tools/script-editor/src/core/places';
import { backdropArt } from '../../../src/ui/storyArt';

/** Every background picture of the table installed. */
const installed = new Set(table.rows.map(r => r.key));
const art = (key: string) => (installed.has(key) ? key : null);

describe('the script editor background examples', () => {
  it.each(PLACES.map(p => [p.words, p.key]))('%s shows %s', (words, key) => {
    expect(backdropArt(words, art)).toBe(key);
  });

  it('has one example for every row of the backdrop table, in its order', () => {
    expect(PLACES.map(p => p.key)).toEqual(table.rows.map(r => r.key));
  });
});

describe('the script editor sound table', () => {
  it('is the game data/sounds.json as it is now (copy it again when the table changes)', () => {
    expect(editorSounds).toEqual(soundTable);
  });
});
