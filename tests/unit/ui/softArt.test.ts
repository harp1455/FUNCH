// Vitest: which picture a locked 결속 장면 card in 회상 softens (src/ui/softArt.ts lockedArtCandidates,
// 통합 할 일 5): the scene's thumbnail first, then the character's face, else none (the hatch).
import { describe, expect, it } from 'vitest';
import { BUST_FOCUS, textureResolver } from '../../../src/ui/art';
import { THUMB_FOCUS, lockedArtCandidates } from '../../../src/ui/softArt';

/** A resolver over these loaded texture keys. */
const loaded = (...keys: string[]) => textureResolver({ exists: (k) => keys.includes(k) });

describe('lockedArtCandidates', () => {
  it('lists the scene thumbnail before the character bust when both are loaded', () => {
    const out = lockedArtCandidates(loaded('thumb_kai_adult_2', 'kai_bust_neutral'), 'kai_adult_2', 'kai');
    expect(out).toEqual([
      { kind: 'thumb', pick: { key: 'thumb_kai_adult_2', focusY: THUMB_FOCUS } },
      { kind: 'face', pick: { key: 'kai_bust_neutral', focusY: BUST_FOCUS } },
    ]);
  });

  it('falls back to the face (the reference standing from its top) when the scene has no thumbnail', () => {
    expect(lockedArtCandidates(loaded('kai_default_neutral'), 'kai_adult_2', 'kai')).toEqual([
      { kind: 'face', pick: { key: 'kai_default_neutral', focusY: 0 } },
    ]);
  });

  it('gives nothing when neither picture is loaded, or another scene has the thumbnail', () => {
    expect(lockedArtCandidates(loaded(), 'kai_adult_2', 'kai')).toEqual([]);
    expect(lockedArtCandidates(loaded('thumb_kai_adult_1'), 'kai_adult_2', 'kai')).toEqual([]);
  });

  it('offers only the thumbnail for a scene with no character', () => {
    expect(lockedArtCandidates(loaded('thumb_solo', 'kai_bust_neutral'), 'solo', null)).toEqual([
      { kind: 'thumb', pick: { key: 'thumb_solo', focusY: THUMB_FOCUS } },
    ]);
  });
});
