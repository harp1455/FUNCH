import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Repo-consistency check on two committed files. Unit tests normally avoid file
// I/O; reading here is deliberate so the preview page cannot drift from the
// theme data without the suite failing.
const root = resolve(__dirname, '../../..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');

describe('ui-direction-preview theme copy', () => {
  it('embeds colors and fonts equal to data/theme.json', () => {
    const html = read('docs/ui/ui-direction-preview.html');
    const m = /<script id="theme" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
    expect(m, 'embedded <script id="theme"> block not found').not.toBeNull();
    const embedded = JSON.parse(m![1]) as Record<string, unknown>;
    const theme = JSON.parse(read('data/theme.json')) as Record<string, unknown>;
    // The page embeds a subset (what drives its CSS variables): colors and fonts, in full.
    expect(Object.keys(embedded).sort()).toEqual(['colors', 'fonts']);
    expect(embedded.colors).toEqual(theme.colors);
    expect(embedded.fonts).toEqual(theme.fonts);
  });
});
