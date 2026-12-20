// The md scripts of design/narrative/scripts/, bundled as text (file path -> md). The md files are
// the source of the game's story scenes; loadBasePack() parses the ones its scenes name.
// tools/balance/core-loader.mjs serves this module from disk for plain Node.

/** Every md file of the scripts folder, by path. */
export const scriptSources: Record<string, string> = import.meta.glob('../../design/narrative/scripts/*.md', {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;
