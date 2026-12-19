# FUNCH 뼈대(코어 루프 한 바퀴) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 가로 화면 APK·웹에서 "타이틀 → 로비 → 스토리 장면 → 토벌 3판(판 사이 증강 선택) → 보상·업그레이드 → 조건 충족 시 성인 장면(임시 더미) 해금 → 갤러리"가 한 바퀴 도는 뼈대를 만든다. 그림은 전부 임시, UI는 테마 데이터로 갈아끼울 수 있게.

**Architecture:** 게임 규칙은 Phaser를 모르는 순수 TypeScript(`src/core/`)로 만들어 Vitest로 검증한다. 화면은 Phaser 4 씬(`src/scenes/`)과 테마 기반 UI 부품(`src/ui/`)이 core를 호출만 한다. 모든 수치·대사·조건은 `data/` JSON(콘텐츠 팩)에 있고, 성인 콘텐츠 팩은 저장소 밖 배포 서버에서 같은 형식으로 받아온다.

**Tech Stack:** 템플릿 고정 버전 그대로 — Vite 8.3.4, TypeScript 7.0.2, Vitest 5.0.5, Playwright 1.64.1, Phaser 4.2.1 (`docs/engine-reference/web/VERSION.md`). Capacitor 9.x(`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/filesystem`, `@capacitor/preferences`, `@capacitor/screen-orientation`), Node `^22.12 || ^24 || >=26`.

**Spec:** `docs/superpowers/specs/2026-12-19-funch-game-design.md`

## Global Constraints

- Phaser 4 API만 쓴다. 쓰기 전 `docs/engine-reference/web/phaser.md` 확인 (Phaser 3 코드 금지: pipelines, preFX/postFX, Geom.Point 등).
- 기준 해상도 **1920×1080 가로**, `Phaser.Scale.FIT` + 중앙 정렬. 20:9 폰에서도 UI는 16:9 안전 영역 안에 둔다.
- 게임 수치는 하드코딩 금지: 모두 `data/` JSON. 코드 안 숫자 상수는 레이아웃 비율·테스트 경계값만.
- **성인 콘텐츠(수위 있는 글·그림)는 저장소에 절대 커밋하지 않는다.** 저장소의 `data/base/`에는 수위 없는 더미 텍스트와 단색 임시 이미지만. 성인 장면 자리는 `"[성인 장면 더미 1단계]"` 같은 문구로 채운다.
- 모든 게임 내 무작위는 `src/core/rng.ts`의 시드 RNG만 쓴다(`Math.random` 금지).
- 글자 수 제한·표시는 UTF-16 기준(`string.length`).
- UI: "AI틱" 요소 금지(이모지 아이콘, 기본 시스템 폰트, 보라-파랑 그라데이션, 의미 없는 글래스모피즘, 모든 버튼 동일 모양). 색·여백·폰트·크기는 `data/theme.json`에서만 읽는다.
- 공개 API에 doc comment. 커밋은 Conventional Commits + 본문에 `Spec: docs/superpowers/specs/2026-12-19-funch-game-design.md`와 Task 번호.
- UI·화면 변경은 `production/qa/evidence/`에 스크린샷을 남긴다.
- 앱에 비공개 저장소 토큰을 넣지 않는다. 업데이트는 `data/config.json`의 `contentBaseUrl`(배포 서버)에서만 받는다.

## Review Focus

1. **세이브가 깨졌거나 옛 버전일 때** — 게임이 멈추지 않고 새 세이브로 시작하며 손상 세이브를 백업 키에 남긴다. (Task 4 테스트)
2. **업데이트 다운로드 도중 끊김·해시 불일치** — 기존 팩을 지우지 않고 그대로 실행된다. (Task 9 테스트)
3. **편성 1명으로 토벌** — 1~5명 어떤 인원이든 전투가 시작·종료되고 소프트락이 없다. (Task 6 테스트)
4. **증강 후보가 3개 미만 남음** — 남은 만큼만 보여주고, 0개면 선택 화면을 건너뛴다. (Task 7 테스트)
5. **해금 조건이 없는 데이터를 참조**(없는 퀘스트 ID 등) — 로드 시 검증 오류로 잡혀 개발 중에 드러난다. (Task 2 테스트)

---

## 파일 구조

```
data/
  config.json            # 템플릿 + contentBaseUrl, appVersion, startChapter
  theme.json             # UI 토큰 (색, 폰트, 여백, 크기)
  base/                  # 저장소에 들어가는 수위 없는 기본 팩
    manifest.json
    characters.json  skills.json  enemies.json  augments.json
    runs.json  upgrades.json  scenes.json  chapters.json
src/
  core/                  # Phaser 없음. Node에서 테스트
    rng.ts  types.ts  content.ts  conditions.ts  progress.ts  save.ts
    stats.ts  battle.ts  run.ts  story.ts  update.ts
  ui/                    # 테마 기반 Phaser 부품
    theme.ts  Button.ts  Panel.ts  ResourceBar.ts  DialogueBox.ts  layout.ts
  scenes/
    BootScene.ts TitleScene.ts LobbyScene.ts StoryScene.ts PartyScene.ts
    RunScene.ts BattleScene.ts AugmentScene.ts ResultScene.ts GalleryScene.ts
  platform/
    storage.ts  fileStore.ts           # 웹/Capacitor 어댑터
  main.ts  hook.ts
tests/unit/<system>/*.test.ts
tests/integration/*.spec.ts
docs/ui/ui-direction.md
docs/handoff/*.md
android/                 # Capacitor가 생성
.github/workflows/apk.yml
```

---

### Task 1: 엔진 설정과 가로 화면 부팅

**Files:**
- Create: 템플릿 스캐폴드 일체(`/setup-engine web` 또는 `.claude/scripts/web-scaffold.sh --starter phaser`)
- Modify: `project.yaml`(engine.name: Web), `src/main.ts`, `data/config.json`, `index.html`
- Test: `tests/integration/boot.spec.ts`

**Interfaces:**
- Produces: `window.game: GameHook`(템플릿 `src/hook.ts`), `?scene=<SceneKey>`로 특정 씬 시작, `SceneKey` 유니온 타입 `'Boot'|'Title'|'Lobby'|'Story'|'Party'|'Run'|'Battle'|'Augment'|'Result'|'Gallery'` (`src/scenes/keys.ts`).

- [ ] **Step 1:** `/setup-engine web`을 phaser 스타터로 실행(`project.yaml`에 Web 기록, 템플릿 고정 버전 유지). `npm ci && npm test` 통과 확인.
- [ ] **Step 2:** `boot.spec.ts`에 테스트 추가: `@boot landscape 1920x1080` — 페이지 로드 후 `window.game.scene === 'Title'`, 캔버스 내부 크기 1920×1080. 실행 → FAIL.
- [ ] **Step 3:** `src/main.ts`를 Phaser 게임 설정으로 교체: `width:1920, height:1080, scale:{mode:FIT, autoCenter:CENTER_BOTH}`, 씬 목록은 `BootScene`, `TitleScene`(빈 화면 + 제목 텍스트)만. `data/config.json`에 `appVersion:"0.1.0"`, `contentBaseUrl:""`, `startChapter:"ch1"` 추가(각 항목은 템플릿 형식 `{value,...}` 아닌 일반 문자열; 문자열 설정은 `meta` 객체로 묶음).
- [ ] **Step 4:** `npm run test:e2e -- --grep @boot` → PASS. 스크린샷 `production/qa/evidence/t01-title.png`.
- [ ] **Step 5:** Commit `feat: set up Phaser 4 landscape boot (Task 1)`.

### Task 2: 콘텐츠 팩 스키마와 로더

**Files:**
- Create: `src/core/types.ts`, `src/core/content.ts`, `data/base/*.json`
- Test: `tests/unit/content/content.test.ts`

**Interfaces:**
- Produces (types.ts):
  - `type StatBlock = { hp:number; atk:number; def:number; spd:number; crit:number; reflect:number }`
  - `type Condition = { kind:'quest'; id:string } | { kind:'stat'; char:string; stat:keyof StatBlock; gte:number } | { kind:'affection'; char:string; gte:number } | { kind:'flag'; id:string } | { kind:'sceneSeen'; id:string }`
  - `type CharacterDef = { id:string; name:string; base:StatBlock; skills:string[]; outfits:{ id:string; requires:Condition[] }[]; portrait:string }`
  - `type SkillDef = { id:string; name:string; target:'enemy'|'allEnemies'|'ally'|'self'; power:number; kind:'damage'|'heal'|'guard'; cooldown:number }`
  - `type EnemyDef = { id:string; name:string; base:StatBlock; pattern:string[] }` (pattern = 순서대로 쓰는 스킬 ID, 반복)
  - `type AugmentDef = { id:string; name:string; text:string; mods:Partial<StatBlock>; tags:string[]; rarity:'common'|'rare'|'epic' }`
  - `type RunDef = { id:string; battles:string[][]; augmentChoices:number; rewards:{ exp:number; currency:number } ; completesQuest?:string }`
  - `type SceneDef = { id:string; kind:'story'|'adult'; char?:string; stage?:number; requires:Condition[]; script:string; onComplete:{ statBonus?:{ char:string; mods:Partial<StatBlock> }; setFlags?:string[]; affection?:{ char:string; delta:number } } }`
  - `type ChapterDef = { id:string; title:string; nodes:{ id:string; type:'scene'|'run'|'minigame'|'interact'; ref:string; requires:Condition[] }[]; nextRequires:Condition[] }`
  - `type UpgradeDef = { stat:keyof StatBlock; perLevel:number; costBase:number; costGrowth:number; maxLevel:number }`
  - `type ContentPack = { id:string; version:string; characters, skills, enemies, augments, runs, scenes, chapters: Record<string, …Def>; upgrades: UpgradeDef[]; scripts: Record<string, ScriptLine[]> }`
- Produces (content.ts): `mergePacks(packs: ContentPack[]): ContentPack` (뒤 팩이 같은 ID를 덮어씀), `validatePack(p: ContentPack): string[]` (오류 메시지 목록, 빈 배열이면 정상), `loadBasePack(): ContentPack` (`data/base` import).

- [ ] **Step 1: 실패 테스트** — `validatePack`: (a) 기본 팩 → `[]`; (b) 캐릭터가 없는 스킬 ID 참조 → `"characters.kai.skills: unknown skill 'nope'"` 포함; (c) Condition `quest` ID가 어떤 `RunDef.completesQuest`에도 없음 → 오류; (d) `SceneDef.script`가 `scripts`에 없음 → 오류. `mergePacks`: 성인 팩이 `scenes.kai_adult_1`의 `script`를 덮어씀.
- [ ] **Step 2:** 실행 → FAIL.
- [ ] **Step 3:** 구현. 기본 팩 내용: 캐릭터 5명(`kai`,`ren`,`doyun`,`haru`,`jin`, 이름·스탯은 임시), 적 4종, 스킬 캐릭터당 2개, 증강 12개(설계서 예시 2개 포함: `glute_up` "둔부가 커진다" `{hp:5, def:3}`, `chest_up` "흉부가 커진다" `{reflect:0.15}`), 런 1개(`ch1_hunt1`, 전투 3판, augmentChoices 3, completesQuest `q_ch1_hunt1`), 챕터 `ch1`(스토리→런→캐릭터 성인 장면 노드), 업그레이드 4종, 성인 장면 더미(캐릭터 `kai` 1·2단계, `requires`: 1단계=`quest q_ch1_hunt1`+`affection kai ≥ 10`, 2단계=`sceneSeen kai_adult_1`+`stat kai atk ≥ 25`).
- [ ] **Step 4:** PASS 확인. **Step 5:** Commit.

### Task 3: 진행 상태와 조건 평가

**Files:** Create `src/core/progress.ts`, `src/core/conditions.ts`; Test `tests/unit/progress/conditions.test.ts`

**Interfaces:**
- Produces: `type Progress = { version:number; chapter:string; questsDone:string[]; flags:string[]; seenScenes:string[]; affection:Record<string,number>; upgradeLevels:Record<string, Partial<Record<keyof StatBlock, number>>>; sceneBonuses:Record<string, Partial<StatBlock>>; outfit:Record<string,string>; party:string[]; roster:string[]; exp:Record<string,number>; currency:number }`
- `newProgress(pack: ContentPack): Progress`
- `evaluate(conds: Condition[], p: Progress, statsOf: (char:string)=>StatBlock): { ok:boolean; missing:Condition[] }`
- `completeScene(p: Progress, scene: SceneDef): Progress` (불변 갱신: seenScenes 추가, statBonus 누적, flags, affection)

- [ ] **Step 1: 실패 테스트** — 빈 조건 → ok; affection 9 vs gte 10 → missing에 그 조건; stat 조건은 `statsOf` 결과로 판정; `completeScene` 두 번 호출해도 보너스는 한 번만(이미 본 장면은 무시).
- [ ] **Step 2–5:** FAIL 확인 → 구현 → PASS → Commit.

### Task 4: 세이브

**Files:** Create `src/core/save.ts`, `src/platform/storage.ts`; Test `tests/unit/save/save.test.ts`

**Interfaces:**
- `interface KeyValueStore { get(key:string):Promise<string|null>; set(key:string, v:string):Promise<void> }`
- `SAVE_VERSION = 1`; `serialize(p: Progress): string`; `loadSave(store: KeyValueStore, pack: ContentPack): Promise<{ progress:Progress; recovered:boolean }>`; `writeSave(store, p): Promise<void>`
- `storage.ts`: `webStore(): KeyValueStore`(localStorage), `capacitorStore(): KeyValueStore`(`@capacitor/preferences`), `defaultStore()`(Capacitor 네이티브면 후자)

- [ ] **Step 1: 실패 테스트(메모리 store)** — 왕복 저장/로드 동일; 깨진 JSON → `recovered:true`, 새 Progress, 원문이 `funch.save.corrupt`에 보관; `version` 0 → 마이그레이션 함수 통과 후 1; 팩에 없는 캐릭터 ID가 party에 있으면 제거.
- [ ] **Step 2–5:** FAIL → 구현 → PASS → Commit.

### Task 5: 능력치 계산과 업그레이드·복장

**Files:** Create `src/core/stats.ts`; Test `tests/unit/stats/stats.test.ts`

**Interfaces:**
- `effectiveStats(charId:string, p:Progress, pack:ContentPack, runMods?:Partial<StatBlock>): StatBlock` = base + Σ(upgradeLevel×perLevel) + sceneBonuses + runMods. `reflect`·`crit`는 0~1로 clamp.
- `upgradeCost(def:UpgradeDef, level:number): number` = `Math.round(costBase * costGrowth ** level)`
- `buyUpgrade(p, charId, stat, pack): Progress | { error:'max'|'currency' }`
- `unlockedOutfits(charId, p, pack): string[]` (requires 충족한 복장 ID)

- [ ] **Step 1: 실패 테스트** — 기본 팩 `kai`의 base + 업그레이드 2레벨 + 장면 보너스 합산 값 검증; 비용 공식 경계값(level 0 = costBase); 재화 부족·최대 레벨 오류; reflect 1.4 입력 → 1로 clamp; 능력치 도달 시 복장 해금.
- [ ] **Step 2–5:** FAIL → 구현 → PASS → Commit.

### Task 6: 턴제 전투 엔진

**Files:** Create `src/core/rng.ts`, `src/core/battle.ts`; Test `tests/unit/battle/battle.test.ts`

**Interfaces:**
- `makeRng(seed:number): () => number` (mulberry32)
- `type Unit = { uid:string; defId:string; side:'ally'|'enemy'; stats:StatBlock; hp:number; cooldowns:Record<string,number>; guard:boolean }`
- `type BattleState = { units:Unit[]; turnQueue:string[]; round:number; log:BattleEvent[]; result:'ongoing'|'win'|'lose' }`
- `type BattleEvent = { t:'damage'|'heal'|'guard'|'reflect'|'crit'|'defeat'|'turn'; src:string; dst?:string; amount?:number }`
- `startBattle(allies:{defId:string; stats:StatBlock}[], enemyIds:string[], pack, rng): BattleState` (allies 1~5명, 그 외 throw)
- `intentOf(state, enemyUid, pack): { skill:string; targets:string[] }` (적 다음 행동 미리보기)
- `act(state, actorUid, skillId, targetUid|null, pack, rng): BattleState`
- `autoAct(state, pack, rng): BattleState` (현재 차례가 적이면 패턴대로, 아군이면 사용 가능한 첫 데미지 스킬 → 가장 HP 낮은 적; 자동 전투 버튼용)
- 피해 공식: `max(1, round(power*atk*(1 + crit배율 if crit) - def))`, crit배율은 `data/config.json`의 `critMultiplier`; reflect: 피격 시 `rng() < reflect`면 받은 피해의 `reflectRatio`(config) 만큼 공격자에게.

- [ ] **Step 1: 실패 테스트** — 같은 시드 두 번 → 로그 동일; spd 높은 유닛이 먼저; 1명 편성 vs 적 1 → `autoAct` 반복으로 200턴 안에 종료(소프트락 없음); 6명 편성 throw; guard 시 다음 피해 절반; reflect=1 → 반사 이벤트 발생; `intentOf`가 실제 다음 `autoAct` 행동과 일치.
- [ ] **Step 2–5:** FAIL → 구현 → PASS → Commit.

### Task 7: 토벌 코스와 증강

**Files:** Create `src/core/run.ts`; Test `tests/unit/run/run.test.ts`

**Interfaces:**
- `type RunState = { runId:string; index:number; augments:string[]; mods:Partial<StatBlock>; offer:string[]; party:string[]; partyHp:Record<string,number>; status:'battle'|'pick'|'won'|'lost' }`
- `startRun(runId, party:string[], pack, rng): RunState`
- `offerAugments(rs, pack, rng): RunState` (이미 가진 것 제외, `augmentChoices`개, 부족하면 남은 만큼, 0개면 `status` 바로 'battle')
- `pickAugment(rs, augId): RunState` (offer에 없는 ID면 throw)
- `onBattleEnd(rs, result:'win'|'lose', hpLeft:Record<string,number>, pack, rng): RunState` (마지막 판 승리 → 'won')
- `finishRun(rs, p:Progress, pack): Progress` (won이면 rewards 지급·completesQuest 기록, 증강은 Progress에 남지 않음, lost면 exp 절반만 — 비율은 config `loseExpRatio`)

- [ ] **Step 1: 실패 테스트** — 3판 코스 흐름 battle→pick→battle→pick→battle→won; 증강 mods 누적; 후보 2개 남았을 때 2개; 0개면 pick 생략; `finishRun` 후 Progress에 증강 흔적 없음·퀘스트 완료·재화 증가.
- [ ] **Step 2–5:** FAIL → 구현 → PASS → Commit.

### Task 8: 비주얼노벨 스크립트 러너

**Files:** Create `src/core/story.ts`; Test `tests/unit/story/story.test.ts`

**Interfaces:**
- `type ScriptLine = { speaker?:string; text:string; bg?:string; cg?:string; portrait?:{ char:string; pose?:string; pos:'left'|'center'|'right' }[]; choice?:{ text:string; goto:number; set?:string[]; affection?:{char:string; delta:number} }[]; end?:boolean }`
- `type StoryCursor = { scriptId:string; i:number; flagsSet:string[]; affectionDelta:Record<string,number> }`
- `current(cur, pack): ScriptLine`; `advance(cur, pack, choiceIndex?:number): StoryCursor | 'done'`
- `backlog(cur, pack, n:number): ScriptLine[]` (지난 대사 보기)

- [ ] **Step 1: 실패 테스트** — 선택지 없는 줄 advance → i+1; 선택지 줄에서 choiceIndex 없이 advance → throw; 선택 → goto·flags·affection 반영; end 줄 → 'done'; backlog 최근 n줄.
- [ ] **Step 2–5:** FAIL → 구현 → PASS → Commit.

### Task 9: 콘텐츠 업데이트(배포 서버)

**Files:** Create `src/core/update.ts`, `src/platform/fileStore.ts`; Test `tests/unit/update/update.test.ts`

**Interfaces:**
- `type Manifest = { packId:string; version:string; minAppVersion:string; files:{ path:string; sha256:string; size:number }[] }`
- `compareVersions(a,b): -1|0|1` (semver 숫자 3자리)
- `planUpdate(local:Manifest|null, remote:Manifest, appVersion:string): { action:'none'|'download'|'needAppUpdate'; files:string[] }`
- `interface FileStore { read(path):Promise<Uint8Array|null>; write(path, data):Promise<void>; remove(path):Promise<void>; rename(from,to):Promise<void> }`
- `applyUpdate(plan, remote, fetchFile:(path)=>Promise<Uint8Array>, store:FileStore): Promise<'ok'|'failed'>` — `staging/`에 받고 전부 sha256 검증 통과 시에만 `packs/<packId>/`로 교체, 실패 시 staging 삭제·기존 유지.
- `fileStore.ts`: 웹은 IndexedDB, 네이티브는 `@capacitor/filesystem`(Directory.Data).

- [ ] **Step 1: 실패 테스트(메모리 FileStore, 가짜 fetch)** — 같은 버전 → none; 원격 minAppVersion > appVersion → needAppUpdate; 변경 파일만 목록; 두 번째 파일 해시 불일치 → 'failed' + 기존 파일 그대로; fetch가 도중 throw → 'failed' + 기존 그대로.
- [ ] **Step 2–5:** FAIL → 구현 → PASS → Commit.

### Task 10: UI 방향 문서와 테마 토큰

**Files:** Create `docs/ui/ui-direction.md`, `data/theme.json`, `src/ui/theme.ts`; Test `tests/unit/ui/theme.test.ts`

**Interfaces:**
- `type Theme = { colors:Record<'bg'|'panel'|'panelEdge'|'accent'|'accent2'|'text'|'textDim'|'danger'|'gold', string>; fonts:{ display:string; body:string; number:string }; radius:number; space:number[]; sizes:{ hudHeight:number; dialogueHeight:number; buttonH:number } }`
- `loadTheme(): Theme` (`data/theme.json` 검증, 빠진 키는 오류)

- [ ] **Step 1:** 벤치마크 정리: 일본·한국 상용 수집형 RPG/비주얼노벨의 로비·편성·전투 HUD·대사창·갤러리·보상 연출의 **구성 원리**(정보 배치, 시선 흐름, 연출 리듬, 버튼 위계)를 화면별 표로. 특정 게임 에셋·로고 복제 금지. 각 화면 와이어프레임(텍스트)을 1920×1080 좌표로. 
- [ ] **Step 2:** 폰트 선정은 `font-research` 스킬로 상업 무료 한글 폰트 2종(제목용/본문용) + 숫자용 1종, 라이선스 기록 `assets/provenance.yaml`.
- [ ] **Step 3:** 테스트: `loadTheme()`이 기본 테마 통과, 키 누락 시 throw. FAIL → 구현 → PASS.
- [ ] **Step 4:** **사용자 검토 요청**(문서 링크). 승인 전 Task 11 시작 금지.
- [ ] **Step 5:** Commit.

### Task 11: UI 부품

**Files:** Create `src/ui/layout.ts`, `Button.ts`, `Panel.ts`, `ResourceBar.ts`, `DialogueBox.ts`; Test `tests/integration/ui-kit.spec.ts` + 개발용 `?scene=UiKit` 갤러리 씬(`src/scenes/UiKitScene.ts`)

**Interfaces:**
- `safeArea(scene): Phaser.Geom.Rectangle` 대신 `{x,y,w,h}` (16:9 기준)
- `new Button(scene, x, y, { label:string; variant:'primary'|'secondary'|'ghost'|'danger'; onTap:()=>void; disabled?:boolean })` — 눌림 축소·해제 트윈, 비활성 시 입력 무시
- `new Panel(scene, x, y, w, h, { variant:'default'|'inset' })` — 9-slice 자리(임시는 Graphics, 이미지 오면 교체)
- `new ResourceBar(scene, { currency:number })` 상단 우측 고정
- `new DialogueBox(scene, theme)` — `show(line:ScriptLine)`, 타자 효과(속도 config `textSpeed`), 탭 시 즉시 완성→다음, `onNext` 콜백, 이름표, 백로그 버튼, 자동/스킵 토글

- [ ] **Step 1:** Playwright 테스트: `?scene=UiKit`에서 각 변형이 그려지고 `window.game.state.uiKit.buttons === 4`; 1920×1080·2400×1080 뷰포트 두 장 스크린샷 `production/qa/evidence/t11-uikit-*.png`. FAIL.
- [ ] **Step 2:** 구현 → PASS → 스크린샷 확인(안전 영역 밖에 UI 없음) → Commit.

### Task 12: 타이틀·로비·갤러리 씬

**Files:** Create `TitleScene.ts`, `LobbyScene.ts`, `GalleryScene.ts`, `src/scenes/keys.ts`; Modify `main.ts`; Test `tests/integration/flow.spec.ts`

**Interfaces:**
- 씬 간 공유: `registry`에 `{ pack:ContentPack; progress:Progress; store:KeyValueStore }` (BootScene이 로드). 키 `'ctx'`, 타입 `GameCtx` (`src/scenes/ctx.ts`).
- `window.game.state` = `{ scene, progress }` 요약.

- [ ] **Step 1:** 테스트: 타이틀 탭 → Lobby; 로비에 챕터 노드 목록·편성·갤러리 버튼; 갤러리는 `seenScenes`만 열림, 나머지는 잠금 + 부족 조건 표시(`evaluate().missing`). FAIL.
- [ ] **Step 2:** 구현(로비: 대표 캐릭터 큰 자리 + 우측 메뉴 + 상단 재화 — Task 10 와이어프레임대로) → PASS → 스크린샷 → Commit.

### Task 13: 스토리(비주얼노벨) 씬

**Files:** Create `StoryScene.ts`; Test `flow.spec.ts`에 추가

- [ ] **Step 1:** 테스트: `?scene=Story&script=ch1_intro`에서 탭 반복 → 선택지에서 1번 선택 → 끝나면 `progress.seenScenes`에 추가·세이브 기록·Lobby 복귀. 성인 장면 더미도 같은 씬으로 재생되고 완료 시 `sceneBonuses` 반영. FAIL.
- [ ] **Step 2:** 구현(배경·CG·초상 3자리, DialogueBox, 백로그, 자동/스킵) → PASS → 스크린샷 → Commit.

### Task 14: 편성·토벌·전투·증강·결과 씬

**Files:** Create `PartyScene.ts`, `RunScene.ts`, `BattleScene.ts`, `AugmentScene.ts`, `ResultScene.ts`; Test `tests/integration/run.spec.ts`

- [ ] **Step 1:** 테스트(`?seed=1`): 편성 1명/5명 각각 → 토벌 시작 → 전투에서 자동 버튼 → 승리 → 증강 3장 중 1장 → 3판 후 결과 화면(경험치·재화) → 로비; 업그레이드 구매 후 능력치 표시 증가. 전투 화면에 적 다음 행동 아이콘 표시. 배속 1x/2x 토글. FAIL.
- [ ] **Step 2:** 구현. 연출: 피격 시 카메라 흔들림·숫자 팝업·파티클(Phaser 4 API) — 값은 config. → PASS → 스크린샷(전투·증강·결과) → Commit.

### Task 15: 한 바퀴 통합 검증

**Files:** Test `tests/integration/loop.spec.ts`

- [ ] **Step 1:** 새 세이브로: 타이틀 → 스토리 `ch1_intro` → 토벌 `ch1_hunt1` 승리 → 상호작용으로 kai 호감도 10 → 갤러리에서 `kai_adult_1` 해금 확인 → 재생 → kai 능력치 증가 확인. 페이지 새로고침 후 진행 유지. 스크린샷 `t15-loop-*.png`.
- [ ] **Step 2:** 실패 시 원인 Task로 돌아가 수정(테스트 비활성화 금지) → PASS → Commit.

> 상호작용(대화·선물)은 이 뼈대에서 "대화하기" 버튼 1개(호감도 +`config.talkAffection`, 하루 횟수 제한 없음)로 최소 구현해 Task 12 로비에 붙인다. 미니게임 노드는 "준비 중" 자리만.

### Task 16: APK (Capacitor, 가로 고정)

**Files:** Create `capacitor.config.ts`, `android/`(생성), `.github/workflows/apk.yml`; Modify `package.json`(scripts `cap:sync`), `src/main.ts`(네이티브면 `ScreenOrientation.lock({orientation:'landscape'})`)

- [ ] **Step 1:** Capacitor 9 설치·`npx cap add android`, `appId:"com.funch.game"`(사용자 확인 필요 시 질문), `webDir:"dist"`. AndroidManifest `screenOrientation="sensorLandscape"`.
- [ ] **Step 2:** 워크플로: push 시 `npm ci && npm run build && npx cap sync android && ./gradlew assembleDebug`, 결과 APK를 Actions artifact로 업로드. **저장소엔 기본 팩(수위 없음)만 들어가므로 APK에도 성인 콘텐츠 없음** — 성인 팩은 Task 9 업데이트로 받음.
- [ ] **Step 3:** Actions 실행 녹색 + artifact 존재 확인 → Commit. 사용자에게 APK 설치·실기기 가로 화면 스크린샷 요청.

### Task 17: 외부 AI 이관 지침서

**Files:** Create `docs/handoff/README.md`, `docs/handoff/01-ui-art-kit.md`, `docs/handoff/02-character-art-nai.md`, `docs/handoff/03-content-pack-format.md`

- [ ] **Step 1:** 각 지침서 형식: 목적 / 어떤 AI에 맡기면 좋은지 / 입력(붙여넣을 문서·이미지) / 결과물 규격(파일명 규칙, 해상도, 포맷, 9-slice 여백) / 완료 기준 / 저장 위치(수위 있는 것은 저장소 밖) / 바로 붙여넣을 요청문 예시.
  - 01: UI 아트 키트(패널 프레임, 버튼 4종, 아이콘 세트, 장식) — Task 10 방향 문서를 입력으로.
  - 02: NAI 캐릭터 스탠딩·CG 규격(1920×1080 기준 크기, 투명 배경, 표정 차분 파일명 `char_pose_expr.png`), 캐릭터 5명 설정 메모 자리.
  - 03: 성인 장면 대본을 팩 형식(`ScriptLine[]` JSON)으로 쓰는 법 — 사용자가 직접 또는 다른 AI로 변환.
- [ ] **Step 2:** Commit.

---

## 이 계획에서 하지 않는 것 (다음 계획으로)

- PC 실행파일 포장(Electron 등), 웹 배포 사이트 연동
- 미니게임 실제 구현, 스킨 상점, Live2D
- 배포 서버 자체 구축(이 뼈대는 `contentBaseUrl`에 정적 파일 서버가 있다고 가정)
- 실제 스토리·캐릭터 설정·그림
