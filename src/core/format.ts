// How sizes are written for the player (the content and app downloads), and the Korean particle
// after a name (josa). Pure: no Phaser.

const KB = 1024;
const MB = 1024 * 1024;

/**
 * A byte count as the player reads it: whole kilobytes under 1 MB ('512 KB'; anything under 1 KB
 * that is not empty is '1 KB'), megabytes with one decimal from there ('23.4 MB').
 * @example formatBytes(24_536_679) // '23.4 MB'
 */
export function formatBytes(bytes: number): string {
  const n = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (n === 0) return '0 KB';
  // 1023.5 KB and up would round to '1024 KB': it is shown as megabytes instead.
  if (Math.round(n / KB) < KB) return `${Math.max(1, Math.round(n / KB))} KB`;
  return `${(n / MB).toFixed(1)} MB`;
}

/**
 * How far a download is, as '12.3 / 23.4 MB': both numbers in the total's unit, so the line does
 * not change its unit halfway.
 * @example formatProgress(12_897_485, 24_536_679) // '12.3 / 23.4 MB'
 */
export function formatProgress(done: number, total: number): string {
  const t = Number.isFinite(total) && total > 0 ? total : 0;
  const d = Math.min(Math.max(Number.isFinite(done) ? done : 0, 0), t);
  if (Math.round(t / KB) < KB) return `${Math.round(d / KB)} / ${formatBytes(t)}`;
  return `${(d / MB).toFixed(1)} / ${(t / MB).toFixed(1)} MB`;
}

/** A download's percentage, 0..100, whole; 0 when the total is unknown. */
export function percent(done: number, total: number): number {
  if (!(total > 0) || !(done > 0)) return 0;
  return Math.min(100, Math.floor((done * 100) / total));
}

/**
 * A change in a gauge as the player reads it: '+n' from 0 up, '−n' below 0, with the minus sign
 * U+2212 rather than a hyphen, so the reward panel, the 새 결속 장면 call and the care buttons write
 * the same 히트 and 호감도 change the same way.
 * @example signed(10) // '+10'
 * @example signed(-34) // '−34'
 */
export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `−${-n}`;
}

/** The particle pairs josa() picks from: the first after a final consonant, the second after a vowel. */
export type JosaPair = '은는' | '이가' | '을를' | '과와' | '으로로';

/**
 * `word` with the particle of `pair` that fits its last syllable: 은 / 이 / 을 / 과 / 으로 after a
 * final consonant (받침), 는 / 가 / 를 / 와 / 로 after a vowel; 으로로 takes 로 after ㄹ too. A word
 * that does not end in a Hangul syllable (a Latin letter, a digit) gets the vowel form.
 * @example josa('강태호', '이가') // '강태호가'
 * @example josa('백이준', '은는') // '백이준은'
 */
export function josa(word: string, pair: JosaPair): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const hangul = code >= 0 && code <= 11171;
  const final = hangul ? code % 28 : 0;
  const [withFinal, withVowel] = pair === '으로로' ? ['으로', '로'] : [pair[0], pair[1]];
  const consonant = final !== 0 && !(pair === '으로로' && final === 8);
  return word + (consonant ? withFinal : withVowel);
}
