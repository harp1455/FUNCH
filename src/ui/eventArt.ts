// Which picture a season event shows (the lobby's banner, the event hub, the new-event notice):
// its own art, else the standing of the first of its characters who has one, else nothing (the
// screen draws a panel). Only types from Phaser: unit-tested in Node.
import type { EventDef } from '../core/types';
import { portraitKey, type ArtResolver } from './art';

/** The picture an event shows: its art, a character's standing, or none (a drawn panel). */
export type EventArtPick =
  | { kind: 'art'; key: string }
  | { kind: 'char'; key: string; char: string }
  | { kind: 'none' };

/**
 * The picture event `ev` shows with the textures `art` resolves: `ev.art` when it is loaded, else
 * the default standing (art.ts portraitKey) of the first of `ev.chars` that has one loaded, else
 * none.
 * @example const pick = eventArt(ev, textureResolver(this.textures)); if (pick.kind !== 'none') addCoverArt(this, { key: pick.key, focusY: 0.2 }, box);
 */
export function eventArt(ev: Pick<EventDef, 'art' | 'chars'>, art: ArtResolver): EventArtPick {
  const own = ev.art ? art(ev.art) : null;
  if (own) return { kind: 'art', key: own };
  for (const char of ev.chars ?? []) {
    const key = art(portraitKey(char));
    if (key) return { kind: 'char', key, char };
  }
  return { kind: 'none' };
}
