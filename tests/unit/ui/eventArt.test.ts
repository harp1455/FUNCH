// Vitest: which picture a season event shows (src/ui/eventArt.ts): its own art, else the first of
// its characters with a standing, its limited ones (a season brings them to join) before the
// others it features, else none. A resolver over a fixed set of keys; the season fixture over the
// fixture pack, where 민호 (minho) joins only through the season and 카이 (kai) is a regular.
import { describe, expect, it } from 'vitest';
import { mergePacks } from '../../../src/core/packMerge';
import type { ContentPack } from '../../../src/core/types';
import { eventArt } from '../../../src/ui/eventArt';
import { loadTestPack } from '../fixtures/pack';
import { loadSeasonPack } from '../fixtures/season';

/** Resolves only the keys given. */
const having = (...keys: string[]) => (key: string): string | null => (keys.includes(key) ? key : null);

/** The fixture pack with the season pack installed over it. */
const seasonGame = (): ContentPack => mergePacks([loadTestPack(), loadSeasonPack()]);

describe('eventArt', () => {
  it('shows the event\'s own art when it is loaded', () => {
    expect(eventArt({ art: 'event_winter', chars: ['minho'] }, seasonGame(), having('event_winter', 'minho_default_neutral'))).toEqual({ kind: 'art', key: 'event_winter' });
  });

  it('falls back to the first character who has a standing', () => {
    expect(eventArt({ art: 'event_winter', chars: ['kai', 'doyun'] }, seasonGame(), having('doyun_default_neutral')))
      .toEqual({ kind: 'char', key: 'doyun_default_neutral', char: 'doyun' });
  });

  it('shows the limited character\'s standing before a regular one listed ahead of him', () => {
    // Arrange: the event lists the regular kai first, then the season's minho; both have a standing.
    const art = having('kai_default_neutral', 'minho_default_neutral');

    // Act
    const pick = eventArt({ chars: ['kai', 'minho'] }, seasonGame(), art);

    // Assert
    expect(pick).toEqual({ kind: 'char', key: 'minho_default_neutral', char: 'minho' });
  });

  it('falls back to a regular character when the limited one has no standing loaded', () => {
    expect(eventArt({ chars: ['minho', 'kai'] }, seasonGame(), having('kai_default_neutral')))
      .toEqual({ kind: 'char', key: 'kai_default_neutral', char: 'kai' });
  });

  it('is none when neither the art nor any standing is loaded', () => {
    expect(eventArt({ art: 'event_winter', chars: ['minho'] }, seasonGame(), having())).toEqual({ kind: 'none' });
    expect(eventArt({}, seasonGame(), having('event_winter'))).toEqual({ kind: 'none' });
  });
});
