// Vitest: the season guide (docs/handoff/09-season-events.md) against the release checks
// (src/core/publishCheck.ts checkUpload, what tools/content/publish.mjs runs). Its §5 example
// season and §7 script must pass, and every row of §9.1 ("the line the log prints for each
// mistake") must be what publish really prints when §5 is broken that way: each case below breaks
// it, runs the checks in publish's order, and the lines quoted in the row must all be printed,
// the first line the author sees among them, under a heading §9 lists. Unit tests normally avoid
// file I/O; reading the guide here is deliberate, so it cannot drift from the checks unseen.
// Plain words only: the repository is public.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBasePack } from '../../../src/core/content';
import { emptyPack, type UploadFile } from '../../../src/core/distribution';
import { checkUpload } from '../../../src/core/publishCheck';

const root = resolve(__dirname, '../../..');
const GUIDE = readFileSync(resolve(root, 'docs/handoff/09-season-events.md'), 'utf8');
const OPTS = { packId: 'adult', version: '1.0.0' };
const SEASON_FILE = 'seasons/spring_2027.json';
const SCRIPT_FILE = 'scripts/spring_story_1.md';

/**
 * The guide's text from the heading line that starts with `from` up to the next heading of the
 * same or a higher level, headings inside fenced blocks not counted (§7's script has its own `#`).
 */
function section(from: string): string {
  const lines = GUIDE.split('\n'), level = /^#+/.exec(from)![0].length;
  const start = lines.findIndex((l) => l.startsWith(from));
  if (start < 0) throw new Error(`no heading ${from}`);
  let fence = false, end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('```')) fence = !fence;
    const m = fence ? null : /^(#+) /.exec(lines[i]);
    if (m && m[1].length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

/** The first fenced block of `lang` in `text`. */
function fenced(text: string, lang: string): string {
  const m = new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```').exec(text);
  if (!m) throw new Error(`no ${lang} block`);
  return `${m[1]}\n`;
}

/** §5's season file as written (seasons/spring_2027.json), and §7's script md. */
const SEASON_TEXT = fenced(section('## 5.').split('`seasons/spring_2027.json`:')[1] ?? '', 'json');
const SCRIPT_TEXT = fenced(section('## 7.'), 'markdown');

/** §5's season as plain JSON of a pack's parts: the cases reach into it by the guide's own ids. */
type Season = Record<string, any>;
/** §5's season as a value to break: a fresh copy every time. */
const season = (): Season => JSON.parse(SEASON_TEXT) as Season;

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const file = (name: string, value: Season | string): UploadFile => ({ name, data: enc(typeof value === 'string' ? value : JSON.stringify(value)) });
/** An upload holding season `s` as §5's file (and any `more` files). */
const upload = (s: Season | string, ...more: UploadFile[]): UploadFile[] => [file(SEASON_FILE, s), ...more];
/** §5 changed by `edit`, as an upload. */
const broken = (edit: (s: Season) => void): UploadFile[] => {
  const s = season();
  edit(s);
  return upload(s);
};

/** One way to break §5, under the §9.1 row (its 실수 cell, word for word) it belongs to. */
type Case = { mistake: string; how: string; files: () => UploadFile[] };

const CASES: Case[] = [
  { mistake: 'JSON 문법(끝의 쉼표 등)', how: 'a comma before the last brace', files: () => upload(SEASON_TEXT.replace(/\n}\n$/, ',\n}\n')) },
  {
    mistake: '`pack.json`의 JSON 문법', how: 'pack.json cut off in a line of text, next to the season file',
    files: () => upload(season(), file('pack.json', '{"id": "adult", "scenes": {"x": 끊긴 글')),
  },
  {
    mistake: '값의 모양이 틀림(예: 장면 `next`에 글)', how: 'a line of text as spring_story_1\'s next',
    files: () => broken((s) => { s.scenes.spring_story_1.next = '다음 장면으로'; }),
  },
  { mistake: '모르는 부분(예: `event`)', how: 'events written event', files: () => broken((s) => { s.event = s.events; delete s.events; }) },
  { mistake: '`events`를 목록(`[…]`)으로', how: 'events as a list', files: () => broken((s) => { s.events = Object.values(s.events); }) },
  {
    mistake: '다른 시즌 파일과 같은 id', how: 'a second file with a scene of the first',
    files: () => upload(season(), file('seasons/spring_2027_more.json', { scenes: { spring_story_1: season().scenes.spring_story_1 } })),
  },
  {
    mistake: '`pack.json`과 같은 id', how: 'pack.json holding the event',
    files: () => upload(season(), file('pack.json', { ...emptyPack(OPTS.packId, OPTS.version), events: { spring_2027: season().events.spring_2027 } })),
  },
  { mistake: '키와 `id`가 다름', how: 'id spring2027', files: () => broken((s) => { s.events.spring_2027.id = 'spring2027'; }) },
  {
    mistake: '시각에 오프셋 없음(`2027-04-01T05:00:00`), 없는 날짜(4월 31일)', how: 'no offset',
    files: () => broken((s) => { s.events.spring_2027.opens = '2027-04-01T05:00:00'; }),
  },
  {
    mistake: '시각에 오프셋 없음(`2027-04-01T05:00:00`), 없는 날짜(4월 31일)', how: 'April 31',
    files: () => broken((s) => { s.events.spring_2027.opens = '2027-04-31T05:00:00+09:00'; }),
  },
  { mistake: '`closes`가 `opens`보다 앞', how: 'closes in March', files: () => broken((s) => { s.events.spring_2027.closes = '2027-03-15T05:00:00+09:00'; }) },
  { mistake: '`art`에 대문자나 `-`', how: 'a capital', files: () => broken((s) => { s.events.spring_2027.art = 'Event_spring_2027'; }) },
  { mistake: '`art`에 대문자나 `-`', how: 'a dash', files: () => broken((s) => { s.events.spring_2027.art = 'event-spring-2027'; }) },
  { mistake: '`art`에 이야기 그림(`cg_…`, 배경 키)', how: 'a CG', files: () => broken((s) => { s.events.spring_2027.art = 'cg_spring_story_1_01'; }) },
  { mistake: '`art`에 이야기 그림(`cg_…`, 배경 키)', how: 'a background', files: () => broken((s) => { s.events.spring_2027.art = 'bg_hallway_day'; }) },
  { mistake: '`chars`에 없는 캐릭터', how: 'sunwoo', files: () => broken((s) => { s.events.spring_2027.chars = ['sunwoo']; }) },
  {
    mistake: '노드 `ref` 오타', how: 'a scene and a run misspelt',
    files: () => broken((s) => { s.events.spring_2027.nodes[0].ref = 'spring_story1'; s.events.spring_2027.nodes[1].ref = 'spring_aley'; }),
  },
  {
    mistake: '토벌 노드의 토벌에 `completesQuest` 없음', how: 'as in §5, where a scene requires the quest',
    files: () => broken((s) => { delete s.runs.spring_alley.completesQuest; }),
  },
  {
    mistake: '토벌 노드의 토벌에 `completesQuest` 없음', how: 'when no scene requires the quest',
    files: () => broken((s) => { delete s.runs.spring_alley.completesQuest; s.scenes.spring_story_2.requires = []; }),
  },
  { mistake: '노드 id 중복', how: 'n2 named n1', files: () => broken((s) => { s.events.spring_2027.nodes[1].id = 'n1'; }) },
  {
    mistake: '어디서도 켜지 않는 플래그', how: 'spring_dnoe',
    files: () => broken((s) => { s.events.spring_2027.nodes[2].requires = [{ kind: 'flag', id: 'spring_dnoe' }]; }),
  },
  { mistake: '보상 `requires` 빠짐', how: 'r1 without it', files: () => broken((s) => { delete s.events.spring_2027.rewards[0].requires; }) },
  { mistake: '보상 id 중복', how: 'r2 named r1', files: () => broken((s) => { s.events.spring_2027.rewards[1].id = 'r1'; }) },
  { mistake: '재화가 소수나 글(`10.5`, `"100"`)', how: '10.5', files: () => broken((s) => { s.events.spring_2027.rewards[0].currency = 10.5; }) },
  { mistake: '재화가 소수나 글(`10.5`, `"100"`)', how: '"100"', files: () => broken((s) => { s.events.spring_2027.rewards[0].currency = '100'; }) },
  { mistake: '칭호 13자 이상, 빈칸만', how: '13 characters', files: () => broken((s) => { s.events.spring_2027.rewards[1].title = '등불 지기 야시장 단골 손님'; }) },
  { mistake: '칭호 13자 이상, 빈칸만', how: 'spaces only', files: () => broken((s) => { s.events.spring_2027.rewards[1].title = '   '; }) },
  {
    mistake: '복각의 복각', how: 'spring_2029 a rerun of the rerun spring_2028',
    files: () => broken((s) => {
      const ev = s.events.spring_2027;
      s.events.spring_2028 = { ...structuredClone(ev), id: 'spring_2028', opens: '2028-04-01T05:00:00+09:00', closes: '2028-04-15T05:00:00+09:00', rerunOf: 'spring_2027' };
      s.events.spring_2029 = { ...structuredClone(ev), id: 'spring_2029', opens: '2029-04-01T05:00:00+09:00', closes: '2029-04-15T05:00:00+09:00', rerunOf: 'spring_2028' };
    }),
  },
  { mistake: '장면의 대본이 없음', how: 'spring_story_2 without its script', files: () => broken((s) => { delete s.scripts.spring_story_2; }) },
  { mistake: '합류 플래그 오타', how: 'join_seon', files: () => broken((s) => { s.characters.seonu.joins = [{ kind: 'flag', id: 'join_seon' }]; }) },
  { mistake: 'md에 모르는 이름·형식 오류', how: '§7 script before the season file is up', files: () => [file(SCRIPT_FILE, SCRIPT_TEXT)] },
];

/** §9.1's rows: the mistake and the lines quoted for it (backticked text that reads as a log line; `…` stands for any text). */
const ROWS: { mistake: string; says: string[] }[] = section('### 9.1').split('\n')
  .filter((l) => l.startsWith('| ') && !l.startsWith('| 실수 |'))
  .map((l) => {
    const [mistake, says] = l.slice(2, -2).split(' | ');
    const quoted = [...says.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((q) => q.includes(': ') || /^(uploaded |pack\.json is )/.test(q));
    return { mistake, says: quoted };
  });

/** §9's heading lines, one per stage, as patterns (`N` a count, `…` any text). */
const HEADINGS: RegExp[] = [...section('## 9.').split('### 9.1')[0].matchAll(/^- .*?: `([^`]+)`/gm)]
  .map((m) => new RegExp(`^${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/N/g, '\\d+').replace(/…/g, '.*')}$`));

/** A quoted line as a pattern over a printed one (`…` any text). */
const quotedPattern = (q: string): RegExp => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/…/g, '.*?'));

/** A failed check's printed lines without its heading (a stage that lists its problems puts a heading first). */
const problemLines = (log: string[]): string[] => (/ problems\):$/.test(log[0]) ? log.slice(1) : log);

/** The log for case `c`; fails the test when the checks pass. */
function logOf(c: Case): string[] {
  const check = checkUpload(loadBasePack, c.files(), OPTS);
  if (check.ok) throw new Error(`"${c.mistake}" (${c.how}) passes the checks`);
  return check.log;
}

describe('the season guide (09) against the release checks', () => {
  it('finds its example season, its script, the heading of every stage and the rows of §9.1', () => {
    expect(JSON.parse(SEASON_TEXT)).toHaveProperty('events.spring_2027');
    expect(SCRIPT_TEXT).toContain('스크립트 ID: `spring_story_1`');
    expect(HEADINGS).toHaveLength(4);
    expect(ROWS.length).toBeGreaterThanOrEqual(20);
  });

  it('§5\'s season passes alone and with §7\'s script, as one season event', () => {
    // Act
    const alone = checkUpload(loadBasePack, upload(SEASON_TEXT), OPTS);
    const withScript = checkUpload(loadBasePack, upload(SEASON_TEXT, file(SCRIPT_FILE, SCRIPT_TEXT)), OPTS);

    // Assert
    expect(alone).toMatchObject({ ok: true, seasons: 1, scripts: 0 });
    expect(withScript).toMatchObject({ ok: true, seasons: 1, scripts: 1 });
    if (withScript.ok) expect(Object.keys(withScript.pack.events ?? {})).toEqual(['spring_2027']);
  });

  it('has a case below for every row of §9.1, and no case for a row it does not have', () => {
    expect([...new Set(CASES.map((c) => c.mistake))].sort()).toEqual(ROWS.map((r) => r.mistake).sort());
  });

  for (const row of ROWS) {
    it(`§9.1 "${row.mistake}": publish prints the lines the row quotes, the first one the author sees among them`, () => {
      // Arrange
      const cases = CASES.filter((c) => c.mistake === row.mistake);
      expect(row.says.length, 'the row quotes no log line').toBeGreaterThan(0);

      // Act
      const logs = cases.map((c) => ({ c, log: logOf(c) }));

      // Assert: every case prints under a heading §9 lists, and the first line it prints is one the row quotes.
      for (const { c, log } of logs) {
        expect(HEADINGS.some((h) => h.test(log[0])), `${c.how}: heading ${log[0]}`).toBe(true);
        const first = problemLines(log)[0];
        expect(row.says.some((q) => quotedPattern(q).test(first)), `${c.how}: the first line printed is ${first}`).toBe(true);
      }
      // Every line the row quotes is printed by one of its cases.
      const printed = logs.flatMap(({ log }) => problemLines(log));
      for (const q of row.says) expect(printed.some((l) => quotedPattern(q).test(l)), `not printed: ${q}\nprinted:\n${printed.join('\n')}`).toBe(true);
    });
  }
});
