// Vitest: which picture a season event shows (src/ui/eventArt.ts): its own art, else the first of
// its characters with a standing, else none. A resolver over a fixed set of keys.
import { describe, expect, it } from 'vitest';
import { eventArt } from '../../../src/ui/eventArt';

/** Resolves only the keys given. */
const having = (...keys: string[]) => (key: string): string | null => (keys.includes(key) ? key : null);

describe('eventArt', () => {
  it('shows the event\'s own art when it is loaded', () => {
    expect(eventArt({ art: 'event_winter', chars: ['minho'] }, having('event_winter', 'minho_default_neutral'))).toEqual({ kind: 'art', key: 'event_winter' });
  });

  it('falls back to the first character who has a standing', () => {
    expect(eventArt({ art: 'event_winter', chars: ['minho', 'taeho'] }, having('taeho_default_neutral')))
      .toEqual({ kind: 'char', key: 'taeho_default_neutral', char: 'taeho' });
  });

  it('is none when neither the art nor any standing is loaded', () => {
    expect(eventArt({ art: 'event_winter', chars: ['minho'] }, having())).toEqual({ kind: 'none' });
    expect(eventArt({}, having('event_winter'))).toEqual({ kind: 'none' });
  });
});
