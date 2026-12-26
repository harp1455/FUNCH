// Who stands in the lobby: the 대표 동료 the player keeps (a team chip tap stores him in the
// settings, Settings.lobbyRep, critique 66), else this launch's greeter (GreetScene) or the member
// picked from the team row, kept in the game registry under LOBBY_CHAR_KEY (not saved). Without
// either, the lobby features the party's first member. The kept one also greets when he has a
// greeting line (repGreeter).
import type * as Phaser from 'phaser';
import { linePool, poolId } from '../core/lines';

/** The registry key of the lobby's featured character id. */
export const LOBBY_CHAR_KEY = 'lobbyChar';

/** What lobbyChar and repGreeter read of the progress. */
type Members = { party: string[]; roster: string[] };

/** True when `id` is a character of the pack on the roster. */
const onRoster = (id: unknown, p: Members, pack: { characters: Record<string, unknown> }): id is string =>
  typeof id === 'string' && id in pack.characters && p.roster.includes(id);

/**
 * The lobby's featured character: the kept 대표 동료 `rep` (Settings.lobbyRep) when he is on the
 * roster, else the registry's pick when he is, else the party's first member, else the first
 * roster character the pack knows. With no `rep` it is today's order unchanged.
 * @example const featured = lobbyChar(this.registry, ctx.progress, ctx.pack, ctx.settings.lobbyRep);
 */
export function lobbyChar(registry: Phaser.Data.DataManager, p: Members, pack: { characters: Record<string, unknown> }, rep?: string): string {
  const known = (id: unknown): id is string => onRoster(id, p, pack);
  if (known(rep)) return rep;
  const picked: unknown = registry.get(LOBBY_CHAR_KEY);
  if (known(picked)) return picked;
  return p.party.find(known) ?? p.roster.find(id => id in pack.characters) ?? Object.keys(pack.characters)[0] ?? '';
}

/**
 * The kept 대표 동료 `rep` when he can greet: a roster character of the pack with a greeting line
 * (the pool core pickGreeter draws from); null otherwise, when the greeting draws as before.
 * @example const char = repGreeter(ctx.pack, ctx.progress, ctx.settings.lobbyRep) ?? drawn;
 */
export function repGreeter(pack: Parameters<typeof linePool>[0], p: Members, rep: string | undefined): string | null {
  return onRoster(rep, p, pack) && linePool(pack, poolId.greet(rep)).length > 0 ? rep : null;
}
