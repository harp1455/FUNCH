// Vitest: 고정 출격 (통합 할 일 8) — who must sortie on a hunt (a run's own list, else its chapter's),
// that a fixed member never leaves the draft, that he sorties first, and that an overheated fixed
// member keeps the hunt from starting (정하실 것 8).
import { describe, expect, it } from 'vitest';
import { hotFixed, sortieParty } from '../../../src/core/care';
import { fixedMembers, toggleMember, withFixed } from '../../../src/core/party';
import { newProgress, type Progress } from '../../../src/core/progress';
import { defaultTuning } from '../../../src/core/tuning';
import type { ContentPack } from '../../../src/core/types';
import { loadTestPack } from '../fixtures/pack';

/** The fixture pack with chapter ch1 fixing kai and ren, and a season-like hunt no chapter lists. */
function fixedPack(): ContentPack {
  const pack = loadTestPack();
  pack.chapters.ch1 = { ...pack.chapters.ch1, fixed: ['kai', 'ren'] };
  pack.runs.season_hunt = { ...pack.runs.ch1_hunt1, id: 'season_hunt', completesQuest: undefined };
  return pack;
}

/** A progress whose roster holds every character of the pack, with `party` saved. */
const progressWith = (pack: ContentPack, party: string[], over: Partial<Progress> = {}): Progress =>
  ({ ...newProgress(pack), roster: Object.keys(pack.characters), party, ...over });

describe('fixedMembers', () => {
  it('takes the fixed members of the chapter that lists the hunt', () => {
    const pack = fixedPack();
    expect(fixedMembers(pack, progressWith(pack, []), 'ch1_hunt1', 5)).toEqual(['kai', 'ren']);
  });

  it('lets a run\'s own list win over its chapter\'s, an empty one fixing no one', () => {
    const pack = fixedPack();
    pack.runs.ch1_hunt1.fixed = ['doyun'];
    expect(fixedMembers(pack, progressWith(pack, []), 'ch1_hunt1', 5)).toEqual(['doyun']);
    pack.runs.ch1_hunt1.fixed = [];
    expect(fixedMembers(pack, progressWith(pack, []), 'ch1_hunt1', 5)).toEqual([]);
  });

  it('fixes no one on a hunt no chapter lists, or a run the pack does not have', () => {
    const pack = fixedPack();
    expect(fixedMembers(pack, progressWith(pack, []), 'season_hunt', 5)).toEqual([]);
    expect(fixedMembers(pack, progressWith(pack, []), 'no_such_run', 5)).toEqual([]);
  });

  it('reads the lobby\'s chapter when the party is edited without a hunt', () => {
    const pack = fixedPack();
    expect(fixedMembers(pack, progressWith(pack, []), null, 5)).toEqual(['kai', 'ren']);
  });

  it('leaves out a character still to join or the pack does not know, and keeps each once and at most max', () => {
    const pack = fixedPack();
    pack.chapters.ch1.fixed = ['ren', 'nobody', 'kai', 'ren', 'doyun'];
    const p = progressWith(pack, [], { roster: ['kai', 'ren', 'doyun'] });
    expect(fixedMembers(pack, p, 'ch1_hunt1', 5)).toEqual(['ren', 'kai', 'doyun']);
    expect(fixedMembers(pack, p, 'ch1_hunt1', 2)).toEqual(['ren', 'kai']);
    expect(fixedMembers(pack, { ...p, roster: ['kai'] }, 'ch1_hunt1', 5)).toEqual(['kai']);
  });
});

describe('toggleMember with fixed members', () => {
  it('keeps a fixed member in the party and says so', () => {
    expect(toggleMember(['kai', 'ren'], 'kai', 5, ['kai'])).toEqual({ party: ['kai', 'ren'], change: 'fixed' });
  });

  it('takes out and puts in the others as before', () => {
    expect(toggleMember(['kai', 'ren'], 'ren', 5, ['kai'])).toEqual({ party: ['kai'], change: 'removed' });
    expect(toggleMember(['kai'], 'ren', 5, ['kai'])).toEqual({ party: ['kai', 'ren'], change: 'added' });
  });
});

describe('withFixed', () => {
  it('puts the fixed members in front, the rest of the party after them, at most max', () => {
    expect(withFixed(['doyun', 'kai', 'haru'], ['kai', 'ren'], 5)).toEqual(['kai', 'ren', 'doyun', 'haru']);
    expect(withFixed(['doyun', 'haru', 'jin'], ['kai', 'ren'], 3)).toEqual(['kai', 'ren', 'doyun']);
  });
});

describe('sortieParty and hotFixed', () => {
  it('sorties the fixed members first, then the saved party', () => {
    const pack = fixedPack();
    const p = progressWith(pack, ['doyun', 'kai']);
    expect(sortieParty(p, pack, defaultTuning, ['kai', 'ren'])).toEqual(['kai', 'ren', 'doyun']);
  });

  it('sorties as before with no fixed members', () => {
    const pack = fixedPack();
    expect(sortieParty(progressWith(pack, ['doyun', 'kai']), pack, defaultTuning)).toEqual(['doyun', 'kai']);
  });

  it('names an overheated fixed member, who keeps the hunt from starting', () => {
    const pack = fixedPack();
    const p = progressWith(pack, ['doyun'], { fatigue: { ren: defaultTuning.overheatAt, doyun: defaultTuning.overheatAt } });
    expect(hotFixed(p, ['kai', 'ren'], defaultTuning)).toEqual(['ren']);
    expect(hotFixed(p, ['kai'], defaultTuning)).toEqual([]);
  });
});
