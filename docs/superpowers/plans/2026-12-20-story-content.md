# 첫 이야기와 동료 반영 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The game reads its story scripts from the md files in `design/narrative/scripts/`, plays 이름 → 프롤로그 → 장면 1 → 첫 토벌 on a first run, and ships the real five-member cast and the first hunt's enemies.

**Architecture:** A pure parser (`src/core/scriptMd.ts`) turns one md script into `ScriptLine[]`; `src/core/baseScripts.ts` bundles the md text with Vite's `import.meta.glob` and `loadBasePack()` parses the scripts that `scenes.json` names. Scenes chain with `SceneDef.next`; the roster grows by `CharacterDef.joins` conditions. Rule tests move to a frozen fixture pack so content edits stop breaking them.

**Tech Stack:** Phaser 4.2.1, TypeScript 7.0.2, Vite 8.3.4, Vitest 5.0.5, Playwright 1.64.1.

**Spec:** `docs/superpowers/specs/2026-12-20-story-content.md` (decisions D1–D12).

## Global Constraints

- **Adult content (수위 있는 글·그림) is never committed.** Adult scene slots stay `"[성인 장면 더미 1단계]"`-style placeholders.
- No app token for private repos; updates only from `data/config.json` `meta.contentBaseUrl`.
- `data/config.json` stays ONE ENTRY PER LINE `{ "value", "min", "max", "step" }` (`.claude/scripts/one-shot-tune.sh` parses it); strings go in `meta`.
- Character counts are UTF-16 code units (`String.length`).
- The md files are the source: no generated script file is committed; `data/base/scripts.json` keeps only the adult placeholders.
- Held scripts `ch1_dispatch`, `ch1_overheat` must not be in the game (not parsed, not bundled into the pack).
- `src/core/scriptMd.ts` imports nothing but types from `./types` (the script editor app reuses it).
- Every invented skill / ultimate name ends with ` (임시)`.
- Never skip, weaken or delete a test to get green; e2e: `PAGE_SHOT_BROWSER=/opt/pw-browsers/chromium npm run test:e2e -- --grep "@loop|@run|@party|@flow|@story|@uikit|@boot" --trace off`; after it, `git checkout -- production/qa/evidence` except screenshots of screens this task changed.
- Commits: Conventional Commits, body names the task (`Plan: 2026-12-20-story-content Task N`) and ends with the session trailer lines.

## Review Focus

1. A writer's md typo (a `**(2 선택)**` with no `2.` option, a choice block with no line before it, `**(합류)**` missing) → a clear error naming the file and line, caught by the shipped-pack unit test, never a silent wrong branch. (Task 3: parser error tests.)
2. A save from the old cast (`kai`, `ren`… in roster/party) → loads without a crash; party refills with joined cast (Task 2: save normalisation test).
3. A player who quit during the prologue → next title tap replays the prologue, not the lobby (Task 4: flow test).
4. Replaying 장면 1 from the chapter list → returns to the lobby, not into a new hunt (Task 4).
5. `{{user}}` inside a choice text or a quoted player line → personalised like dialogue (Task 3 parser test + existing personalizeLine).

---

### Task 1: Freeze a fixture pack for rule tests

**Files:**
- Create: `tests/unit/fixtures/pack/*.json` (byte copies of today's `data/base/*.json`), `tests/unit/fixtures/pack.ts`
- Modify: every unit test that calls `loadBasePack()` to test rules (battle, run, party, stats, story, gallery, conditions, chapter, ultimate, battleView, player, art, text) → `loadTestPack()`; keep `loadBasePack()` only in `tests/unit/content/content.test.ts` checks that are about the shipped pack.
- Modify: `tools/balance/ult-sim.mjs` — no change in this task.

**Interfaces:**
- Produces: `loadTestPack(): ContentPack` in `tests/unit/fixtures/pack.ts` (same shape and clone semantics as `loadBasePack`). Fixture ids are today's: `kai, ren, doyun, haru, jin`, `slime, wolf, goblin, brute`, `ch1_intro` (JSON script), `kai_adult_1/2`.

- [ ] **Step 1:** Copy the ten `data/base/*.json` files into `tests/unit/fixtures/pack/` unchanged; write `loadTestPack()` (import each JSON, `structuredClone`).
- [ ] **Step 2:** Switch the rule tests' imports. Run `npm run test:unit` → 405 passed (same count as before).
- [ ] **Step 3:** Commit `test: rule tests use a frozen fixture pack, not the shipped content`.

### Task 2: The cast, joining, the first hunt's enemies

**Files:**
- Modify: `src/core/types.ts` (`CharacterDef.aka?: string[]`, `CharacterDef.joins?: Condition[]`, `RunDef.name?: string`), `src/core/content.ts` (`validatePack`: `aka` string array, `joins` conditions valid like scene `requires`), `src/core/progress.ts` (`newProgress`), `src/core/save.ts` (normalise roster/party), `src/core/labels.ts` (`runTitle`), `src/scenes/ctx.ts` (`commitProgress` adds newly joined), `data/base/{characters,skills,enemies,runs,scenes,chapters,scripts}.json`, `tools/balance/ult-sim.mjs` + README (party by ids, win rate), e2e specs that seed `kai`/`ren` saves or name `slime`.
- Test: `tests/unit/progress/roster.test.ts` (new), `tests/unit/content/content.test.ts`.

**Interfaces:**
- Produces: `joinedIds(pack: ContentPack, p: Progress, stats?: ...): string[]` in `src/core/progress.ts` — pack characters, pack order, whose `joins` are all met (`conditionMet`, same stats argument the chapter uses); `withJoined(p: Progress, pack: ContentPack): Progress` — appends joined ids missing from `p.roster` (never removes), adds 0 affection/exp entries for them.
- `newProgress`: roster = `joinedIds` of a fresh progress; party = first `partyMax` of it.
- Save normalisation: roster = saved ids (unknown kept, as today) + `withJoined`; no longer appends every pack character. Party = known roster ids, refilled with joined ids up to `partyMax` when empty.

Base pack data (exact):

| id | name | aka | hp | atk | def | spd | crit | reflect | skills (name, target, kind, power, cd) | ultimate |
|---|---|---|---|---|---|---|---|---|---|---|
| taeho | 강태호 | 태호 | 130 | 14 | 12 | 8 | 0.03 | 0 | 어깨치기 (임시) enemy damage 1 0; 방벽 self guard 0.6 3 | 방벽 돌진 (임시) enemy damage 2.6 |
| ijun | 백이준 | 이준 | 90 | 21 | 5 | 14 | 0.12 | 0 | 로우킥 (임시) enemy damage 1 0; 가속 연타 (임시) enemy damage 1.6 2 | 풀 액셀 (임시) enemy damage 3.2 |
| doyun | 서도윤 | 도윤 | 95 | 13 | 7 | 11 | 0.05 | 0 | 제압 (임시) enemy damage 1 0; 조율 ally heal 0.8 3 | 역류 조율 (임시) allEnemies damage 1.6 |
| mujin | 무진 | — | 110 | 18 | 6 | 10 | 0.06 | 0.25 | 할퀴기 (임시) enemy damage 1 0; 수화 self guard 0.5 3 | 야성 해방 (임시) enemy damage 3 |
| giseok | 한기석 | 기석 | 125 | 15 | 11 | 7 | 0.04 | 0 | 짓누르기 (임시) enemy damage 1 0; 중압 allEnemies damage 0.7 3 | 중력 붕괴 (임시) allEnemies damage 1.8 |

Skill ids `<char>_strike`, `<char>_<second>` (`taeho_wall`, `ijun_rush`, `doyun_tune`, `mujin_beast`, `giseok_press`), `<char>_ult`. Outfits `<char>_default` (taeho also `taeho_alt`, kai's old hp ≥ 110 rule → hp ≥ 140). `portrait: "<char>_portrait"`. `joins`: doyun `[{flag join_doyun}]`, mujin `[{flag join_mujin}]`, giseok `[{flag join_giseok}]`; taeho, ijun none.
Enemies: `dumbbell` 폭주 덤벨 (slime's numbers and pattern), `treadmill` 폭주 러닝머신 (wolf's), `smith` 스미스 머신 (brute's); goblin and brute removed; `e_bite` 들이받기, `e_smash` 내려찍기, `e_brace` 버티기. `ch1_hunt1`: battles `[["dumbbell"],["dumbbell","treadmill"],["smith"]]`, `name: "머슬팩토리"`. `runTitle` returns `name` when set (`머슬팩토리 토벌`), else today's slot title. Scenes/chapter: `kai_adult_*` → `taeho_adult_*` (scene, script and chapter refs; conditions on `taeho`); `ch1_intro.char` → `taeho`; chapter node `n3` interact → `taeho`.

- [ ] **Step 1: failing tests** — `roster.test.ts`: a new progress has roster `['taeho','ijun']`, party `['taeho','ijun']`; setting flag `join_doyun` then `withJoined` appends `doyun` with affection 0; a save with roster `['kai','ren']`, party `['kai']` loads to roster `['kai','ren','taeho','ijun']`, party `['taeho','ijun']`; `withJoined` never removes. `content.test.ts`: shipped pack validates with no errors; every invented name ends `(임시)` (check the table's names); `runTitle(base,'ch1_hunt1') === '머슬팩토리 토벌'`. Run → FAIL.
- [ ] **Step 2:** Implement types, validation, `joinedIds`/`withJoined`, save normalisation, `commitProgress` calling `withJoined`, `runTitle`, then the data. Unit → PASS.
- [ ] **Step 3: balance** — make `ult-sim.mjs` take `--party taeho,ijun` (ids) and print the hunt win rate; run seeds 1–200 for `taeho,ijun`. Win rate must be ≥ 95 %; if not, lower `smith`'s hp in steps of 10 (record the final value in the README) until it is. Also print the full-party ultimate numbers for the record (no target change).
- [ ] **Step 4:** Update e2e specs/fixtures that name old ids (saves with `kai`, `slime` hp checks, cast names on screenshots) to the new ids; run the full e2e → all pass. Keep only screenshots of screens whose content changed (lobby name band, party, battle).
- [ ] **Step 5:** Commit `feat(content): the five companions, story joining and the Muscle Factory hunt`.

### Task 3: md scripts are the source

**Files:**
- Create: `src/core/scriptMd.ts`, `src/core/baseScripts.ts`, `tests/unit/story/scriptMd.test.ts`
- Modify: `src/core/types.ts` (`ScriptLine.goto?: number`, `ScriptLine.direction?: string`, `SceneDef.title?: string`), `src/core/labels.ts` (`sceneTitle`: chapter slot title, else `title`, else id), `src/core/story.ts` (`advance` follows a line's `goto`; `backlog`/`stageAt` keep working off history), `src/core/content.ts` (`loadBasePack` merges parsed md scripts; `validatePack` checks line `goto` range), `src/ui/StoryStage.ts` (shows `direction` as a caption), `src/scenes/StoryScene.ts` (passes `direction` to the stage), `tools/balance/core-loader.mjs` (serves `baseScripts.ts` from disk), `data/base/scenes.json` (+`prologue_world`: kind story, script `prologue_world`, `title: "프롤로그"`, requires `[]`), `data/base/scripts.json` (drop `ch1_intro`), `design/narrative/scripts/README.md` (one paragraph: how the game reads the folder and what the parser accepts).

**Interfaces:**
- Produces: `parseScriptMd(md: string, opts: { file: string; cast: Record<string, string> }): { id: string; title: string; lines: ScriptLine[] }` — throws `ScriptMdError` (`message` = `<file>:<line>: <what>`). `cast` maps a speaker label to a character id.
- `scriptIdOf(md: string): string | null` — the header id only (cheap, for picking files).
- `src/core/baseScripts.ts`: `export const scriptSources: Record<string, string>` (file path → md text) via `import.meta.glob('../../design/narrative/scripts/*.md', { query: '?raw', import: 'default', eager: true })`.
- `castOf(pack: ContentPack): Record<string, string>` — each character's `name` and `aka` → id.
- `loadBasePack()` = JSON pack + for each scene's `script` id found by `scriptIdOf` in `scriptSources`, `parseScriptMd(...).lines` (an md script wins over a JSON one of the same id).

Grammar (spec D3, README): body = after the first line that is exactly `---`. Per non-blank line: `[배경: X]` / `[연출: X]` pending for the next text line (`bg`, `direction`; several directions join with ` / `); `[시스템: X]` and any other `[이름: X]` directive → a direction `이름: X` (the editor's format has `[시스템:]`); `[장면 끝…]` → last line `end: true`; `**S:** T` → `{ speaker: S, text: T }` (+ `portrait: [{ char, pos: 'center' }]` when `cast[S]`); a line wrapped in `"`/`“”` → `{ speaker: '{{user}}', text }`; `> **선택지**` then `> N. text [→ <name> 호감도 +K]` → `choice` on the previous text line (option text loses wrapping quotes; effect → `affection: { char: cast[name], delta: K }`); `**(N 선택)**` → option N's `goto` = index of the next text line; `**(합류)**` → every branch's last line gets `goto` = index of the next text line. Anything else → narration `{ text }`.

- [ ] **Step 1: failing tests** — `scriptMd.test.ts`: (a) the real `ch0-world-intro-draft.md` → id `prologue_world`, title `세계 소개`, first line `{ text: '몇 해 전부터, 도시에 열이 고이기 시작했다.', bg: '검은 화면' }`, last line `end: true` with text `그리고 오늘, {{user}}의 첫 출근 날이다.`; (b) the real `ch1-01-assignment-draft.md` → id `ch1_intro`; the narration line `신입한테 팀을 통째로? …` (just before the first `> **선택지**`) has 2 choices; option 1 lands on `원래는 아니지. …`, option 2 on `오, 기합 좋고. …`; the last line of branch 1 `goto`s the 합류 line `그리고 하나 더. …`; the second choice block's option 1 carries `affection: { char: 'ijun', delta: 1 }` and option 2 `{ char: 'taeho', delta: 1 }`; the line `"오, 오늘 발령받은 담당관 {{user}}입니다!"` → speaker `{{user}}` without quotes; `**태호:** 강태호. …` has portrait taeho center; `**???:** ……누구.` has none; (c) errors: `**(3 선택)**` with two options, a choice block first in the body, a branch without `**(합류)**` → `ScriptMdError` whose message starts `x.md:<line>:`. `story.test.ts`: `advance` follows a line `goto`; `content.test.ts`: base pack has `prologue_world` and `ch1_intro` from md, no `ch1_dispatch`/`ch1_overheat`, validates clean. Run → FAIL.
- [ ] **Step 2:** Implement parser, loader, `goto` in `advance`, validation, stage caption (theme `caption`, `textDim`, top-left under the bg label). Unit → PASS. `node tools/balance/ult-sim.mjs --party taeho,ijun` still runs.
- [ ] **Step 3:** Update `story.spec.ts` checks that walked the old JSON `ch1_intro` (line counts, choices, `bg_village`) to the md script; add `@story the 발령 script plays its choice branches and rejoins` (pick option 1, read on to `그리고 하나 더.`). Full e2e → pass; keep the story screenshots that changed.
- [ ] **Step 4:** Commit `feat(story): the md scripts in design/narrative/scripts are the game's source`.

### Task 4: First-run flow 이름 → 프롤로그 → 장면 1 → 첫 토벌

**Files:**
- Modify: `src/core/types.ts` (`SceneDef.next?: { scene: string } | { run: string }`), `src/core/content.ts` (`validatePack`: `next` refs exist), `src/scenes/TitleScene.ts` (`leave()` → `openingScene` unseen ? Story : Lobby), `src/scenes/StoryScene.ts` (`finish()`: first play with `next` → `Story { sceneId, from }` or `Party { runId }`), `data/config.json` (`meta.openingScene: "prologue_world"`), `src/core/tuning.ts` (`openingScene` from meta), `data/base/scenes.json` (`prologue_world.next = { scene: "ch1_intro" }`, `ch1_intro.next = { run: "ch1_hunt1" }`).
- Test: `tests/unit/story/flow.test.ts` (new) for a pure `afterScene(def: SceneDef, replay: boolean): { scene: string } | { run: string } | null` in `src/core/story.ts`; `tests/integration/flow.spec.ts`.

**Interfaces:**
- Consumes: Task 3's md scenes; Task 2's party `['taeho','ijun']`.
- Produces: `afterScene` (null on replay or without `next`); `openingDue(p: Progress, openingScene: string): boolean` (`!p.seenScenes.includes(openingScene)`).

- [ ] **Step 1: failing tests** — unit: `afterScene` returns `next` on a first play and null on a replay; `openingDue`. e2e `@flow a new player names the protagonist, reads the prologue and 발령, and lands on the first hunt's party`: name → Story `prologue_world` → (skip to end) → Story `ch1_intro` → skip → Party with run `ch1_hunt1` and party `taeho, ijun`; reload during the prologue then tap the title → prologue again; replaying `ch1_intro` from the chapter list → back to Lobby. Update the existing `@flow` name test (it expected Lobby after 결정). Run → FAIL.
- [ ] **Step 2:** Implement. Unit + e2e → PASS (full e2e suite). Keep the flow screenshots (`t12-name`, new prologue / 발령 / party shots).
- [ ] **Step 3:** Commit `feat(flow): a first run plays the prologue and 발령, then opens the first hunt`.

---

### Task 5: The parser reads everything the script editor writes

Added during execution (ruling R6): the script editor app (PR #3, `tools/script-editor/FORMAT.md` and `src/core/parse.ts` on branch `claude/project-thread-44ywed`, commit `3de6222`) is how the user edits these md files on the phone, and its format is wider than Task 3's grammar. Every md the editor can write must load in the game or fail with `<file>:<line>: …`; nothing may load silently wrong. The held drafts `ch1-02-first-dispatch-draft.md` and `ch1-04-first-overheat-draft.md` are the editor's own reference fixtures: they must parse in unit tests (read from disk) and stay out of the bundle.

**Files:**
- Modify: `src/core/scriptMd.ts`, `src/core/content.ts` (loader picks scripts by every id in a file), `tests/unit/story/scriptMd.test.ts`, `tests/unit/content/content.test.ts` or `tests/unit/story/story.test.ts` (loader), `design/narrative/scripts/README.md` (name the added forms, point to the editor's FORMAT.md as the shared format).

**Interfaces:**
- Produces: `parseScriptsMd(md: string, opts: ParseOptions): ParsedScript[]` — every script in the file, in order; `parseScriptMd` stays and returns the first. `scriptIdsOf(md: string): string[]` — the header id then each `## …` heading id; `scriptIdOf` stays (first or null).
- `content.ts`: a pure `mdScripts(sources: Record<string, string>, wanted: ReadonlySet<string>, cast: Record<string, string>): Record<string, ScriptLine[]>` used by `loadBasePack`; it throws when two sources hold the same wanted id (names both files).

Grammar added to Task 3's (G1–G7; reference: the editor's `parse.ts` and `game.ts`):
- G1: a choice header is `> **선택지…**` (text may follow 선택지 inside the bold, e.g. `> **선택지 (튜토리얼: …)**`).
- G2: effects after ` → ` are comma-separated parts: `<이름> 호감도 ±N` (`+`, `-` or `−`) → `affection { char: cast[이름], delta }`; `플래그 a b …` → `set: ['a', 'b']`. Errors: an unknown name, a second 호감도 part in one option (the game holds one), any other part.
- G3: a choice block whose next content line is not `**(N 선택)**` has no branches: every option's `goto` is the index of that next line.
- G4: in a block with branches, an option without its `**(N 선택)**` goes to the `**(합류)**` line; when that block has no `(합류)`, error.
- G5: end markers are `[장면 끝…]` and any `[…]` line that is not a `[태그: 글]` directive (e.g. `[→ 토벌 ① 「폭주 헬스장」]`) → `end: true` on the last line of the current path. A branch that ends needs no `goto`. `(합류)` is required only when some path of the block continues; when every path ended, the script ends there, and a content line after it is an error.
- G6: a choice block inside a branch is allowed; `(N 선택)` and `(합류)` attach to the innermost open choice. A choice that already has a line after it and no marker is settled as branch-less (G3), so later markers belong to the enclosing choice (the editor's `settle`).
- G7: `---` followed (blank lines allowed) by `## <제목> (\`id\`)` starts the next script of the file (title = the heading without the id part). A `---` not followed by `## `, or a `## ` heading without a `` `id` ``, is an error; `#` / `###` lines stay errors.
- More than 3 options stays a `validatePack` error (`PACK_LIMITS.choices`).

- [ ] **Step 1: failing tests** — (a) all four md files in `design/narrative/scripts/` parse with the base cast; `ch1-02` gives ids `['ch1_dispatch', 'ch1_dispatch_after']`, `ch1_dispatch`'s last line has `end: true` (from `[→ 토벌 ① …]`), its choice block (header with a description) has 2 options; (b) `→ 이준 호감도 +1, 플래그 ch1_brave` → affection ijun +1 and `set: ['ch1_brave']`; `→ 플래그 a b` → `set: ['a','b']`; `→ 이준 호감도 −1` → delta −1; two 호감도 parts, `→ 기분 좋음`, `→ 없는사람 호감도 +1` → errors pinning the line; (c) branch-less block → both options go to the next line; (d) branch 1 ends with `[장면 끝]` (end, no goto), branch 2 goes to `(합류)`; (e) every branch ends and no `(합류)` → valid, a line after it → error; (f) a choice nested in branch 1: inner branches rejoin at the inner `(합류)`, then branch 1 goes on to the outer `(합류)`; (g) an option without a branch goes to `(합류)`; without `(합류)` → error; (h) `---` + `## 마무리 (\`x_after\`)` → second script `x_after` titled `마무리`; a lone `---` → error; `## 마무리` without id → error; (i) `mdScripts`: an id from a file's second script loads; the same id in two sources → error naming both. Run → FAIL.
- [ ] **Step 2:** Implement. `npx vitest run tests/unit/story tests/unit/content` → PASS; `npm run test:unit`, `npx tsc --noEmit`, `node tools/balance/ult-sim.mjs --party taeho,ijun` → pass; `npm run build` then grep `dist/` for a ch1-02-only phrase → no match.
- [ ] **Step 3:** `@story` e2e → pass (the shipped scripts do not change). Commit `feat(story): the game reads every md the script editor writes`.
