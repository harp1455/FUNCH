# FUNCH 대본 편집 앱 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 폰에서 FUNCH 대본을 줄 단위(대본 목록형)로 다듬고, Claude md를 그대로 불러오고 내보내며, 게임 `ScriptLine[]` JSON으로도 뽑는 앱을 웹(GitHub Pages)과 APK로 낸다.

**Architecture:** `tools/script-editor/`의 독립 Vite 앱. 순수 코어(`src/core/`: md 파싱·쓰기, 글자 수, 편집 연산, 미리보기 커서, 게임 내보내기)는 Vitest로, 화면(`src/ui/`, Preact)은 Playwright로 검증한다. 저장은 IndexedDB(`src/store/`), 파일 입출력은 웹/Capacitor 분기(`src/io/`).

**Tech Stack:** Preact 10.29.8, TypeScript 7.0.2, Vite 8.3.4, Vitest 5.0.5, @playwright/test 1.63.0(설치된 Chromium과 같은 판), fake-indexeddb 6.2.9(테스트), Capacitor 9.1.0(core·android·cli) + @capacitor/filesystem 9.0.0 + @capacitor/share 9.0.2.

**Spec:** `docs/superpowers/specs/2026-12-20-script-editor-design.md`

## Global Constraints

- 모든 명령은 `tools/script-editor/`에서. 게임 코드(`src/`, 루트 `package.json`)는 건드리지 않는다.
- 왕복 보장: `serialize(parse(md)) === md`(끝 줄바꿈 정규화만). 장면 1·2·4 초안이 기준.
- 글자 수 = UTF-16(`string.length`), `{{user}}` = 8자. 한도: 줄 80/120, 이름표 4/8, 선택지 20/30.
- 네트워크 요청 금지(글꼴 포함 전부 번들). 앱에 예시 대본을 넣지 않는다. 수위 있는 글은 저장소에 넣지 않는다(시험 자료는 수위 없는 초안 3편뿐).
- UI: 이모지 아이콘·기본 시스템 글꼴·보라-파랑 그라데이션·모두 같은 버튼 금지. 아이콘은 인라인 SVG. 터치 대상 44px 이상, 입력 글자 16px 이상.
- `vite.config.ts`의 `base: './'`, 라우팅은 해시(`#/`, `#/doc/<id>`, `#/doc/<id>/play`, `#/settings`): Pages 하위 경로와 Capacitor 둘 다, 안드로이드 뒤로 가기는 WebView 기록으로.
- 공개 함수에 doc comment. 커밋은 Conventional Commits, 본문에 `Spec: docs/superpowers/specs/2026-12-20-script-editor-design.md`와 Task 번호.
- 화면 변경은 `production/qa/evidence/script-editor/`에 390×844 스크린샷을 남긴다.

## Review Focus

1. 폰 키보드로 줄을 고치는 중에 자동 저장·다시 그리기가 일어나도 입력 중인 글자·커서가 날아가지 않는다 → Task 6 e2e `typing survives autosave`.
2. 갈래 안의 줄을 지우거나 옮겨도 다른 갈래·합류가 깨지지 않고 md가 유효하다 → Task 2 `ops keep branches intact`.
3. Claude가 형식에서 살짝 벗어난 md(따옴표 짝 안 맞음, 모르는 대괄호, 번호 없는 선택지)를 줘도 줄을 잃지 않는다(메모/지문으로 보존) → Task 1 `odd lines are kept`.
4. 같은 선택지가 여러 번 이어지는 대본을 게임용으로 내보내도 goto가 모두 범위 안이고 각 길이 `end`로 끝난다 → Task 3 `every path ends and every goto is valid`.
5. APK를 새로 받아 덮어 설치해도 대본이 남는다(서명 키 고정) → Task 8 서명 단계 + 수동 확인 항목.

---

### Task 1: 뼈대 + md 모델·파서·쓰기 (왕복)

**Files:**
- Create: `tools/script-editor/{package.json,tsconfig.json,vite.config.ts,index.html,.gitignore}`, `src/core/model.ts`, `src/core/parse.ts`, `src/core/serialize.ts`
- Test: `tests/unit/roundtrip.test.ts`, `tests/fixtures/ch1-01.md`, `ch1-02.md`, `ch1-04.md` (PR #1 가지의 초안 그대로 복사)

**Interfaces — Produces:**
```ts
// model.ts
export type Base = { id: string; gap: number };            // gap = 앞의 빈 줄 수 (왕복용)
export type Speech = Base & { kind: 'speech'; speaker: string; text: string };
export type Player = Base & { kind: 'player'; text: string; open: string; close: string }; // 따옴표 문자
export type Narration = Base & { kind: 'narration'; text: string };
export type Direction = Base & { kind: 'direction'; tag: string; text: string };   // [tag: text]
export type Flow = Base & { kind: 'flow'; text: string };                           // [text], 장면 끝/→
export type Memo = Base & { kind: 'memo'; raw: string };
export type ChoiceOption = { id: string; text: string; effects: string | null; markerGap: number; branch: Item[] | null };
export type Choice = Base & { kind: 'choice'; title: string; options: ChoiceOption[]; join: boolean; joinGap: number };
export type Item = Speech | Player | Narration | Direction | Flow | Memo | Choice;
export type Script = { heading: string | null; headingGap: number; scriptId: string | null; items: Item[] };
export type ScriptDoc = { header: string[]; title: string; scripts: Script[]; trail: number; eol: boolean };
export function newId(): string;
// parse.ts / serialize.ts
export function parse(md: string): ScriptDoc;
export function serialize(doc: ScriptDoc): string;
```

- [ ] **Step 1:** 테스트 작성 — `roundtrip: <fixture>`(세 파일 각각 `serialize(parse(md)) === md`), `reads structure`(ch1-01: 첫 대본 id `ch1_intro`, 최상위 선택지 2개, 둘째 선택지 option[0].effects === '이준 호감도 +1', 두 선택지 모두 join), `two scripts in one file`(ch1-02: scripts.length 2, scripts[1].scriptId 'ch1_dispatch_after'), `odd lines are kept`(입력 `"짝 안 맞음`·`[이상한]]`·`> 그냥 인용`·`1. 번호만` → 각각 narration/flow 또는 memo로 남고 왕복 동일), `nested choice`(갈래 안 선택지의 `(1 선택)`이 안쪽 선택지에 붙음), `crlf`(`\r\n` 입력도 줄을 잃지 않음).
- [ ] **Step 2:** `npm i` 후 `npx vitest run` → 실패 확인.
- [ ] **Step 3:** 구현. 줄 단위 상태기계, 판정 순서: 빈 줄 → `## `(대본 경계, 백틱 id) → 선택지 머리 `^> \*\*(선택지.*)\*\*$` → 선택지 항목 `^> (\d+)\. (.*)$`(직전이 선택지 머리/항목일 때만, ` → ` 첫 위치로 효과 분리) → `^\*\*\((\d+) 선택\)\*\*$` → `^\*\*\(합류\)\*\*$` → 대사 `^\*\*([^*]+?):\*\* (.*)$` → 담당관 `^(["“])(.*)(["”])$` → 지시문 `^\[([^:\]]{1,12}): (.*)\]$` → 흐름 `^\[(.*)\]$` → 메모(`#`,`>`,`-`,`|`,`---`,` ``` `,`**`,`<`로 시작) → 지문. 머리말 = 첫 `---` 줄까지(그 전에 본문 줄이 나오면 앞쪽 `#`/`- `/빈 줄까지). 갈래 표시는 스택의 가장 안쪽 선택지에(새 선택지 머리가 오면 표시 없이 끝난 선택지는 스택에서 뺀다).
- [ ] **Step 4:** `npx vitest run` → 통과. `npx tsc --noEmit` 통과.
- [ ] **Step 5:** 커밋 `feat(script-editor): md model, parser and writer with exact round trip`.

### Task 2: 글자 수 · 🅄 · 편집 연산

**Files:** Create `src/core/count.ts`, `src/core/ops.ts`; Test `tests/unit/count.test.ts`, `tests/unit/ops.test.ts`

**Interfaces — Produces:**
```ts
export const LIMITS = { text: { warn: 80, max: 120 }, speaker: { warn: 4, max: 8 }, choice: { warn: 20, max: 30 } } as const;
export const USER_TOKEN = '{{user}}', USER_CHIP = '🅄', NAME_MAX = 8;
export function u16(s: string): number;                         // {{user}} → 8
export function level(n: number, lim: { warn: number; max: number }): 'ok' | 'warn' | 'over';
export function particleAfterUser(s: string): boolean;          // 은|는|이|가|을|를|과|와|의|으로|로|에게|께
export function toChip(s: string): string; export function fromChip(s: string): string;
export type Loc = { list: Item[]; index: number };
export function find(doc: ScriptDoc, id: string): Loc | null;    // 갈래 안까지
export function insertAfter(doc: ScriptDoc, scriptIdx: number, afterId: string | null, item: Item): ScriptDoc;   // afterId null = 대본 끝
export function insertIntoBranch(doc: ScriptDoc, optionId: string, item: Item): ScriptDoc;                      // 갈래 맨 앞(null 갈래면 새로 만든다)
export function update(doc: ScriptDoc, id: string, patch: Partial<Item>): ScriptDoc;
export function remove(doc: ScriptDoc, id: string): ScriptDoc;
export function move(doc: ScriptDoc, id: string, dir: -1 | 1): ScriptDoc;   // 같은 목록 안에서만
export function duplicate(doc: ScriptDoc, id: string): ScriptDoc;
export function blank(kind: Item['kind'], like?: Item): Item;   // 새 줄, gap 1 (선택지: 선택지 2개, 갈래 [], join true)
```
모든 연산은 새 객체를 돌려준다(되돌리기 스택이 이전 판을 그대로 쥔다).

- [ ] **Step 1:** 테스트 — `u16('담당관 {{user}}입니다')===15`, `level(81, LIMITS.text)==='warn'`, `level(121,…)==='over'`, `particleAfterUser('{{user}}는')===true`, `particleAfterUser('{{user}}입니다')===false`, `fromChip(toChip(s))===s`, `ops keep branches intact`(ch1-01 파싱 → 갈래 첫 줄 remove·move·duplicate·insertAfter 후 serialize → parse 결과의 선택지·갈래·join 수 그대로, 다른 갈래 글 그대로), `move at edge is no-op`, `insert into empty branch`(insertIntoBranch로 null 갈래에 넣으면 `**(N 선택)**` 표시가 생기고 왕복 유지).
- [ ] **Step 2–4:** 실패 확인 → 구현 → 통과.
- [ ] **Step 5:** 커밋 `feat(script-editor): UTF-16 counts, user chip and edit operations`.

### Task 3: 게임용 JSON 내보내기

**Files:** Create `src/core/game.ts`, `src/core/settings.ts`; Test `tests/unit/game.test.ts`

**Interfaces — Produces:**
```ts
// settings.ts
export type CastEntry = { names: string[]; charId: string; color: string };
export type Settings = { cast: CastEntry[]; artKeys: Record<string, string>; heroName: string };
export const DEFAULT_SETTINGS: Settings; // 태호·강태호→taeho, 이준·백이준→ijun, 도윤·서도윤→doyun, 무진→mujin, 기석·한기석→giseok; heroName '담당관'
// game.ts — ScriptLine은 게임 src/core/types.ts에서 복사(출처 주석)
export type ScriptLine = { speaker?: string; text: string; bg?: string; cg?: string;
  portrait?: { char: string; pose?: string; pos: 'left' | 'center' | 'right' }[];
  choice?: { text: string; goto: number; set?: string[]; affection?: { char: string; delta: number } }[]; end?: boolean };
export type Warning = { scriptId: string; itemId: string | null; code: 'overLimit' | 'tempKey' | 'unknownSpeaker' | 'multiAffection' | 'emptyPath' | 'big' | 'noScriptId'; detail: string };
export type Effects = { affection: { name: string; delta: number }[]; flags: string[]; rest: string[] };
export function parseEffects(raw: string | null): Effects;      // '이준 호감도 +1, 플래그 a' 등
export function toGame(doc: ScriptDoc, s: Settings): { scripts: Record<string, ScriptLine[]>; warnings: Warning[] };
```
규칙은 spec §5 그대로. 펼치기 알고리즘(합류 복사):
```text
emit(items, i, tail, st): 목록 items[i..]를 차례로 내보낸 뒤 tail(바깥 목록 이어서 할 곳들)을 이어 간다.
  선택지 → 앞 줄(st.prev, 같은 길에서 낸 줄)에 choice를 단다. 앞 줄이 없거나 이미 choice가 있거나 대기 중인 bg/cg가 있으면 머리글로 지문 줄을 만든다.
          갈래가 빈(또는 null) 선택지들은 emit(items, j+1, tail, st 복사)를 한 번만 내고 같은 시작 줄을 goto로 공유.
          갈래가 있는 선택지는 emit(branch, 0, [{items, j+1}, ...tail], st 복사)의 시작 줄을 goto로.
          그리고 return (나머지는 갈래 안에서 이미 냈다).
  흐름(장면 끝·→) → 그 길의 마지막 줄 end=true, return.
  목록 끝 → tail에서 꺼내 이어 감. tail도 비면 마지막 줄 end=true.
  한 길이 줄을 하나도 못 냈으면 {text:'…', end:true} + emptyPath 경고.
st = { prev: number|null, cast: portrait[], pendingBg, pendingCg }  (길마다 복사)
```
대본 id가 없으면 `script_<n>` + noScriptId 경고. 결과 줄이 500 넘으면 big 경고.

- [ ] **Step 1:** 테스트 — `speech/player/narration mapping`(담당관 줄 speaker '{{user}}', 바깥 따옴표 제거), `bg key from table or temp`(표에 있으면 그 키, 없으면 'bg_todo_1' + tempKey 경고), `portrait follows speaker`(태호 대사 → portrait [{char:'taeho',pos:'center'}], 다음 지문도 같은 portrait, 배경 바뀌면 없음), `choice effects`(ch1-01 둘째 선택지: affection {char:'ijun',delta:1}), `every path ends and every goto is valid`(세 초안 전부: 모든 goto ∈ [0,len), 시작에서 갈 수 있는 모든 길이 end:true 줄에서 끝남 — 그래프 탐색으로), `empty branches share target`(갈래 없는 선택지 두 개 → 같은 goto, 복사 없음), `system direction becomes narration`.
- [ ] **Step 2–4:** 실패 확인 → 구현 → 통과.
- [ ] **Step 5:** 커밋 `feat(script-editor): export scripts to game ScriptLine JSON`.

### Task 4: 저장 (IndexedDB) · 판 · 백업

**Files:** Create `src/store/store.ts`, `src/store/idb.ts`, `src/store/backup.ts`; Test `tests/unit/store.test.ts`

**Interfaces — Produces:**
```ts
export type StoredDoc = { id: string; name: string; md: string; createdAt: number; updatedAt: number };
export type Version = { docId: string; at: number; md: string };
export interface Store {
  list(): Promise<Omit<StoredDoc, 'md'>[]>;   // updatedAt 내림차순
  get(id: string): Promise<StoredDoc | undefined>; put(d: StoredDoc): Promise<void>; remove(id: string): Promise<void>;
  versions(id: string): Promise<Version[]>; addVersion(v: Version): Promise<void>;   // 대본당 최근 10판만 남김
  settings(): Promise<Settings>; putSettings(s: Settings): Promise<void>;
}
export function openStore(name?: string): Promise<Store>;      // DB 'funch-script-editor' v1, stores docs/versions/kv
export type Backup = { app: 'funch-script-editor'; v: 1; at: number; docs: StoredDoc[]; settings: Settings };
export function makeBackup(s: Store): Promise<Backup>;
export function readBackup(json: string): Backup;              // 형식 틀리면 Error('백업 파일이 아닙니다')
export function restore(s: Store, b: Backup): Promise<{ added: number; replaced: number }>;
```
- [ ] **Step 1:** 테스트(fake-indexeddb/auto) — `put/get/list order`, `keeps last 10 versions`, `settings default then saved`, `backup round trip`, `readBackup rejects junk`, `restore counts added/replaced`.
- [ ] **Step 2–4:** 실패 확인 → 구현 → 통과.
- [ ] **Step 5:** 커밋 `feat(script-editor): IndexedDB store, versions and backup`.

### Task 5: 파일 입출력 (웹 / APK)

**Files:** Create `src/io/io.ts`; Test `tests/unit/io.test.ts`(이름 규칙만)

**Interfaces — Produces:**
```ts
export function isNative(): boolean;                          // Capacitor.isNativePlatform()
export function pickTextFile(accept: string): Promise<{ name: string; text: string } | null>;   // <input type=file>
export function saveOrShare(name: string, text: string, mime: string): Promise<'downloaded' | 'shared' | 'cancelled'>;
  // 웹: navigator.canShare({files}) 되면 공유, 아니면 Blob + a[download]. APK: Filesystem.writeFile(Cache) → Share.share({files:[uri]})
export function copyText(text: string): Promise<boolean>;      // clipboard.writeText, 실패 시 execCommand('copy')
export function fileNames(doc: ScriptDoc, docName: string): { md: string; json: string };   // '<첫 scriptId 또는 이름>.md' / '.scripts.json'
export function backupName(d: Date): string;                  // funch-scripts-backup-YYYYMMDD.json (현지 날짜)
```
- [ ] **Step 1:** 테스트 — `fileNames` (scriptId 있을 때/없을 때, 파일에 못 쓰는 문자 `\/:*?"<>|` → `_`), `backupName(new Date(2026,11,20))==='funch-scripts-backup-20261220.json'`.
- [ ] **Step 2–4:** 실패 확인 → 구현 → 통과(Capacitor 호출부는 e2e·수동).
- [ ] **Step 5:** 커밋 `feat(script-editor): web and native file import/export`.

### Task 6: 화면 — 내 대본 · 편집 · 설정

**Files:** Create `src/main.tsx`, `src/ui/App.tsx`(해시 라우터), `src/ui/Library.tsx`, `src/ui/Editor.tsx`, `src/ui/Row.tsx`, `src/ui/ChoiceRows.tsx`, `src/ui/Toolbar.tsx`, `src/ui/Sheet.tsx`(아래에서 올라오는 고르기 판·확인창), `src/ui/Settings.tsx`, `src/ui/ExportSheet.tsx`, `src/ui/icons.tsx`, `src/ui/style.css`, `src/assets/fonts/*`(게임 가지의 Hahmlet·Asta Sans woff2 + OFL 라이선스); Test `tests/e2e/editor.spec.ts`, `playwright.config.ts`

**Interfaces — Consumes:** Task 1–5 전부. **Produces:** `#/doc/<id>/play?from=<itemId>` 링크(Task 7).

화면 규칙(spec §4): 행 = 이름표 + 글(🅄 표시) + 글자 수(노랑/빨강), 조사 경고 점. 행 탭 → 그 자리 textarea(자동 높이, 16px), Enter = 저장 + 아래에 같은 종류·화자 새 행(포커스), 바깥 탭/Esc = 저장. 이름표 탭 → 시트(최근 화자 순 캐릭터 + 지문/🅄/새 이름 입력). 길게 누르기(450ms) → 선택, 도구줄이 ▲ ▼ 복제 삭제 미리보기(여기서) 로 바뀜. 선택지 = 머리 행(제목) + 선택지 행(글·효과 칩, 탭하면 수정) + 접히는 갈래(왼쪽 띠, 갈래 끝에 `+줄`) + 합류 행. 자동 저장 500ms 모아서, 입력 중인 textarea는 다시 그려지지 않게(행 key = item.id, 수정 중 글은 행 로컬 상태). 되돌리기/다시하기 50단계. 열 때 판 저장. 내 대본: 목록·새 대본·파일 열기·붙여넣기(시트의 textarea)·백업·되살리기·삭제(확인). 내보내기 시트: md(공유/저장, 복사), 게임 JSON(경고 목록 → 공유/저장, 복사). 설정: 등장인물 표(이름들 쉼표, id, 색), 그림 키 표(설명 → 키), 미리보기 주인공 이름.

- [ ] **Step 1:** e2e 작성(390×844, `vite preview`) — `import and export round trip`(ch1-01 파일 열기 → 행 수 > 40 → md 내보내기 다운로드 내용 === 원문), `edit a line`(태호 첫 대사 탭 → 글 바꿈 → 바깥 탭 → 새로고침 후에도 바뀐 글), `typing survives autosave`(textarea에 300ms 간격으로 글자 6번 입력, 전부 남고 커서 끝), `enter makes next line`(Enter → 같은 화자 새 행에 포커스), `count colors`(121자 줄 → 빨강 표시), `branch edit`(갈래 1 첫 줄 길게 눌러 삭제 → md에 갈래 2 글 그대로), `paste import`(붙여넣기로 ch1-04 열림). 각 테스트 끝에 스크린샷 `production/qa/evidence/script-editor/<name>.png`.
- [ ] **Step 2:** `npx playwright test` → 실패 확인.
- [ ] **Step 3:** 화면 구현 + 디자인: 밝은 화면 = 따뜻한 회백 바탕 #f3f0ea 계열·먹색 글·주홍 강조, 어두운 화면 = 게임 '야간 단련장'의 짙은 남청 바탕·같은 주홍 강조(`prefers-color-scheme`). 대본 글 Hahmlet, 화면 글자 Asta Sans. 캐릭터 이름표 색은 설정 표에서.
- [ ] **Step 4:** `npx playwright test` + `npx vitest run` 통과, 스크린샷 확인(직접 본다).
- [ ] **Step 5:** 커밋 `feat(script-editor): library, row editor, settings and export screens`.

### Task 7: 미리보기

**Files:** Create `src/core/play.ts`, `src/ui/Preview.tsx`; Test `tests/unit/play.test.ts`, `tests/e2e/preview.spec.ts`

**Interfaces — Produces:**
```ts
export type Cursor = { scriptIdx: number; stack: { path: number[]; index: number }[]; affection: Record<string, number> };
  // path = 목록 경로(최상위 []; 갈래는 [선택지 위치, 선택지 번호, …]). 화면이 보일 줄만 멈춘다(대사·담당관·지문·시스템·선택지·흐름)
export function start(doc: ScriptDoc, scriptIdx: number, fromItemId?: string): Cursor;
export function view(doc: ScriptDoc, c: Cursor): { item: Item; stage: { bg: string | null; note: string | null } } | null;  // null = 끝
export function next(doc: ScriptDoc, c: Cursor, choose?: number): Cursor;   // 갈래 끝 → 선택지 다음 줄(합류)
export function back(c: Cursor, history: Cursor[]): Cursor;
```
- [ ] **Step 1:** 테스트 — `walks ch1-01 choice 1 then join`(선택 1 → 갈래 1 두 줄 → 합류 뒤 '그리고 하나 더' 줄), `affection tally`(둘째 선택지 1 → {이준:1}), `starts from item`, `flow ends`(장면 끝 뒤 view === null). e2e `preview picks a branch`(미리보기 → 선택지 버튼 → 갈래 글 보임, 스크린샷).
- [ ] **Step 2–4:** 실패 확인 → 구현(대사창: 아래 1/3, 이름표, 🅄는 설정 이름으로, 탭으로 넘김, 뒤로 버튼, 배경·연출은 위쪽 작은 글) → 통과.
- [ ] **Step 5:** 커밋 `feat(script-editor): in-game style preview`.

### Task 8: 배포 — Pages 웹 + APK 릴리스 + 형식 안내

**Files:** Create `.github/workflows/script-editor.yml`, `tools/script-editor/capacitor.config.ts`, `tools/script-editor/android-signing/debug.keystore`(이 앱 전용, 비밀 아님), `tools/script-editor/FORMAT.md`, `tools/script-editor/README.md`

- [ ] **Step 1:** `FORMAT.md` — spec §3 표기 + 예시(수위 없음) + "Claude가 대본을 쓸 때 지킬 것" 목록(한 줄 한 요소, 선택지 번호 순서대로, 갈래 표시 순서, 화자 이름은 설정 표의 이름 중 하나).
- [ ] **Step 2:** `capacitor.config.ts`(appId `com.funch.scripteditor`, appName `FUNCH 대본`, webDir `dist`). keystore는 `keytool -genkeypair -keystore debug.keystore -storepass android -alias androiddebugkey -keypass android -dname "CN=Android Debug,O=Android,C=US" -validity 10000 -keyalg RSA`.
- [ ] **Step 3:** 워크플로(push: 가지 `main`·`claude/project-thread-44ywed`, 경로 `tools/script-editor/**`·워크플로 파일; workflow_dispatch). 작업 ① `test-build`(Node 24, `npm ci`, vitest, build, Pages 아티팩트) ② `pages`(deploy-pages, permissions pages/id-token write) ③ `apk`(Java 21, `npx cap add android`, `cap sync`, keystore를 `~/.android/debug.keystore`로 복사, `./gradlew assembleDebug`, `funch-script-editor.apk`로 이름 바꿔 `gh release upload script-editor-latest --clobber`(없으면 `gh release create --prerelease`), permissions contents write).
- [ ] **Step 4:** Pages 켜기(`gh api -X POST repos/harp1455/FUNCH/pages -f build_type=workflow`), 푸시, 실행 결과 확인: 웹 주소 열림(Playwright로 열어 스크린샷), 릴리스에 apk 있음, `aapt dump badging` 또는 `unzip -l`로 appId 확인.
- [ ] **Step 5:** 커밋 `ci(script-editor): Pages web build and signed debug APK release`.

수동 확인(사용자 폰): APK 설치 → 대본 하나 만들기 → 새 빌드 덮어 설치 → 대본 남아 있음.
