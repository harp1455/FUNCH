// The protagonist in script text (R24: a blank character the player names). Scripts stay raw and
// carry two placeholders; the story screen fills them at display time:
//   {{user}}   the player's name (progress.playerName) — the honorific when no name is set
//   {{title}}  the honorific, config meta.playerTitle ("담당관")
// Both work in a line's text, its speaker (a line the protagonist speaks) and its choice texts.
// A writer avoids a particle right after a placeholder (은/는, 이/가 depend on the name's last
// syllable): "{{user}}, …", "{{title}} 일지" read right with any name. Pure: no Phaser.
import type { ScriptLine } from './types';

/** A line's `speaker` when the protagonist speaks: the name plate then shows the player's name. */
export const PLAYER_SPEAKER = '{{user}}';

/** Who the protagonist is: the name the player gave and the honorific others use. */
export type PlayerNames = { name: string; title: string };

const PLACEHOLDER = /\{\{(user|title)\}\}/g;

/**
 * `s` with every `{{user}}` replaced by the name (the honorific when the name is empty or blank)
 * and every `{{title}}` by the honorific. One pass, so a name is inserted literally, even one
 * that looks like a placeholder.
 * @example fillNames('왔구나, {{user}}.', { name: '한결', title: '담당관' }) // '왔구나, 한결.'
 */
export function fillNames(s: string, who: PlayerNames): string {
  const name = who.name.trim() === '' ? who.title : who.name;
  return s.replace(PLACEHOLDER, (_m, key: string) => (key === 'user' ? name : who.title));
}

/**
 * A script line as the player sees it: text, speaker, direction and choice texts with the names filled in.
 * Returns a new line; the script's own line is never changed.
 * @example box.show(personalizeLine(current(cur, pack), { name: progress.playerName, title: ctx.playerTitle }))
 */
export function personalizeLine(line: ScriptLine, who: PlayerNames): ScriptLine {
  const out: ScriptLine = { ...line, text: fillNames(line.text, who) };
  if (line.speaker !== undefined) out.speaker = fillNames(line.speaker, who);
  if (line.direction !== undefined) out.direction = fillNames(line.direction, who);
  if (line.choice) out.choice = line.choice.map((c) => ({ ...c, text: fillNames(c.text, who) }));
  return out;
}

/** The first and last precomposed Hangul syllables (가 to 힣), and how many endings each initial-vowel pair has. */
const HANGUL = { first: 0xac00, last: 0xd7a3, finals: 28 } as const;

/**
 * `word` followed by the subject particle its last syllable takes: 가 after a vowel, 이 after a final
 * consonant (받침). A word that does not end in a Hangul syllable gets 이(가).
 * @example withSubject('강태호') // '강태호가'
 * @example withSubject('백이준') // '백이준이'
 */
export function withSubject(word: string): string {
  const end = word.trimEnd(), code = end.codePointAt(end.length - 1) ?? 0;
  if (code < HANGUL.first || code > HANGUL.last) return `${word}이(가)`;
  return `${word}${(code - HANGUL.first) % HANGUL.finals === 0 ? '가' : '이'}`;
}

/**
 * `word` followed by `vowel` when its last syllable ends in a vowel, `consonant` when it has a final
 * consonant (받침), and `consonant(vowel)` when it does not end in a Hangul syllable (as withSubject).
 */
function withParticle(word: string, vowel: string, consonant: string): string {
  const end = word.trimEnd(), code = end.codePointAt(end.length - 1) ?? 0;
  if (code < HANGUL.first || code > HANGUL.last) return `${word}${consonant}(${vowel})`;
  return `${word}${(code - HANGUL.first) % HANGUL.finals === 0 ? vowel : consonant}`;
}

/**
 * `word` followed by the topic particle its last syllable takes: 는 after a vowel, 은 after a final
 * consonant. A word that does not end in a Hangul syllable gets 은(는).
 * @example withTopic('함께 훈련') // '함께 훈련은'
 * @example withTopic('휴식 지시') // '휴식 지시는'
 */
export function withTopic(word: string): string {
  return withParticle(word, '는', '은');
}

/**
 * `word` followed by the particle that joins it to the next ("and"): 와 after a vowel, 과 after a
 * final consonant. A word that does not end in a Hangul syllable gets 과(와).
 * @example `${withAnd('상담')} 식사` // '상담과 식사'
 * @example `${withAnd('휴식 지시')} 상담` // '휴식 지시와 상담'
 */
export function withAnd(word: string): string {
  return withParticle(word, '와', '과');
}

/** The final consonant ㄹ's index among a Hangul syllable's endings (withMeans: ㄹ takes 로, as a vowel does). */
const FINAL_RIEUL = 8;

/**
 * `word` followed by the particle of means ("by", "through"): 로 after a vowel or a final ㄹ, 으로
 * after any other final consonant. A word that does not end in a Hangul syllable gets (으)로.
 * @example withMeans('상담') // '상담으로'
 * @example withMeans('식사 챙기기') // '식사 챙기기로'
 */
export function withMeans(word: string): string {
  const end = word.trimEnd(), code = end.codePointAt(end.length - 1) ?? 0;
  if (code < HANGUL.first || code > HANGUL.last) return `${word}(으)로`;
  const final = (code - HANGUL.first) % HANGUL.finals;
  return `${word}${final === 0 || final === FINAL_RIEUL ? '로' : '으로'}`;
}

/**
 * `s` with the spaces inside each 「…」 made no-break spaces (U+00A0), so a word wrap never splits a
 * name in corner brackets, such as a button's name, across two lines. Nothing else changes.
 * @example keepQuotesWhole('과열되면 「과열 진정」으로 풀어 준다.') // '과열되면 「과열\u00a0진정」으로 풀어 준다.'
 */
export function keepQuotesWhole(s: string): string {
  return s.replace(/「[^」]*」/g, (q) => q.replaceAll(' ', '\u00a0'));
}

/**
 * `s` with a line break in place of the space after its last sentence (after ". ", "? " or "! "),
 * or `s` itself with only one sentence: a short speech panel whose line wraps breaks there, so a
 * word is not left alone on its last line.
 * @example breakAfterLastSentence('서류는 나중에 해. 케어 방에서 기다린다.') // '서류는 나중에 해.\n케어 방에서 기다린다.'
 */
export function breakAfterLastSentence(s: string): string {
  const i = Math.max(...['. ', '? ', '! '].map((end) => s.trimEnd().lastIndexOf(end)));
  return i < 0 ? s : `${s.slice(0, i + 1)}\n${s.slice(i + 2)}`;
}
