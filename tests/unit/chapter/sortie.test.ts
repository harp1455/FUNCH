// Vitest: the draft the lobby hands the party screen for a sortie (src/core/sortie.ts sortieDraft;
// spec 2026-12-26-chapter-advance-design §1, 출격 편성): the saved party, then a member who joined
// during play and has not fought yet, never a starting member left out or an overheated one.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { newProgress, withJoined, type Progress } from '../../../src/core/progress';
import { sortieDraft } from '../../../src/core/sortie';
import { defaultTuning } from '../../../src/core/tuning';
import { loadTestPack } from '../fixtures/pack';

/** The fixture with two members who join during play (doyun, haru), as 무진 does in the base pack. */
function joiningPack() {
  const pk = loadTestPack();
  pk.characters.doyun.joins = [{ kind: 'flag', id: 'join_doyun' }];
  pk.characters.haru.joins = [{ kind: 'flag', id: 'join_haru' }];
  return pk;
}
const pack = joiningPack();
const tuning = defaultTuning;
const HOT = tuning.overheatAt;
/** A save with `roster` joined and `party` saved; exp 0 for everyone unless `exp` says otherwise. */
const save = (roster: string[], party: string[], over: Partial<Progress> = {}): Progress => ({
  ...newProgress(pack), roster, party, exp: Object.fromEntries(roster.map((id) => [id, 0])), ...over,
});

describe('sortieDraft', () => {
  it('puts a member who joined and has not fought yet after the saved party', () => {
    expect(sortieDraft(save(['kai', 'ren', 'doyun'], ['kai', 'ren']), pack, tuning)).toEqual(['kai', 'ren', 'doyun']);
  });

  it('adds new members in roster order, after the saved party in its own order', () => {
    const p = save(['kai', 'ren', 'haru', 'doyun'], ['ren', 'kai']);
    expect(sortieDraft(p, pack, tuning)).toEqual(['ren', 'kai', 'haru', 'doyun']);
  });

  it('never puts back a starting member the player left out', () => {
    // ren has no `joins`: he was there from the start, so a party of kai alone was chosen.
    expect(sortieDraft(save(['kai', 'ren', 'jin'], ['kai']), pack, tuning)).toEqual(['kai']);
  });

  it('leaves out a joined member who has fought already: the player took him out', () => {
    const p = save(['kai', 'ren', 'doyun'], ['kai', 'ren'], { exp: { kai: 40, ren: 40, doyun: 12 } });
    expect(sortieDraft(p, pack, tuning)).toEqual(['kai', 'ren']);
  });

  it('leaves out overheated members, saved or new', () => {
    const p = save(['kai', 'ren', 'doyun', 'haru'], ['kai', 'ren'], { fatigue: { kai: HOT, haru: HOT } });
    expect(sortieDraft(p, pack, tuning)).toEqual(['ren', 'doyun']);
  });

  it('leaves out members the pack or the roster does not have', () => {
    const p = save(['kai', 'doyun', 'ghost'], ['kai', 'ghost', 'ren']);
    expect(sortieDraft(p, pack, tuning)).toEqual(['kai', 'doyun']);
  });

  it('stops at partyMax, the saved party first', () => {
    const p = save(['kai', 'ren', 'doyun', 'haru'], ['kai', 'ren']);
    expect(sortieDraft(p, pack, { ...tuning, partyMax: 3 })).toEqual(['kai', 'ren', 'doyun']);
  });

  it('is the saved party as it is when nobody new has joined', () => {
    const p = save(['kai', 'ren'], ['ren', 'kai']);
    expect(sortieDraft(p, pack, tuning)).toEqual(['ren', 'kai']);
  });

  it('reads the save and changes nothing in it', () => {
    const p = save(['kai', 'ren', 'doyun'], ['kai', 'ren']);
    const before = structuredClone(p);
    sortieDraft(p, pack, tuning);
    expect(p).toEqual(before);
  });
});

describe("sortieDraft on the base pack's chapter 1", () => {
  it('brings 무진 along on the first sortie after he joins a party of 태호 and 이준', () => {
    // Arrange: a new game's party (태호, 이준), then his join flag: withJoined puts him on the roster only.
    const base = loadBasePack();
    const start = newProgress(base);
    const joined = withJoined({ ...start, flags: ['join_mujin'] }, base);
    expect(joined.party).toEqual(['taeho', 'ijun']);
    expect(joined.roster).toContain('mujin');

    // Act / Assert
    expect(sortieDraft(joined, base, tuning)).toEqual(['taeho', 'ijun', 'mujin']);
  });
});
