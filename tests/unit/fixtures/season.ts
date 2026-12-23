import type { ContentPack } from '../../../src/core/types';
import seasonPack from './season/pack.json';

/**
 * Loads the season fixture pack (`tests/unit/fixtures/season/pack.json`), as a fresh deep copy:
 * an installed pack over the fixture pack (loadTestPack) as a season release would be. It holds
 * one event, `winter` (2027-01-01 05:00 to 2027-01-15 05:00, +09:00), with a limited character
 * (민호, joined by the flag `join_minho` that the event's first scene sets), two story scenes, a
 * stand-in adult scene and a run (`winter_hunt`, which completes `q_winter_hunt`), none of them
 * in any chapter.
 * Plain words only: the repository is public.
 */
export function loadSeasonPack(): ContentPack {
  return structuredClone(seasonPack) as ContentPack;
}
