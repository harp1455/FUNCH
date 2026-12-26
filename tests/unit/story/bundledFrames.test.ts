// Vitest: no md the game bundles (src/core/baseScripts.ts scriptSources, every md of
// design/narrative/scripts/ but the README and the held ones) holds the frame mark ✎. A frame (틀)
// is a script still to be written; it goes to the content server through the script editor, never
// into that folder, where it would ship in the app and players would see its ✎ lines. Stricter than
// the publish's notice (frameMarks.ts frameMarksOf): a ✎ in the header or a [메모] row fails here
// too, as a 「」 title and a ## heading are shown on screen, and a note with ✎ means a frame got in.
import { describe, expect, it } from 'vitest';
import { scriptSources } from '../../../src/core/baseScripts';
import { FRAME_MARK } from '../../../src/core/frameMarks';

describe('the bundled scripts', () => {
  it('hold no frame mark ✎ (frames never go in design/narrative/scripts/)', () => {
    // Arrange
    const paths = Object.keys(scriptSources).sort();

    // Act: `<file>:<line>` of every row with ✎
    const marked = paths.flatMap((p) => scriptSources[p].split(/\r?\n/)
      .flatMap((row, i) => (row.includes(FRAME_MARK) ? [`${p.split('/').pop()}:${i + 1}`] : [])));

    // Assert
    expect(paths.length).toBeGreaterThan(0);
    expect(marked, `the frame mark ${FRAME_MARK} on lines of design/narrative/scripts/: ${marked.join(', ')}. `
      + 'Every md there is bundled into the app, so players would see these ✎ lines. Frames and adult '
      + 'scripts never go in this folder: write them in the script editor and upload them to the '
      + 'content server (tools/script-editor/FORMAT.md, "틀(✎) 줄"), then take the ✎ lines out of '
      + 'this copy or move it out of the folder.').toEqual([]);
  });
});
