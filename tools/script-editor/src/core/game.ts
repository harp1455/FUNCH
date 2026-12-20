// Export to the game's script format (spec §5, docs/handoff/03-content-pack-format.md §4).
// The game cannot jump from a normal line, so branches cannot re-join: after a choice, each
// branch gets its own copy of the lines that follow the join.
import { LIMITS, u16 } from './count';
import type { Item, ScriptDoc } from './model';
import { castOf, type Settings } from './settings';

/** Copied from the game's src/core/types.ts (PR #2 branch). Keep in step with it. */
export type ScriptLine = {
  speaker?: string;
  text: string;
  bg?: string;
  cg?: string;
  portrait?: { char: string; pose?: string; pos: 'left' | 'center' | 'right' }[];
  choice?: { text: string; goto: number; set?: string[]; affection?: { char: string; delta: number } }[];
  end?: boolean;
};

export type WarningCode = 'overLimit' | 'tempKey' | 'unknownSpeaker' | 'multiAffection' | 'emptyPath' | 'big' | 'noScriptId' | 'dropped';
/** Something to check before using the export. `itemId` points at the editor row when there is one. */
export type Warning = { scriptId: string; itemId: string | null; code: WarningCode; detail: string };

/** A choice's effect text, read: `이름 호감도 ±N`, `플래그 a b`, anything else kept in `rest`. */
export type Effects = { affection: { name: string; delta: number }[]; flags: string[]; rest: string[] };

const RE_AFFECTION = /^(.+?)\s*호감도\s*([+-−]?\d+)$/;

/** Reads the text after ` → ` on a choice option. @example parseEffects('이준 호감도 +1') */
export function parseEffects(raw: string | null): Effects {
  const out: Effects = { affection: [], flags: [], rest: [] };
  if (!raw) return out;
  for (const part of raw.split(',').map(p => p.trim()).filter(Boolean)) {
    let m: RegExpExecArray | null;
    if (part.startsWith('플래그')) out.flags.push(...part.slice(3).trim().split(/\s+/).filter(Boolean));
    else if ((m = RE_AFFECTION.exec(part))) out.affection.push({ name: m[1].trim(), delta: Number(m[2].replace('−', '-')) });
    else out.rest.push(part);
  }
  return out;
}

const BIG = 500;
const HARD_CAP = 20_000;

type Portrait = NonNullable<ScriptLine['portrait']>;
type Cont = { items: Item[]; i: number };
type St = { prev: number | null; cast: Portrait; bg?: string; cg?: string };
type Ctx = { out: ScriptLine[]; warn: (itemId: string | null, code: WarningCode, detail: string) => void; s: Settings; temp: Map<string, string> };

const unquote = (t: string) => (/^["“].*["”]$/.test(t) ? t.slice(1, -1) : t);

function emit(ctx: Ctx, st: St, line: ScriptLine): void {
  if (ctx.out.length >= HARD_CAP) throw new Error(`게임용 줄이 ${HARD_CAP}줄을 넘었습니다. 선택지 뒤 합류가 너무 많습니다.`);
  if (st.bg !== undefined) line.bg = st.bg;
  if (st.cg !== undefined) line.cg = st.cg;
  st.bg = undefined;
  st.cg = undefined;
  if (st.cast.length && !line.portrait) line.portrait = st.cast.map(p => ({ ...p }));
  ctx.out.push(line);
  st.prev = ctx.out.length - 1;
}

function endPath(ctx: Ctx, st: St): void {
  if (st.prev === null) {
    ctx.warn(null, 'emptyPath', '선택지 뒤에 이어지는 줄이 없어 "…" 줄을 넣었습니다');
    emit(ctx, st, { text: '…' });
  }
  ctx.out[st.prev!].end = true;
}

function checkText(ctx: Ctx, item: Item, text: string): void {
  const n = u16(text);
  if (n > LIMITS.text.max) ctx.warn(item.id, 'overLimit', `${n}자 (최대 ${LIMITS.text.max}): ${text.slice(0, 20)}…`);
}

function run(ctx: Ctx, items: Item[], start: number, tail: Cont[], st: St): void {
  for (let j = start; j < items.length; j++) {
    const it = items[j];
    switch (it.kind) {
      case 'speech': {
        checkText(ctx, it, it.text);
        if (u16(it.speaker) > LIMITS.speaker.max) ctx.warn(it.id, 'overLimit', `이름표 ${it.speaker} (최대 ${LIMITS.speaker.max}자)`);
        const c = castOf(ctx.s, it.speaker);
        if (c) st.cast = [{ char: c.charId, pos: 'center' }];
        emit(ctx, st, { speaker: it.speaker, text: it.text });
        break;
      }
      case 'player':
        checkText(ctx, it, it.text);
        emit(ctx, st, { speaker: '{{user}}', text: it.text });
        break;
      case 'narration':
        checkText(ctx, it, it.text);
        emit(ctx, st, { text: it.text });
        break;
      case 'direction': {
        const key = ctx.s.artKeys[it.text];
        if (it.tag === '배경') {
          st.cast = [];
          st.cg = undefined;
          if (key) st.bg = key;
          else {
            let t = ctx.temp.get(it.text);
            if (!t) {
              t = `bg_todo_${ctx.temp.size + 1}`;
              ctx.temp.set(it.text, t);
              ctx.warn(it.id, 'tempKey', `배경 "${it.text}" → 임시 키 ${t}`);
            }
            st.bg = t;
          }
        } else if (it.tag === '시스템') {
          emit(ctx, st, { text: it.text });
        } else if (key?.startsWith('cg_')) {
          st.cg = key;
        } else if (key === '닫기') {
          st.cg = '';
        } else {
          ctx.warn(it.id, 'dropped', `[${it.tag}] "${it.text}"는 게임용에서 빠집니다`);
        }
        break;
      }
      case 'flow':
        endPath(ctx, st);
        return;
      case 'memo':
        break;
      case 'choice': {
        let at = st.prev;
        if (at === null || ctx.out[at].choice || st.bg !== undefined || st.cg !== undefined) {
          emit(ctx, st, { text: '…' });
          at = st.prev!;
        }
        const host = ctx.out[at];
        const rest: Cont[] = [{ items, i: j + 1 }, ...tail];
        let shared: number | null = null;
        const picks: NonNullable<ScriptLine['choice']> = [];
        for (const o of it.options) {
          const text = unquote(o.text);
          if (u16(text) > LIMITS.choice.max) ctx.warn(it.id, 'overLimit', `선택지 ${u16(text)}자 (최대 ${LIMITS.choice.max}): ${text}`);
          const fx = parseEffects(o.effects);
          const pick: NonNullable<ScriptLine['choice']>[number] = { text, goto: -1 };
          if (fx.flags.length) pick.set = fx.flags;
          if (fx.affection.length) {
            const a = fx.affection[0];
            const c = castOf(ctx.s, a.name);
            if (!c) ctx.warn(it.id, 'unknownSpeaker', `호감도 대상 "${a.name}"이 등장인물 표에 없습니다`);
            pick.affection = { char: c?.charId ?? a.name, delta: a.delta };
            if (fx.affection.length > 1) ctx.warn(it.id, 'multiAffection', `선택지 "${text}": 호감도는 첫째만 내보냅니다`);
          }
          picks.push(pick);
          const branchSt: St = { prev: null, cast: st.cast, bg: st.bg, cg: st.cg };
          if (o.branch && o.branch.length) {
            pick.goto = ctx.out.length;
            run(ctx, o.branch, 0, rest, branchSt);
          } else {
            if (shared === null) {
              shared = ctx.out.length;
              run(ctx, items, j + 1, tail, branchSt);
            }
            pick.goto = shared;
          }
        }
        host.choice = picks;
        return;
      }
    }
  }
  const [next, ...more] = tail;
  if (next) run(ctx, next.items, next.i, more, st);
  else endPath(ctx, st);
}

/**
 * Converts every script in the file to `ScriptLine[]`, keyed by script id (like the game's
 * data/base/scripts.json), plus the warnings to look at first. Rules: spec §5.
 * @example const { scripts, warnings } = toGame(doc, settings);
 */
export function toGame(doc: ScriptDoc, s: Settings): { scripts: Record<string, ScriptLine[]>; warnings: Warning[] } {
  const scripts: Record<string, ScriptLine[]> = {};
  const warnings: Warning[] = [];
  const temp = new Map<string, string>();
  doc.scripts.forEach((script, n) => {
    const scriptId = script.scriptId ?? `script_${n + 1}`;
    const warn = (itemId: string | null, code: WarningCode, detail: string) => warnings.push({ scriptId, itemId, code, detail });
    if (!script.scriptId) warn(null, 'noScriptId', `대본 ${n + 1}에 ID가 없어 ${scriptId}로 내보냅니다`);
    const ctx: Ctx = { out: [], warn, s, temp };
    if (script.items.length) run(ctx, script.items, 0, [], { prev: null, cast: [] });
    // speakers not in the cast table (??? and the like are fine, but worth a look)
    const unknown = new Set(ctx.out.filter(l => l.speaker && l.speaker !== '{{user}}' && !castOf(s, l.speaker)).map(l => l.speaker!));
    for (const name of unknown) warn(null, 'unknownSpeaker', `화자 "${name}"는 등장인물 표에 없어 스탠딩 없이 나갑니다`);
    if (ctx.out.length > BIG) warn(null, 'big', `${ctx.out.length}줄: 합류 복사로 길어졌습니다`);
    scripts[scriptId] = ctx.out;
  });
  return { scripts, warnings };
}
