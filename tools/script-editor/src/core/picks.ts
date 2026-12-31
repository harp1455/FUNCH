// What the directive picker offers for each kind of `[이름: 값]` line, and how a pick changes the
// value. Pure: the screen (ui/DirectiveSheet.tsx) passes in the values the device's scripts use and
// the server's picture and sound names. Spec: docs/superpowers/specs/2026-12-31-script-editor-polish-design.md §2
import type { Item, ScriptDoc } from './model';
import { PLACES } from './places';
import type { Settings } from './settings';
import sounds from '../vendor/game/sounds.json';
import { MUSIC_OFF, SOUND_NAME, soundKey } from '../vendor/game/scriptMd';
import { FRAME_MARK } from './docs';

/** A picture key `[CG: …]` takes: the game's CG_KEY (vendor/game/scriptMd.ts, not exported there). */
const CG_KEY = /^cg_[a-z0-9]+(?:_[a-z0-9]+)*$/;
/** A background picture key written as it is (FORMAT.md: `[배경: bg_office_day]`). */
const BG_KEY = /^bg_[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** A directive kind the game reads, the words under it in the kind sheet, and whether it has a list to pick from. */
export type Kind = { tag: string; hint: string; pick: boolean };

/** Every directive the game reads (tools/script-editor/FORMAT.md §2), in the kind sheet's order. */
export const KINDS: readonly Kind[] = [
  { tag: '배경', hint: '장소와 시간', pick: true },
  { tag: '등장', hint: '무대에 세움', pick: true },
  { tag: '퇴장', hint: '무대에서 내림', pick: true },
  { tag: '모습', hint: '다른 모습 그림', pick: true },
  { tag: 'CG', hint: '그림 띄우기·걷기', pick: true },
  { tag: '효과음', hint: '한 번 내는 소리', pick: true },
  { tag: '음악', hint: '틀기·끄기', pick: true },
  { tag: '화면', hint: '흔들림·번쩍', pick: true },
  { tag: '연출', hint: '자막으로 뜨는 글', pick: false },
  { tag: '시스템', hint: '시스템 알림 줄', pick: false },
  { tag: '메모', hint: '화면에 안 나옴', pick: false },
];

/** True when `tag` has a list to pick from (its row's text opens the picker, not the edit box). */
export function isPicked(tag: string): boolean {
  return KINDS.some(k => k.tag === tag.trim() && k.pick);
}

/** The directive kinds whose value may be left empty (the game keeps `[메모: ]`, `[효과음: ]`, `[음악: ]` as places to fill). */
export const MAY_BE_EMPTY: ReadonlySet<string> = new Set(['메모', '효과음', '음악']);

/** Kinds where several names are switched on and off before the value is written. */
export const TOGGLED: ReadonlySet<string> = new Set(['등장', '퇴장']);

/** The word of `[퇴장: 모두]` (the game also takes 전원). */
export const ALL_OUT = '모두';

/** The looks the game knows by a word (src/vendor/game/scriptMd.ts LOOKS). */
export const LOOK_WORDS: readonly string[] = ['기본', '수인'];

/** The words of `[화면: …]` that make a screen effect. */
export const SCREEN_WORDS: readonly string[] = ['흔들림', '번쩍'];

/** The word of `[CG: 닫기]`. */
export const CG_CLOSE = '닫기';

/** Names the device's scripts give per directive tag, the ones written last first. */
export type Used = Map<string, string[]>;

/** The server's picture and sound names (Worker GET /assets), or null without a server. */
export type Assets = { art: string[]; sound: string[] };

function walkBack(items: Item[], f: (it: Item) => void): void {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'choice') for (let k = it.options.length - 1; k >= 0; k--) { const b = it.options[k].branch; if (b) walkBack(b, f); }
    f(it);
  }
}

/**
 * Every directive value the docs use, by tag: the first doc first, each from its last line up, no
 * repeats, empty values left out. For sound cues only the sound's name is kept (not the note after it).
 * @example usedValues([doc]).get('CG') // ['cg_taeho_gym_02', 'cg_taeho_gym_01']
 */
export function usedValues(docs: ScriptDoc[]): Used {
  const out: Used = new Map();
  const add = (tag: string, v: string) => {
    if (!v) return;
    const list = out.get(tag) ?? [];
    if (!list.includes(v)) list.push(v);
    out.set(tag, list);
  };
  for (const d of docs) {
    for (let s = d.scripts.length - 1; s >= 0; s--) {
      walkBack(d.scripts[s].items, it => {
        if (it.kind !== 'direction') return;
        const tag = it.tag.trim(), v = it.text.trim();
        if (tag === '효과음' || tag === '음악') add(tag, firstWord(v) === MUSIC_OFF && tag === '음악' ? MUSIC_OFF : soundKey(v) ?? '');
        else if (TOGGLED.has(tag)) for (const n of splitNames(v)) add(tag, n);
        else add(tag, v);
      });
    }
  }
  return out;
}

/** One thing to pick: what the button says, the value it gives, and a small note under it. */
export type Pick = { label: string; value: string; note?: string };
/** A titled group of picks. */
export type PickGroup = { title: string; picks: Pick[] };

const sfxTable = (): string[] => [...new Set(Object.values(sounds.sfx))];
const musicTable = (): string[] => [...new Set(Object.values(sounds.music))];

/**
 * The groups the picker shows for a kind that picks one value (배경, CG, 효과음, 음악, 화면, and the
 * text kinds' used values). A value shows once, in the first group that has it. When the server's
 * names are known, a picture or sound the scripts use but the server lacks says so.
 */
export function groupsFor(tag: string, used: Used, assets: Assets | null): PickGroup[] {
  const t = tag.trim();
  const u = used.get(t) ?? [];
  const missing = (v: string) => (assets && !assets.art.includes(v) && !assets.sound.includes(v) ? '서버에 아직 없음' : undefined);
  const plain = (vs: readonly string[], note?: (v: string) => string | undefined): Pick[] => vs.map(v => ({ label: v, value: v, note: note?.(v) }));
  let groups: PickGroup[];
  switch (t) {
    case '배경': {
      // a place's picture key, said missing once the server's list is known and lacks it
      const placeNote = (key: string) => (assets && !assets.art.includes(key) ? `${key} · 서버에 아직 없음` : key);
      // a used value: a picture key as it is, a place word by its picture, other words say nothing (review)
      const usedNote = (v: string) => {
        const p = PLACES.find(x => x.words === v);
        return p ? placeNote(p.key) : BG_KEY.test(v) ? missing(v) : undefined;
      };
      groups = [
        { title: '대본에서 쓴 곳', picks: plain(u, usedNote) },
        { title: '그림이 있는 곳', picks: PLACES.map(p => ({ label: p.words, value: p.words, note: placeNote(p.key) })) },
        { title: '서버의 배경 그림 (키를 그대로 씀)', picks: plain((assets?.art ?? []).filter(a => a.startsWith('bg_'))) },
      ];
      break;
    }
    case 'CG':
      groups = [
        { title: '그림 걷기', picks: [{ label: CG_CLOSE, value: CG_CLOSE }] },
        { title: '서버의 CG', picks: plain((assets?.art ?? []).filter(a => a.startsWith('cg_'))) },
        // only keys the game reads (a ✎ note or a description in a frame is no CG)
        { title: '대본에서 쓴 CG', picks: plain(u.filter(v => CG_KEY.test(v)), missing) },
      ];
      break;
    case '효과음':
      groups = [
        { title: '서버의 소리', picks: plain((assets?.sound ?? []).filter(s => !s.startsWith('bgm_'))) },
        { title: '대본에서 쓴 효과음', picks: plain(u, missing) },
        { title: '게임 효과음 표', picks: plain(sfxTable(), missing) },
      ];
      break;
    case '음악':
      groups = [
        { title: '음악 끄기', picks: [{ label: MUSIC_OFF, value: MUSIC_OFF }] },
        { title: '서버의 음악', picks: plain((assets?.sound ?? []).filter(s => s.startsWith('bgm_'))) },
        { title: '대본에서 쓴 음악', picks: plain(u.filter(v => v !== MUSIC_OFF), missing) },
        { title: '게임 음악 표', picks: plain(musicTable(), missing) },
      ];
      break;
    case '화면':
      groups = [{ title: '화면 효과', picks: plain(SCREEN_WORDS) }];
      break;
    default:
      groups = [{ title: '대본에서 쓴 글', picks: plain(u) }];
  }
  const seen = new Set<string>();
  return groups
    .map(g => ({ ...g, picks: g.picks.filter(p => (seen.has(p.value) ? false : (seen.add(p.value), true))) }))
    .filter(g => g.picks.length > 0);
}

/** Keeps the picks whose label or note holds `filter` (all when it is blank). */
export function filterGroups(groups: PickGroup[], filter: string): PickGroup[] {
  const f = filter.trim().toLowerCase();
  if (!f) return groups;
  return groups
    .map(g => ({ ...g, picks: g.picks.filter(p => p.label.toLowerCase().includes(f) || (p.note ?? '').toLowerCase().includes(f)) }))
    .filter(g => g.picks.length > 0);
}

const firstWord = (v: string) => v.trim().split(/\s+/)[0] ?? '';

/**
 * A sound cue's value with `name` put first. The words after a sound's name (or after 끄기) are a
 * note and stay; a value with no sound name in front (a Korean description, a ✎ note) becomes the
 * note itself, without its ✎. `filtered`: the first word was typed to filter the list, so it goes
 * whatever it is, and only the words after it stay (review).
 * @example withSound('sfx_door 문 소리', 'sfx_bell') // 'sfx_bell 문 소리'
 * @example withSound('✎ 문 여는 소리', 'sfx_door') // 'sfx_door 문 여는 소리'
 * @example withSound('sfx_', 'sfx_hit', true) // 'sfx_hit'
 */
export function withSound(value: string, name: string, filtered = false): string {
  const v = value.trim();
  const w = firstWord(v);
  const note = filtered || SOUND_NAME.test(w) || w === MUSIC_OFF ? v.slice(w.length).trim() : v.replace(new RegExp(`^${FRAME_MARK}\\s*`), '');
  return note ? `${name} ${note}` : name;
}

/**
 * The word a typed 효과음/음악 value filters its lists by: its first word when that can be (part of) a
 * sound name or of 끄기; a description (Korean words) filters nothing and stays the note.
 * @example soundFilter('hit 세게') // 'hit'
 * @example soundFilter('문 여는 소리') // ''
 * @example soundFilter('Hit') // 'hit'
 */
export function soundFilter(value: string): string {
  // a phone keyboard may capitalize the first letter: names are lowercase (review)
  const w = firstWord(value).toLowerCase();
  return /^[a-z0-9_]+$/.test(w) || (w !== '' && MUSIC_OFF.startsWith(w)) ? w : '';
}

/** The names of a `[등장]`/`[퇴장]` value, as the game splits them. */
export function splitNames(value: string): string[] {
  return value.split(/[,，·]/).map(n => n.trim()).filter(n => n !== '');
}

/** The cast member a name of a value belongs to (any of its names), or undefined. */
function entryOf(settings: Settings, name: string) {
  return settings.cast.find(c => c.names.includes(name));
}

/** True when the cast member (by first name) or, for `모두`, the 퇴장 of everyone is on in `value`. */
export function isOn(settings: Settings, value: string, who: string): boolean {
  const names = splitNames(value);
  if (who === ALL_OUT) return names.includes(ALL_OUT) || names.includes('전원');
  const c = entryOf(settings, who);
  return names.some(n => (c ? c.names.includes(n) : n === who));
}

/**
 * The value with one name switched: on (added at the end, by its first name) or off (whatever name
 * of the member was written). `모두` stands alone: switching it on clears the names, and a name
 * switched on clears it.
 * @example toggleName(s, '태호', '이준') // '태호, 이준'
 */
export function toggleName(settings: Settings, value: string, who: string): string {
  const names = splitNames(value);
  const c = entryOf(settings, who);
  const mine = (n: string) => (who === ALL_OUT ? n === ALL_OUT || n === '전원' : c ? c.names.includes(n) : n === who);
  if (names.some(mine)) return names.filter(n => !mine(n)).join(', ');
  if (who === ALL_OUT) return ALL_OUT;
  return [...names.filter(n => n !== ALL_OUT && n !== '전원'), who].join(', ');
}

/**
 * A value carried over to 등장 or 퇴장 by 종류 바꾸기: only its cast names (and for 퇴장, 모두), as the
 * game reads no other word there (spec §2.3; review).
 * @example namesOnly(s, '숙소 공용실, 밤', '등장') // ''
 */
export function namesOnly(settings: Settings, value: string, tag: string): string {
  return splitNames(value).filter(n => entryOf(settings, n) || (tag === '퇴장' && (n === ALL_OUT || n === '전원'))).join(', ');
}

/** The looks the picker offers for a character: the game's words, then `<pose>_<expression>` of its pictures on the server. */
export function looksFor(settings: Settings, name: string, assets: Assets | null): string[] {
  const c = entryOf(settings, name);
  const own = c && assets ? assets.art
    .filter(a => a.startsWith(`${c.charId}_`))
    .map(a => a.slice(c.charId.length + 1))
    .filter(rest => /^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(rest)) : [];
  return [...LOOK_WORDS, ...own.filter(l => !LOOK_WORDS.includes(l))];
}

/** The first name of the cast member that `name` is one of the names of, or null (not a cast name). */
export function castName(settings: Settings, name: string | null): string | null {
  return name ? entryOf(settings, name.trim())?.names[0] ?? null : null;
}

/**
 * A `[모습]` value with `who`'s look set to `look`: the game reads several `이름 모습` parts split by
 * commas, so the other people's parts stay where they are; a part that is not a cast name with a
 * look (which the game refuses) goes.
 * @example withLook(s, '무진 수인, 태호 기본', '태호', '수인') // '무진 수인, 태호 수인'
 */
export function withLook(settings: Settings, value: string, who: string, look: string): string {
  const out: string[] = [];
  let put = false;
  for (const part of value.split(/[,，]/).map(p => p.trim()).filter(Boolean)) {
    const n = castName(settings, lookParts(part).name);
    if (n === who) { if (!put) out.push(`${who} ${look}`); put = true; }
    else if (n && lookParts(part).look) out.push(part);
  }
  if (!put) out.push(`${who} ${look}`);
  return out.join(', ');
}

/** The name and the look of a `[모습: 이름 모습]` value (its first part), or nulls. */
export function lookParts(value: string): { name: string | null; look: string | null } {
  const m = /^(.+?)\s+(\S+)$/.exec(value.split(/[,，]/)[0]?.trim() ?? '');
  return m ? { name: m[1].trim(), look: m[2] } : { name: value.trim() || null, look: null };
}
