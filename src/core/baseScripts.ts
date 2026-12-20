// The md scripts of design/narrative/scripts/, bundled as text (file path -> md). The md files are
// the source of the game's story scenes; loadBasePack() parses the ones its scenes name.
// tools/balance/core-loader.mjs serves this module from disk for plain Node.

/**
 * The md files of the scripts folder that go in the game, by path. Held scripts and the README stay
 * out of the bundle (negative entries): un-holding a script means deleting its line here, and its
 * line in tools/balance/core-loader.mjs.
 */
export const scriptSources: Record<string, string> = import.meta.glob([
  '../../design/narrative/scripts/*.md',
  '!**/README.md',
  '!**/ch1-02-*.md', // held: 장면 2
  '!**/ch1-04-*.md', // held: 장면 4
], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
