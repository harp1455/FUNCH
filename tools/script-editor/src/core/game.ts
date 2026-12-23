// Pack JSON export (spec §5, revised 2026-12-20). The game reads the md itself; this JSON is only
// for a downloadable content pack. It is the game's own md reader's output (src/vendor/game, the
// same code the game runs), so a pack plays exactly as the md does in the game. The app's art
// table then swaps descriptions for image keys.
import { LIMITS, u16 } from './count';
import { castMap } from './gameCheck';
import type { ScriptDoc } from './model';
import { serialize } from './serialize';
import { castOf, type Settings } from './settings';
import { parseScriptsMd } from '../vendor/game/scriptMd';
import type { ScriptLine } from '../vendor/game/types';

export type { ScriptLine };

export type WarningCode = 'overLimit' | 'noBgKey' | 'unknownSpeaker' | 'big';
/** Something to look at before using the export. */
export type Warning = { scriptId: string; code: WarningCode; detail: string };

/** A choice's effect text, read: `이름 호감도 ±N`, `플래그 a b`, anything else kept in `rest` (the game refuses it). */
export type Effects = { affection: { name: string; delta: number }[]; flags: string[]; rest: string[] };

// the game's patterns (src/vendor/game/scriptMd.ts AFFECTION, FLAGS): a sign is required, spaces allowed
const RE_AFFECTION = /^(.+?)\s*호감도\s*([+\-−])\s*(\d+)$/;
const RE_FLAGS = /^플래그\s+(.+)$/;

/**
 * Reads the text after the arrow on a choice option, as the game does.
 * @example parseEffects('이준 호감도 + 1') // { affection: [{ name: '이준', delta: 1 }], flags: [], rest: [] }
 */
export function parseEffects(raw: string | null): Effects {
  const out: Effects = { affection: [], flags: [], rest: [] };
  if (!raw) return out;
  let body = raw.trimEnd();
  if (body.endsWith(']') && !body.includes('[')) body = body.slice(0, -1); // the older "가 [→ 이름 호감도 +1]" form
  for (const part of body.split(',').map(p => p.trim()).filter(Boolean)) {
    let m: RegExpExecArray | null;
    if ((m = RE_AFFECTION.exec(part))) out.affection.push({ name: m[1].trim(), delta: Number(`${m[2] === '−' ? '-' : m[2]}${m[3]}`) });
    else if ((m = RE_FLAGS.exec(part))) out.flags.push(...m[1].split(/\s+/));
    else out.rest.push(part);
  }
  return out;
}

const BIG = 500;

/**
 * Every script in the file as `ScriptLine[]`, keyed by script id (like the game's
 * data/base/scripts.json), plus what to look at first. Throws the game reader's ScriptMdError
 * where the game would stop (the export screen runs the game check first).
 * @example const { scripts, warnings } = toGame(doc, settings);
 */
export function toGame(doc: ScriptDoc, s: Settings): { scripts: Record<string, ScriptLine[]>; warnings: Warning[] } {
  const parsed = parseScriptsMd(serialize(doc), { file: 'md', cast: castMap(s) });
  const scripts: Record<string, ScriptLine[]> = {};
  const warnings: Warning[] = [];
  for (const p of parsed) {
    const warn = (code: WarningCode, detail: string) => warnings.push({ scriptId: p.id, code, detail });
    const noKey = new Set<string>();
    const unknown = new Set<string>();
    scripts[p.id] = p.lines.map(l => {
      const line: ScriptLine = { ...l };
      if (line.bg !== undefined) {
        const key = s.artKeys[line.bg];
        if (key) line.bg = key;
        else if (!line.bg.startsWith('bg_')) noKey.add(line.bg); // a key the script wrote itself is fine as it is
      }
      if (line.direction !== undefined) {
        const keep: string[] = [];
        for (const part of line.direction.split(' / ')) {
          const key = s.artKeys[part];
          if (key?.startsWith('cg_')) line.cg = key;
          else if (key === '닫기') line.cg = '';
          else keep.push(part);
        }
        if (keep.length) line.direction = keep.join(' / ');
        else delete line.direction;
      }
      const n = u16(line.text);
      if (n > LIMITS.text.max) warn('overLimit', `${n}자 (최대 ${LIMITS.text.max}): ${line.text.slice(0, 20)}…`);
      if (line.speaker && u16(line.speaker) > LIMITS.speaker.max) warn('overLimit', `이름표 ${line.speaker} (최대 ${LIMITS.speaker.max}자)`);
      for (const c of line.choice ?? []) {
        if (u16(c.text) > LIMITS.choice.max) warn('overLimit', `선택지 ${u16(c.text)}자 (최대 ${LIMITS.choice.max}): ${c.text}`);
      }
      if (line.speaker && line.speaker !== '{{user}}' && !castOf(s, line.speaker)) unknown.add(line.speaker);
      return line;
    });
    for (const d of noKey) warn('noBgKey', `배경 "${d}"에 그림 키가 없어 설명 그대로 나갑니다`);
    for (const name of unknown) warn('unknownSpeaker', `화자 "${name}"는 등장인물 표에 없어 스탠딩 없이 나갑니다`);
    if (scripts[p.id].length > BIG) warn('big', `${scripts[p.id].length}줄`);
  }
  return { scripts, warnings };
}
