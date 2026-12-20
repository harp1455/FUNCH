// Vitest: joining. A character with `joins` conditions is on the roster once they are all met
// (progress.ts joinedIds / withJoined); a character with none has always joined. These tests
// check the shipped cast (loadBasePack): taeho and ijun start, doyun, mujin and giseok join by flag.
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { joinedIds, newProgress, withJoined } from '../../../src/core/progress';
import { loadSave, serialize, SAVE_KEY, type KeyValueStore } from '../../../src/core/save';

const pack = loadBasePack();

/** Map-backed in-memory store holding one save. */
function storeWith(text: string): KeyValueStore {
  const data = new Map([[SAVE_KEY, text]]);
  return { get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); } };
}

describe('joining', () => {
  it('a new game starts with taeho and ijun, both in the party', () => {
    const p = newProgress(pack);
    expect(p.roster).toEqual(['taeho', 'ijun']);
    expect(p.party).toEqual(['taeho', 'ijun']);
    expect(Object.keys(p.affection).sort()).toEqual(['ijun', 'taeho']);
  });

  it('joinedIds lists the characters whose joins are all met, in pack order', () => {
    const p = { ...newProgress(pack), flags: ['join_giseok', 'join_doyun'] };
    expect(joinedIds(pack, p)).toEqual(['taeho', 'ijun', 'doyun', 'giseok']);
  });

  it('withJoined appends a newly joined character with 0 affection and exp, and keeps the party', () => {
    const p = newProgress(pack);
    const out = withJoined({ ...p, flags: ['join_doyun'] }, pack);
    expect(out.roster).toEqual(['taeho', 'ijun', 'doyun']);
    expect(out.affection.doyun).toBe(0);
    expect(out.exp.doyun).toBe(0);
    expect(out.outfit.doyun).toBe('doyun_default');
    expect(out.party).toEqual(p.party);
  });

  it('withJoined never removes a roster member and leaves progress unchanged when nobody is new', () => {
    const p = { ...newProgress(pack), roster: ['mujin', 'taeho'], flags: [] };
    const out = withJoined(p, pack);
    expect(out.roster).toEqual(['mujin', 'taeho', 'ijun']);
    expect(withJoined(newProgress(pack), pack)).toEqual(newProgress(pack));
  });

  it('a join condition on a stat uses the stats given', () => {
    const p = newProgress(pack);
    const gated = structuredClone(pack);
    gated.characters.doyun.joins = [{ kind: 'stat', char: 'taeho', stat: 'hp', gte: 200 }];
    expect(joinedIds(gated, p)).toEqual(['taeho', 'ijun']);
    expect(joinedIds(gated, p, () => ({ ...gated.characters.taeho.base, hp: 200 }))).toContain('doyun');
  });
});

describe('a save from the old cast', () => {
  it('keeps its saved ids, adds the joined cast and refills the party with them', async () => {
    const old = { ...newProgress(pack), roster: ['kai', 'ren'], party: ['kai'] };
    const { progress, recovered } = await loadSave(storeWith(serialize(old)), pack);
    expect(recovered).toBe(false);
    expect(progress.roster).toEqual(['kai', 'ren', 'taeho', 'ijun']);
    expect(progress.party).toEqual(['taeho', 'ijun']);
  });

  it('does not add a character who has not joined', async () => {
    const { progress } = await loadSave(storeWith(serialize({ ...newProgress(pack), roster: ['taeho'] })), pack);
    expect(progress.roster).toEqual(['taeho', 'ijun']);
  });
});
