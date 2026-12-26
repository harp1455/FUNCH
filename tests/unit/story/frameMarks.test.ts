// Vitest: the frame (틀) lines of a script md (src/core/frameMarks.ts frameMarksOf): which scripts of
// a file still have ✎ lines to write, by id and 1-based file line. Every md here also goes through
// the game's parser first, as the content publish does (uploadScripts.ts), so a fixture that the
// parser would refuse fails loudly instead of testing nothing.
import { describe, expect, it } from 'vitest';
import { FRAME_MARK, frameMarksOf } from '../../../src/core/frameMarks';
import { parseScriptsMd } from '../../../src/core/scriptMd';

const CAST = { 태호: 'taeho', 이준: 'ijun', 무진: 'mujin' };

/** The md's frames, after the game's parser has read it (it throws on an md the game would refuse). */
function framesOf(md: string): ReturnType<typeof frameMarksOf> {
  parseScriptsMd(md, { file: 'frame.md', cast: CAST });
  return frameMarksOf(md);
}

/** The 1-based file lines of `md` whose text holds `part`. */
function rowsWith(md: string, part: string): number[] {
  return md.split(/\r?\n/).flatMap((r, i) => (r.includes(part) ? [i + 1] : []));
}

/** One frame: a bond scene's header (bullets only), then a body of every counted kind of line. */
const BOND = [
  '# 태호 결속 1단계 「밤 운동」 틀', //                   1
  '', //                                                    2
  '- 스크립트 ID: `taeho_bond_1`', //                       3
  '- 상태: 틀', //                                          4
  '- 목표: ✎ 태호가 먼저 다가온다', //                      5  header: never counts
  '', //                                                    6
  '---', //                                                 7
  '', //                                                    8
  '[배경: 숙소 공용실, 밤 11시]', //                         9
  '[메모: ✎ 바벨 소리로 시작. 그림 주문은 나중에]', //        10 a note: never counts
  '[효과음: ✎ 바벨 내려놓는 소리]', //                      11 a sound cue: never counts
  '[음악: ]', //                                            12
  '✎1 담당관의 시선이 손끝에 머문다.', //                    13 narration
  '**태호:** ✎2 늦게까지 뭐 하냐고 묻는다.', //              14 speech
  '"✎3 잠이 안 온다고 답한다."', //                          15 the player's line
  '[연출: ✎ 짧은 정적]', //                                  16 a caption
  '**태호:** 그럼 같이 하든가.', //                          17 written: no mark
  '', //                                                    18
  '> **선택지 (✎ 태호의 제안)**', //                         19 a choice head, never shown: never counts
  '> 1. ✎ 같이 한다 → 태호 호감도 +1', //                     20 a choice option
  '> 2. 돌아간다', //                                        21
  '', //                                                    22
  '**태호:** ✎4 웃는다.', //                                 23
  '[장면 끝]', //                                           24
  '',
].join('\n');

describe('frameMarksOf', () => {
  it('is the pencil mark U+270E', () => {
    expect(FRAME_MARK).toBe('\u270E');
  });

  it('lists the body lines with ✎ of a single script, by file line', () => {
    // Act
    const frames = framesOf(BOND);

    // Assert: narration, speech, the player's quoted line, a caption, a choice option, speech again
    expect(frames).toEqual([{ id: 'taeho_bond_1', lines: [13, 14, 15, 16, 20, 23] }]);
  });

  it('never counts the header, nor a [메모], [효과음] or [음악] row, nor a choice head', () => {
    // Act
    const counted = new Set(framesOf(BOND)[0].lines);

    // Assert: every ✎ row the frame has, but these
    expect(rowsWith(BOND, FRAME_MARK).filter((r) => !counted.has(r))).toEqual([5, 10, 11, 19]);
  });

  it('gives no frames for a finished script, nor for one with ✎ in notes and header only', () => {
    // Arrange
    const kept = new Set([5, 10, 11, 19]);
    const finished = BOND.split('\n').map((r, i) => (kept.has(i + 1) ? r : r.replace(/✎\d?\s*/, ''))).join('\n');

    // Act / Assert
    expect(rowsWith(finished, FRAME_MARK)).toEqual([...kept]);
    expect(framesOf(finished)).toEqual([]);
  });

  it('parts the scripts of one file at each --- and ## 제목 (`id`), never counting a heading, leaving out the ones with no ✎ line', () => {
    // Arrange: mujin_b's heading has ✎ (a title on screen, which FORMAT.md forbids), its body has none
    const md = [
      '# 무진 장면 「늑대」', //                  1
      '', //                                     2
      '- 스크립트 ID: `mujin_a`', //              3
      '', //                                     4
      '---', //                                  5
      '', //                                     6
      '**무진:** ✎1 아무 일이나 시켜 달라고 고집한다.', // 7
      '[장면 끝]', //                             8
      '', //                                     9
      '---', //                                  10
      '', //                                     11
      '## 다 쓴 장면 ✎ (`mujin_b`)', //           12
      '', //                                     13
      '**무진:** 다 썼다.', //                     14
      '[장면 끝]', //                             15
      '', //                                     16
      '---', //                                  17
      '', //                                     18
      '## 늑대의 체온 (`mujin_c`)', //            19
      '', //                                     20
      '✎ 담당관이 다가간다.', //                   21
      '**이준:** ✎ 말린다.', //                    22
      '[장면 끝 ✎ 다음 장면은 나중에]', //          23
      '',
    ].join('\n');

    // Act
    const frames = framesOf(md);

    // Assert
    expect(frames).toEqual([{ id: 'mujin_a', lines: [7] }, { id: 'mujin_c', lines: [21, 22, 23] }]);
  });

  it('counts the same file lines in a CRLF file', () => {
    // Arrange
    const crlf = BOND.replace(/\n/g, '\r\n');

    // Act / Assert
    expect(framesOf(crlf)).toEqual(framesOf(BOND));
  });

  it('gives [] for an md the parser would refuse, instead of naming a wrong id', () => {
    // Arrange: no header id; no `---` at all
    const noId = BOND.replace('- 스크립트 ID: `taeho_bond_1`', '- 아이디 없음');
    const noBody = '# 제목\n\n- 스크립트 ID: `x`\n\n✎ 줄\n';

    // Act / Assert
    expect(frameMarksOf(noId)).toEqual([]);
    expect(frameMarksOf(noBody)).toEqual([]);
  });
});
