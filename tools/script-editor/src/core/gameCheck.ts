// "Game check": reads the document with the game's own md parser (src/vendor/game, copied from the
// game) and, when the game would stop on a line, says which row and why, in Korean.
import type { ScriptDoc } from './model';
import { serializeMapped, type Owner } from './serialize';
import type { Settings } from './settings';
import { parseScriptsMd, ScriptMdError } from '../vendor/game/scriptMd';

/** The game reads every script, or stops at one line: md line, its text, why, and the row that wrote it. */
export type GameCheck =
  | { ok: true; scripts: { id: string; lines: number }[] }
  | { ok: false; line: number; text: string; message: string; detail: string; at: Owner | null };

/** The game's PACK_LIMITS.choices (src/core/content.ts). */
export const MAX_CHOICES = 3;

/** The game's choice head line (src/vendor/game/scriptMd.ts CHOICE_HEAD), tested on the trimmed line. */
const CHOICE_HEAD = /^>\s*\*\*선택지[^*]*\*\*$/;

/** Speaker label (every name of a cast entry) to character id, as the game parser wants it. */
export function castMap(settings: Settings): Record<string, string> {
  const m: Record<string, string> = {};
  for (const c of settings.cast) for (const n of c.names) if (n.trim() !== '') m[n.trim()] = c.charId;
  return m;
}

/** The game parser's English message, in plain Korean (first match wins). */
const KO: [RegExp, string][] = [
  [/^a memo line the game cannot show/, '게임은 메모 줄(- < | ``` 로 시작하는 줄)을 보여 줄 수 없습니다. 지우거나 대사·지문으로 바꾸세요.'],
  [/^a heading in the body without a `---`/, '본문의 ## 제목 앞에는 --- 줄이 있어야 합니다.'],
  [/^a heading in the body/, '본문에 # 제목 줄이 있습니다. 제목은 머리말에 둡니다.'],
  [/^a ">" line outside a choice block/, '선택지 밖에 > 로 시작하는 줄이 있습니다.'],
  [/^text after the scene end line/, '장면 끝 줄 뒤에 줄이 더 있습니다.'],
  [/^a choice block with no line before it/, '선택지 바로 앞에 대사나 지문이 있어야 합니다. 갈래의 첫 줄이나 장면 첫 줄에는 선택지를 둘 수 없습니다.'],
  [/^two choice blocks on one line/, '선택지 두 개가 붙어 있습니다. 사이에 대사나 지문을 한 줄 넣으세요.'],
  [/^not a choice option/, '선택지 머리 아래에는 "> 1. 문장" 줄만 올 수 있습니다.'],
  [/^option \d+ out of order/, '선택지 번호가 1, 2, 3 순서가 아닙니다.'],
  [/^unknown name '(.+)' in a choice effect/, '등장인물 표에 없는 이름입니다: $1. 설정에서 이름을 더하거나 효과를 고치세요.'],
  [/^unknown name '(.+)' in \[(등장|퇴장): …\]/, '[$2] 줄에 등장인물 표에 없는 이름이 있습니다: $1. 등장인물 이름이나 별칭을 쉼표로 나눠 씁니다(퇴장은 "모두"도 됨).'],
  [/^unknown name '(.+)' in \[모습: …\]/, '[모습] 줄에 등장인물 표에 없는 이름이 있습니다: $1.'],
  [/^unknown look '(.+)' in/, '[모습] 줄에 모르는 모습이 있습니다: $1. 기본, 수인, 또는 그림 이름의 뒷부분(예: beast_smile)을 씁니다.'],
  [/^\[모습: …\] takes a name and a look/, '[모습] 줄은 "무진 수인"처럼 이름, 빈칸, 모습 순서로 씁니다.'],
  [/^\[CG: …\] takes a picture key/, '[CG] 줄에는 cg_로 시작하는 그림 키나 "닫기"만 씁니다. 그림 설명은 화면에 나오지 않는 [메모]에 적습니다.'],
  [/^a second 호감도 part/, '선택지 하나에 호감도는 하나만 둘 수 있습니다.'],
  [/^a choice effect part after → must read/, '효과는 "이름 호감도 +1"이나 "플래그 이름" 모양으로 씁니다.'],
  [/^a choice option with no text/, '글자 없는 선택지가 있습니다.'],
  [/^a choice block with no options/, '항목이 없는 선택지입니다.'],
  [/^\((\d+) 선택\) but the choice has/, '$1번 선택지는 없습니다.'],
  [/^\((\d+) 선택\) twice/, '$1번 갈래가 두 번 있습니다.'],
  [/with no choice block before it/, '앞에 선택지가 없는 갈래·합류 표시입니다.'],
  [/^\(합류\) twice|^\(\d+ 선택\) after \(합류\)/, '합류 뒤에 또 갈래나 합류가 있습니다.'],
  [/^갈래 없는 선택지 뒤 \(합류\)/, '갈래가 없는 선택지에는 합류를 두지 않습니다. 선택지 설정에서 합류를 끄세요.'],
  [/^지시문이 다음 줄 없이|^a directive with no line after it/, '배경·연출 바로 뒤에 대사나 지문이 있어야 합니다. 선택지·갈래·합류 바로 앞이나 대본 끝에는 둘 수 없습니다.'],
  [/^a directive must read/, '[ ] 줄은 [이름: 글] 모양이거나 [장면 끝 …], [→ …] 이어야 합니다.'],
  [/^two directives on one line/, '[ ] 줄 두 개가 한 줄에 붙어 있습니다. 한 줄에 하나씩 나눠 쓰세요.'],
  [/^a directive with no text/, '[이름: ] 안에 글이 없습니다.'],
  [/^the scene end with no line before it/, '장면 끝 앞에 대사나 지문이 없습니다.'],
  [/^branch \((\d+) 선택\) has no line/, '$1번 갈래가 비어 있는데 이어질 합류가 없습니다. 갈래에 줄을 쓰거나 합류를 켜세요.'],
  [/^the scene ends where option (\d+)/, '$1번 선택지가 합류할 자리에서 장면이 끝납니다. 그 선택지에 갈래를 만드세요.'],
  [/^the scene ends right after the choice block/, '선택지 바로 뒤에서 장면이 끝납니다.'],
  [/^a speaker line with no text/, '이름만 있고 대사가 없습니다.'],
  [/^a quoted line with no text/, '따옴표 안에 대사가 없습니다.'],
  [/^a "\*\*" in a narration line/, '지문 안에 ** 가 있습니다. 대사는 "**이름:** 대사" 모양입니다.'],
  [/^the \(합류\) of the choice at line \d+ has no line after it/, '합류 뒤에 줄이 없습니다.'],
  [/^the choice block of line \d+ has nothing after it/, '선택지 뒤에 이어지는 줄이 없습니다.'],
  [/has nowhere to go/, '갈 곳이 없는 선택지가 있습니다. 갈래를 만들거나 합류를 켜세요.'],
  [/^the choice block of line \d+ has no \(합류\)/, '갈래가 이어지는데 합류 표시가 없습니다. 선택지 설정에서 합류를 켜세요.'],
  [/^option (\d+) of the choice at line \d+ has no \(\d+ 선택\) branch/, '$1번 선택지에 갈래가 없습니다.'],
  [/^no `---` line closing the header/, '머리말을 닫는 --- 줄이 없습니다.'],
  [/^the header has no `스크립트 ID`/, '머리말에 스크립트 ID가 없습니다. 예: - 스크립트 ID: `ch1_intro`'],
  [/^a `---` line in the body/, '본문의 --- 줄 다음에는 "## 제목 (`id`)" 줄이 와야 합니다.'],
  [/^a script heading without its id/, '## 제목 끝에 (`id`)가 없습니다.'],
  [/^script id '.+' used twice/, '같은 스크립트 ID를 두 번 썼습니다.'],
  [/^the script has no lines/, '대본에 줄이 없습니다.'],
];

/** One game parser message in Korean; an unknown one gets a plain fallback. */
export function explain(what: string): string {
  for (const [re, ko] of KO) {
    const m = re.exec(what);
    if (m) return ko.replace(/\$(\d)/g, (_, k: string) => m[Number(k)] ?? '');
  }
  return '게임이 이 줄을 읽지 못합니다.';
}

/**
 * Reads the document as the game would. On a stop, `at` is the row that wrote that line, or the
 * nearest row above it (null in the header).
 * @example const r = checkForGame(doc, settings); if (!r.ok) jumpTo(r.at)
 */
export function checkForGame(doc: ScriptDoc, settings: Settings): GameCheck {
  const { md, owners } = serializeMapped(doc);
  try {
    const scripts = parseScriptsMd(md, { file: 'md', cast: castMap(settings) });
    // the game's pack check (validatePack, PACK_LIMITS.choices): the story screen shows at most 3 choices.
    // Counted on what the game read, not on the editor's rows, so no spelling slips past (review M-09).
    const counts = scripts.flatMap(s => s.lines.flatMap(l => (l.choice ? [l.choice.length] : [])));
    const k = counts.findIndex(n => n > MAX_CHOICES);
    if (k >= 0) {
      // the game reads choices in md order, so its k-th choice is the k-th choice head line of the body
      const rows = md.split('\n');
      let seen = -1, line = 0;
      for (let j = doc.header.length; j < rows.length && !line; j++) if (CHOICE_HEAD.test(rows[j].trim()) && ++seen === k) line = j + 1;
      return {
        ok: false, line, text: rows[line - 1] ?? '', at: owners[line - 1] ?? null,
        message: `선택지는 ${MAX_CHOICES}개까지입니다 (게임 화면 제한). 이 선택지는 ${counts[k]}개입니다.`,
        detail: `${counts[k]} choices, at most ${MAX_CHOICES} (validatePack)`,
      };
    }
    return { ok: true, scripts: scripts.map((s) => ({ id: s.id, lines: s.lines.length })) };
  } catch (e) {
    if (!(e instanceof ScriptMdError)) throw e;
    const m = /^md:(\d+): ([\s\S]*)$/.exec(e.message);
    const line = m ? Number(m[1]) : 1;
    const detail = m ? m[2] : e.message;
    const rows = md.split('\n');
    let k = Math.min(Math.max(line - 1, 0), rows.length - 1);
    let at: Owner | null = null;
    for (let j = k; j >= 0 && j >= doc.header.length; j--) {
      if (owners[j]) { at = owners[j]; break; }
    }
    while (k > 0 && rows[k].trim() === '') k--;
    return { ok: false, line, text: rows[k] ?? '', message: explain(detail), detail, at };
  }
}
