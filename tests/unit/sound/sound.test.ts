// Vitest: the rules of the game's sound (src/core/sound.ts, spec 2026-12-30-sound-design): the gain
// of each 소리 step, the music table every screen asks from, how many effects may sound, and how much
// decoded sound is kept. Pure.
import { describe, expect, it } from 'vitest';
import { cueNames, levelGain, SFX_KEYS, SfxGate, SOUND_NAME, SOUND_TABLE, SoundCache, type MusicScreen, type SfxKey } from '../../../src/core/sound';
import { defaultTuning } from '../../../src/core/tuning';

const K = defaultTuning.sound;

describe('levelGain', () => {
  it('is silent at 끄기, config volumeLow at 작게 and config volume at 보통', () => {
    expect(levelGain('off', K)).toBe(0);
    expect(levelGain('low', K)).toBe(K.volumeLow);
    expect(levelGain('normal', K)).toBe(K.volume);
  });
});

describe('the sound table (data/sounds.json)', () => {
  it('gives every screen of the game a music name, so none keeps what the last one played', () => {
    // Arrange
    const screens: MusicScreen[] = ['title', 'greet', 'lobby', 'party', 'gallery', 'album', 'event', 'care', 'run', 'battle', 'result', 'story'];

    // Assert
    expect(Object.keys(SOUND_TABLE.music).sort()).toEqual([...screens].sort());
    for (const s of screens) expect(SOUND_TABLE.music[s], s).toMatch(SOUND_NAME);
  });

  it('names every effect by a name a sound file can have', () => {
    for (const [what, name] of Object.entries(SOUND_TABLE.sfx)) expect(name, what).toMatch(SOUND_NAME);
  });

  it('gives every moment that sounds an effect a name, and names no other', () => {
    expect(Object.keys(SOUND_TABLE.sfx).sort()).toEqual([...SFX_KEYS].sort());
  });

  it('keeps each moment\'s key in a group the screens prepare (battle, result, augment, ui)', () => {
    for (const key of SFX_KEYS) expect(['battle', 'result', 'augment', 'ui'], key).toContain(key.split('.')[0]);
  });
});

describe('cueNames', () => {
  it('lists the names of a group\'s moments, each once, and always the tap\'s', () => {
    // Arrange: two moments of one group sharing a file, one of another group, and the tap.
    const t = { sfx: { ...SOUND_TABLE.sfx, 'battle.turn.ally': 'sfx_t', 'battle.turn.enemy': 'sfx_t', 'result.win': 'sfx_w', 'ui.tap': 'sfx_tap' } as Record<SfxKey, string> };

    // Act
    const battle = cueNames(['battle'], t);
    const none = cueNames([], t);

    // Assert
    expect(battle.filter(n => n === 'sfx_t')).toHaveLength(1);
    expect(battle).toContain('sfx_tap');
    expect(battle).not.toContain('sfx_w');
    expect(new Set(battle).size).toBe(battle.length);
    expect(none).toEqual(['sfx_tap']);
  });

  it('lists every moment\'s name for all the groups', () => {
    const all = cueNames(['battle', 'result', 'augment', 'ui']);
    expect([...all].sort()).toEqual([...new Set(Object.values(SOUND_TABLE.sfx))].sort());
  });

  it('keeps the lobby music on the screens reached from the lobby, and the battle music between battles', () => {
    for (const s of ['greet', 'party', 'gallery', 'album', 'event'] as const) expect(SOUND_TABLE.music[s], s).toBe(SOUND_TABLE.music.lobby);
    expect(SOUND_TABLE.music.run).toBe(SOUND_TABLE.music.battle);
    expect(SOUND_TABLE.music.result).not.toBe(SOUND_TABLE.music.battle);
  });
});

describe('SfxGate', () => {
  it('lets an effect sound again only after the gap', () => {
    // Arrange
    const gate = new SfxGate(60, 6);
    gate.started('sfx_hit', 1000);

    // Act / Assert
    expect(gate.allows('sfx_hit', 1059)).toBe(false);
    expect(gate.allows('sfx_hit', 1060)).toBe(true);
    expect(gate.allows('sfx_door', 1001)).toBe(true);
  });

  it('lets no more than `voices` sound at once, and one more once one ends', () => {
    // Arrange
    const gate = new SfxGate(0, 2);
    gate.started('a', 0);
    gate.started('b', 0);

    // Act / Assert
    expect(gate.allows('c', 10)).toBe(false);
    gate.ended();
    expect(gate.count).toBe(1);
    expect(gate.allows('c', 10)).toBe(true);
    gate.ended();
    gate.ended(); // more ends than starts never go below none
    expect(gate.count).toBe(0);
  });
});

describe('SoundCache', () => {
  it('drops the least recently used first once over its limit', () => {
    // Arrange
    const cache = new SoundCache<string>(100);
    cache.put('a', 'A', 40, () => false);
    cache.put('b', 'B', 40, () => false);
    expect(cache.get('a')).toBe('A'); // a is now the newest

    // Act
    cache.put('c', 'C', 40, () => false);

    // Assert
    expect(cache.keys()).toEqual(['a', 'c']);
    expect(cache.size).toBe(80);
    expect(cache.get('b')).toBeUndefined();
  });

  it('never drops what is pinned (the music playing, the one fading out), even past the limit', () => {
    // Arrange
    const cache = new SoundCache<string>(100);
    cache.put('bgm_old', 'old', 70, () => false);

    // Act
    cache.put('bgm_new', 'new', 70, (k) => k === 'bgm_old' || k === 'bgm_new');

    // Assert
    expect(cache.keys()).toEqual(['bgm_old', 'bgm_new']);
    expect(cache.size).toBe(140);
  });

  it('keeps one bigger than the limit only while it is pinned', () => {
    const cache = new SoundCache<string>(100);
    cache.put('big', 'B', 150, (k) => k === 'big');
    expect(cache.keys()).toEqual(['big']);
    cache.put('small', 's', 10, () => false);
    expect(cache.keys()).toEqual(['small']);
    expect(cache.size).toBe(10);
  });

  it('tells of each one it drops, so its URL can be freed', () => {
    const gone: string[] = [];
    const cache = new SoundCache<string>(50, (k, v) => gone.push(`${k}=${v}`));
    cache.put('a', 'blob:a', 30, () => false);
    cache.put('b', 'blob:b', 30, () => false);
    cache.put('b', 'blob:b2', 30, () => false); // the same name with a new value: the old one goes
    expect(gone).toEqual(['a=blob:a', 'b=blob:b']);
    expect(cache.has('b')).toBe(true);
  });

  it('counts a sound put again once', () => {
    const cache = new SoundCache<string>(100);
    cache.put('a', 'A', 30, () => false);
    cache.put('a', 'A2', 50, () => false);
    expect(cache.size).toBe(50);
    expect(cache.get('a')).toBe('A2');
  });
});
