// Who stands in the lobby and who greets (src/scenes/lobbyChar.ts; 통합 할 일 5, critique 66): the
// kept 대표 동료 (Settings.lobbyRep) first when he is on the roster, else today's order (the
// registry's pick from the greeting or a chip, the party, the roster); and when he greets instead
// of the drawn greeter.
import type * as Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import type { ContentPack, ScriptLine } from '../../../src/core/types';
import { LOBBY_CHAR_KEY, lobbyChar, repGreeter } from '../../../src/scenes/lobbyChar';

/** A registry stand-in holding only the lobby pick (or nothing). */
const registry = (picked?: string): Phaser.Data.DataManager =>
  ({ get: (key: string) => (key === LOBBY_CHAR_KEY ? picked : undefined) }) as unknown as Phaser.Data.DataManager;

/** One greeting line. */
const line = (text: string): ScriptLine => ({ speaker: 'x', text }) as ScriptLine;

/** Three characters; 강태호 and 백이준 on the roster with greetings, 무진 off it with one, 도윤 on it with none. */
const pack = {
  characters: { taeho: {}, ijun: {}, mujin: {}, doyun: {} },
  scripts: { greet_taeho: [line('왔어?')], greet_ijun: [line('안녕하세요.')], greet_mujin: [line('…')], greet_doyun: [line('  ')] },
} as unknown as ContentPack;
const progress = { party: ['taeho', 'ijun'], roster: ['taeho', 'ijun', 'doyun'] };

describe('lobbyChar', () => {
  it('puts the kept member first when he is on the roster', () => {
    // Arrange
    const reg = registry('taeho');

    // Act
    const featured = lobbyChar(reg, progress, pack, 'ijun');

    // Assert
    expect(featured).toBe('ijun');
  });

  it('keeps today\'s order with nothing kept: the registry pick, then the party, then the roster', () => {
    // Arrange
    const noParty = { party: [], roster: ['ijun', 'taeho'] };

    // Act
    const picks = [lobbyChar(registry('ijun'), progress, pack), lobbyChar(registry(), progress, pack), lobbyChar(registry(), noParty, pack)];

    // Assert
    expect(picks).toEqual(['ijun', 'taeho', 'ijun']);
  });

  it('passes over a kept member who is off the roster or not in the pack', () => {
    // Arrange
    const reps = ['mujin', 'ghost', ''];

    // Act
    const featured = reps.map(rep => lobbyChar(registry('ijun'), progress, pack, rep));

    // Assert
    expect(featured).toEqual(['ijun', 'ijun', 'ijun']);
  });
});

describe('repGreeter', () => {
  it('lets the kept member greet when he is on the roster with a greeting line', () => {
    // Arrange
    const rep = 'ijun';

    // Act
    const greeter = repGreeter(pack, progress, rep);

    // Assert
    expect(greeter).toBe('ijun');
  });

  it('leaves the greeting to the draw with nobody kept, one off the roster, one unknown, or one with no line', () => {
    // Arrange
    const reps = [undefined, 'mujin', 'ghost', 'doyun'];

    // Act
    const greeters = reps.map(rep => repGreeter(pack, progress, rep));

    // Assert
    expect(greeters).toEqual([null, null, null, null]);
  });
});
