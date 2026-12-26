// Vitest: the player's name and honorific in script text (R24, src/core/text.ts).
import { describe, expect, it } from 'vitest';
import { breakAfterLastSentence, fillNames, keepQuotesWhole, personalizeLine, withAnd, withMeans, withSubject, withTopic, type PlayerNames } from '../../../src/core/text';
import type { ScriptLine } from '../../../src/core/types';

const WHO: PlayerNames = { name: '한결', title: '담당관' };

describe('fillNames', () => {
  it('replaces every {{user}} with the name and every {{title}} with the honorific', () => {
    expect(fillNames('{{user}}, {{title}} 일지는 {{user}} 몫이다.', WHO)).toBe('한결, 담당관 일지는 한결 몫이다.');
  });

  it('leaves text without placeholders as it is', () => {
    expect(fillNames('어느 이른 아침, 마을 어귀.', WHO)).toBe('어느 이른 아침, 마을 어귀.');
    expect(fillNames('', WHO)).toBe('');
  });

  it('falls back to the honorific when the name is empty or blank', () => {
    expect(fillNames('왔구나, {{user}}.', { name: '', title: '담당관' })).toBe('왔구나, 담당관.');
    expect(fillNames('왔구나, {{user}}.', { name: '   ', title: '담당관' })).toBe('왔구나, 담당관.');
  });

  it('inserts a name literally, even one that looks like a placeholder or a replace pattern', () => {
    expect(fillNames('{{user}}', { name: '{{title}}', title: '담당관' })).toBe('{{title}}');
    expect(fillNames('{{user}}!', { name: '$&$1', title: '담당관' })).toBe('$&$1!');
  });

  it('does not touch near-misses', () => {
    expect(fillNames('{{ user }} {user} {{USER}}', WHO)).toBe('{{ user }} {user} {{USER}}');
  });
});

describe('personalizeLine', () => {
  it('fills the text, the speaker and the choice texts, and leaves the rest alone', () => {
    const line: ScriptLine = {
      speaker: '{{user}}',
      text: '{{title}} 일지에 적어 둘게, {{user}}.',
      bg: 'bg_village',
      portrait: [{ char: 'kai', pose: 'default_smile', pos: 'left' }],
      choice: [{ text: '{{user}}답게 가자.', goto: 3, set: ['f'], affection: { char: 'kai', delta: 1 } }],
    };
    expect(personalizeLine(line, WHO)).toEqual({
      ...line,
      speaker: '한결',
      text: '담당관 일지에 적어 둘게, 한결.',
      choice: [{ ...line.choice![0], text: '한결답게 가자.' }],
    });
  });

  it('fills the names in the direction caption', () => {
    const line: ScriptLine = { text: '끝.', direction: '받는 사람 칸에 {{user}}' };
    expect(personalizeLine(line, WHO).direction).toBe('받는 사람 칸에 한결');
  });

  it('never changes the script line it was given', () => {
    const line: ScriptLine = { speaker: '{{user}}', text: '{{user}}', choice: [{ text: '{{user}}', goto: 0 }] };
    const before = structuredClone(line);
    personalizeLine(line, WHO);
    expect(line).toEqual(before);
  });

  it('keeps narration narration and a line without placeholders equal', () => {
    const narration: ScriptLine = { text: '두 사람은 숲으로 향했다.', end: true };
    expect(personalizeLine(narration, WHO)).toEqual(narration);
    expect('speaker' in personalizeLine(narration, WHO)).toBe(false);
  });

  it('uses the honorific for a {{user}} speaker when the name is empty', () => {
    expect(personalizeLine({ speaker: '{{user}}', text: '…' }, { name: '', title: '담당관' }).speaker).toBe('담당관');
  });
});

describe('withSubject', () => {
  it('adds 가 after a last syllable with no final consonant and 이 after one with a final consonant', () => {
    expect(withSubject('강태호')).toBe('강태호가');
    expect(withSubject('백이준')).toBe('백이준이');
    expect(withSubject('무진')).toBe('무진이');
    expect(withSubject('카이')).toBe('카이가');
  });

  it('adds 이(가) when the word does not end in a Hangul syllable', () => {
    expect(withSubject('Kai')).toBe('Kai이(가)');
    expect(withSubject('')).toBe('이(가)');
  });
});

describe('withTopic and withAnd', () => {
  it('add 는 or 은, and 와 or 과, by the last syllable', () => {
    // Arrange / Act / Assert
    expect(withTopic('함께 훈련')).toBe('함께 훈련은');
    expect(withTopic('휴식 지시')).toBe('휴식 지시는');
    expect(withAnd('상담')).toBe('상담과');
    expect(withAnd('휴식 지시')).toBe('휴식 지시와');
  });

  it('add both forms when the word does not end in a Hangul syllable', () => {
    // Arrange / Act / Assert
    expect(withTopic('AUTO')).toBe('AUTO은(는)');
    expect(withAnd('AUTO')).toBe('AUTO과(와)');
  });
});

describe('withMeans', () => {
  it('adds 로 after a vowel or a final ㄹ, and 으로 after any other final consonant', () => {
    // Arrange / Act / Assert
    expect(withMeans('상담')).toBe('상담으로');
    expect(withMeans('함께 훈련')).toBe('함께 훈련으로');
    expect(withMeans('식사 챙기기')).toBe('식사 챙기기로');
    expect(withMeans('야간 순찰')).toBe('야간 순찰로');
  });

  it('adds both forms when the word does not end in a Hangul syllable', () => {
    // Arrange / Act / Assert
    expect(withMeans('AUTO')).toBe('AUTO(으)로');
  });
});

describe('keepQuotesWhole', () => {
  it('joins the words inside each 「…」 with no-break spaces and leaves the rest alone', () => {
    // Arrange
    const NBSP = '\u00a0';

    // Act / Assert
    expect(keepQuotesWhole('과열되면 「과열 진정」으로 풀어 준다.')).toBe(`과열되면 「과열${NBSP}진정」으로 풀어 준다.`);
    expect(keepQuotesWhole('「첫 과열」 뒤 「케어 방 처음」')).toBe(`「첫${NBSP}과열」 뒤 「케어${NBSP}방${NBSP}처음」`);
    expect(keepQuotesWhole('괄호 없는 줄은 그대로')).toBe('괄호 없는 줄은 그대로');
    expect(keepQuotesWhole('닫히지 않은 「괄호 그대로')).toBe('닫히지 않은 「괄호 그대로');
    expect(keepQuotesWhole('「과열 진정」').length).toBe('「과열 진정」'.length);
  });
});

describe('breakAfterLastSentence', () => {
  it('breaks the line after its last sentence, and leaves one sentence alone', () => {
    // Arrange / Act / Assert
    expect(breakAfterLastSentence('서류는 나중에 해. 케어 방에서 기다린다.')).toBe('서류는 나중에 해.\n케어 방에서 기다린다.');
    expect(breakAfterLastSentence('한결, 잠깐 케어 방으로. 보여 줄 게 있다.')).toBe('한결, 잠깐 케어 방으로.\n보여 줄 게 있다.');
    expect(breakAfterLastSentence('하나. 둘? 셋!')).toBe('하나. 둘?\n셋!');
    expect(breakAfterLastSentence('케어 방에 와 봐.')).toBe('케어 방에 와 봐.');
    expect(breakAfterLastSentence('끝에 공백. ')).toBe('끝에 공백. ');
  });
});
