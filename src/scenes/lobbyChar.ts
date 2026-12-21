// Who stands in the lobby this launch: the greeter (GreetScene) or the one the player picked from
// the lobby's team row, kept in the game registry under LOBBY_CHAR_KEY (not saved: the next launch
// greets anew). Without one, the lobby features the party's first member.
import type * as Phaser from 'phaser';

/** The registry key of the lobby's featured character id. */
export const LOBBY_CHAR_KEY = 'lobbyChar';

/**
 * The lobby's featured character: the registry's pick when he is on the roster, else the party's
 * first member, else the first roster character the pack knows.
 * @example const featured = lobbyChar(this.registry, ctx.progress, ctx.pack);
 */
export function lobbyChar(registry: Phaser.Data.DataManager, p: { party: string[]; roster: string[] }, pack: { characters: Record<string, unknown> }): string {
  const known = (id: unknown): id is string => typeof id === 'string' && id in pack.characters && p.roster.includes(id);
  const picked: unknown = registry.get(LOBBY_CHAR_KEY);
  if (known(picked)) return picked;
  return p.party.find(known) ?? p.roster.find(id => id in pack.characters) ?? Object.keys(pack.characters)[0] ?? '';
}
