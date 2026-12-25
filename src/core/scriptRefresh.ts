// Which of the script server's copies of the bundled scripts may be brought up to the repository's
// md (critique 6: the memo lines moved out of [연출] into [메모]). The server's copy wins over the
// repository's in a release (uploadScripts.ts), and the user edits it in the script editor, so a
// copy is only replaced when it is still one the repository wrote: byte for byte an earlier
// version of its md. A copy anyone changed is kept. Used by tools/content/refresh-scripts.mjs in
// .github/workflows/script-server.yml (`refresh`). Pure: no file or network access.

/** One bundled script: its file name on the server, its md now, the server's copy, and every earlier md of it. */
export type RefreshEntry = {
  /** `<first script id>.md`, the server's name for it (tools/content/seed-scripts.mjs). */
  name: string;
  /** The repository's md now. */
  current: string;
  /** The server's copy, or null when the server has none. */
  server: string | null;
  /** The md as each earlier commit had it (any order; repeats allowed). */
  past: readonly string[];
};

/**
 * What to do with one copy: `absent` (none on the server: leave it so; the seed adds missing ones,
 * and someone may have deleted it or moved its script into another file, where a second copy would
 * stop the publish), `same` (already the md), `refresh` (an earlier version of the md nobody
 * changed: replace it), `edited` (changed by someone: keep it).
 */
export type RefreshAction = 'absent' | 'same' | 'refresh' | 'edited';

/**
 * The action for each entry, in order.
 * @example planRefresh([{ name: 'ch1_intro.md', current, server, past }]) // [{ name: 'ch1_intro.md', action: 'refresh' }]
 */
export function planRefresh(entries: readonly RefreshEntry[]): { name: string; action: RefreshAction }[] {
  return entries.map((e) => {
    if (e.server === null) return { name: e.name, action: 'absent' };
    if (e.server === e.current) return { name: e.name, action: 'same' };
    return { name: e.name, action: e.past.includes(e.server) ? 'refresh' : 'edited' };
  });
}
