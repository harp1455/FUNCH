# 07 — GPT에게 맡기는 UI·연출 개편 지침서

이 문서는 GPT(Codex)가 이 저장소에서 UI와 전투 연출을 **직접 고치고, 확인하고, 병합까지** 하도록 쓴 지침이다. 01~06번과 달리 결과를 Claude에게 돌려줄 필요가 없다.

- 요청: 사용자 2026-12-22. "완벽한 막기, 전원 협공이나 일부 UI가 너무 특유의 클로드스러움이 남아있어요. UI 및 인터페이스 일부를 GPT로 이관해서 수정할게요."
- 기준 커밋: `main`의 `a7e9f2c`(PR #27) 또는 그 뒤.
- 저장소 전체에 걸리는 규칙은 루트의 [`AGENTS.md`](../../AGENTS.md)에 있다. 이 문서와 다르면 사용자가 직접 한 말이 먼저고, 그다음이 `AGENTS.md`, 그다음이 이 문서다.

## 1. 목적

한 AI가 만든 티가 나는 화면을, 사람이 만든 상용 게임의 화면으로 바꾼다. 규칙과 콘텐츠는 그대로 두고 **보이는 것과 움직이는 것**만 고친다.

사용자가 바라는 것(지금까지 직접 한 말):

- 일본·한국 메이저 게임의 UI와 기능을 벤치마킹하되 베끼지 않는다. 중국 게임은 세계적으로 메이저인 것만, 필요할 때만 참고한다.
- 완성도를 극한으로 끌어올린다.
- 대상은 성인 남성끼리의 관계를 그린 작품을 좋아하는 성인이다. 주인공은 근육질의 성인 남성들이고, 화면의 주인공은 언제나 인물 그림이다.
- 전투에서 아군은 2:3 카드 틀 안에, 적은 틀 없이 서 있다(2026-12-21 결정).
- 전투의 재미는 약점 공략과 협공, 그리고 적의 큰 공격에만 나오는 타이밍 막기다(2026-12-22 결정).

## 2. 무엇이 클로드 티를 내나

색만 바꿔서는 사라지지 않는다. 시험 삼아 `data/theme.json`의 색과 글꼴을 전부 바꾸고 사선을 없애 봤는데, 구성이 같아서 색만 다른 같은 화면이 됐다. 티는 아래 습관들이 **모든 화면에서 똑같이 되풀이되는 것**에서 나온다.

| # | 습관 | 어디서 보이나 | 코드 |
|---|---|---|---|
| 1 | 거의 검은 갈색 바탕, 크림색 글자, 주황 강조, 금색 실선 | 전부 | `data/theme.json` `colors` |
| 2 | 제목마다 명조 계열 글꼴(Hahmlet) | 제목, 버튼, 배너, 전투 외침 | `data/theme.json` `fonts.display`, `text` |
| 3 | 모서리를 깎은 판에 테두리 두 줄. 판, 카드, 버튼, 꼬리표가 모두 같은 문법 | 전부 | `src/ui/Panel.ts`, `src/ui/shapes.ts`, `src/ui/Button.ts`, `src/ui/bake.ts` |
| 4 | 마름모를 만능 기호로 씀: 재화, 자세, 진행도, 메달, 조준점, 불꽃, 막기 고리 | 전부 | `src/ui/marks.ts` `drawDiamond`, `drawCrest` |
| 5 | 12° 평행사변형을 강조마다 씀: 주 버튼, 전원 협공, 컷인, 배너, NEW | 전투, 결과, 타이틀 | `shape.slantDeg`, `shapes.ts` `bladePoints`, `slantOffset` |
| 6 | 제목 아래 짧은 주황 막대, 작은 회색 설명 한 줄 | 증강, 결과, 로비, 타이틀 | 각 장면의 `create()` |
| 7 | 화면이 스스로를 설명하는 문장: "차례를 쓰지 않는다", "고리가 겹칠 때 누르기", "약점이다. 때리면 적의 자세가 깎인다" | 전투 | `src/scenes/BattleScene.ts` `text = '…'`, `Rally.ts`, `BlockRing.ts` |
| 8 | 성격이 다른 순간이 같은 연출: 글자에 굵은 외곽선을 두르고, 크게 나타나 제 크기로 줄어들고, 위로 떠오르며 사라짐 | 완벽한 막기, 자세 붕괴, 버티기, 광폭화 | `src/scenes/battleFx.ts` `word`, `makeWord`, 움직임 값 `breakSlam`·`wordHold` |
| 9 | 코드로 그린 평면 도형 그림: 배경, 적, 증강의 몸, 실루엣 | 전투, 로비, 증강 | `src/ui/stagePaint.ts`, `foePaint.ts`, `bodyPaint.ts`, `bake.ts` `drawFigure` |

`docs/ui/ui-direction.md`의 1절(「야간 단련장」 콘셉트)과 3.2절(버튼 모양)이 이 습관의 출처다. **거기에 묶이지 않아도 된다.** 새 방향을 잡으면 그 절들을 새로 쓴다. 3.4~3.12절의 배치표도 바꾼 만큼 고친다. `docs/ui/ui-direction-preview.html`은 옛 미리보기다.

## 3. 맡는 일과 순서

사용자는 "일부"를 맡긴다고 했다. 1단계를 먼저 끝내 병합하고 사용자의 반응을 본다. 2단계부터는 사용자가 원할 때 이어 간다.

### 1단계 — 사용자가 짚은 전투 연출

| 순간 | 지금 | 파일 |
|---|---|---|
| 완벽한 막기, 막기 | 카드 위에 금색 글자가 찍혔다 사라짐 | 글: `src/core/battleView.ts` `wordsOf` / 모양과 움직임: `src/scenes/battleFx.ts` `word`, `makeWord` |
| 막기 고리 | 마름모 둘이 겹침 + 안내 문장 | `src/scenes/BlockRing.ts`. 판정은 `src/scenes/battleRhythm.ts` `judgeBlock`(그대로 둔다) |
| 전원 협공 버튼 | 주황 평행사변형 + 빗금 셋 + 설명 | `src/scenes/Rally.ts` `RallyButton` |
| 전원 협공 컷인 | 금테 사선 칸에 그림을 넣고 아래에 글자 | `src/scenes/Rally.ts` `RallyCut` |
| 자세 붕괴와 그 밖의 외침 | 완벽한 막기와 같은 연출 | `battleView.ts` `wordsOf`, `battleFx.ts` |
| 필살기 컷인 | 사선 띠 | `src/scenes/CutIn.ts` |
| 전투 개시, 적의 차례, 승리 띠 | 검은 띠 + 위아래 실선 | `battleFx.ts` `banner`. 부르는 곳은 `BattleScene.ts` |
| 피해 숫자, 약점, CRIT | 외곽선 숫자 + 작은 꼬리표 | `battleFx.ts` `makePopup` |

순간마다 **무게와 성격이 달라야** 한다. 막기는 손끝의 쾌감, 무너뜨림은 적이 허물어지는 충격, 전원 협공은 동료들이 한꺼번에 나서는 고조, 필살기는 그 인물 한 사람의 순간이다. 글자를 빼도 어느 순간인지 알 수 있으면 잘된 것이다.

### 2단계 — 전투 화면의 나머지

스킬 칸 `SkillBoard.ts`, 행동자 판 `ActorPanel.ts`, 열기 `HeatMeter.ts`, 필살기 버튼 `UltButton.ts`, 적 판 `EnemyPlate.ts`, 의도 배지 `IntentBadge.ts`, 행동 순서 `OrderStrip.ts`, 아군 카드와 적 `UnitFigure.ts`, 체력 `HpMeter.ts`, 자리 배치 `battleLayout.ts`(모두 `src/scenes/`).

### 3단계 — 공통 부품과 색, 글꼴

`data/theme.json`, `src/ui/Panel.ts`, `Button.ts`, `shapes.ts`, `marks.ts`, `Modal.ts`, `ResourceBar.ts`, `DialogueBox.ts`, `text.ts`. 여기를 바꾸면 모든 화면이 함께 바뀐다.

### 4단계 — 나머지 화면

`src/scenes/`의 `TitleScene`, `LobbyScene`, `PartyScene`·`PartyDetail`, `RunScene`, `AugmentScene`, `ResultScene`, `CareScene`, `GalleryScene`, `StoryScene`, `GameMenu`. 배경 그림은 `src/ui/stagePaint.ts`가 코드로 그린다.

## 4. 바꿔도 되는 것과 두어야 하는 것

**마음껏 바꾼다:** 색, 글꼴, 모양, 배치, 크기, 움직임, 화면에 나오는 안내 문구, 외침 단어, 버튼 글자, 코드로 그린 그림. 새 부품을 만들거나 있는 부품을 버려도 된다.

**둔다:**

- `src/core/`의 규칙과 계산. 예외는 화면 글자를 만드는 `battleView.ts`의 `wordsOf`뿐이다.
- `data/base/`와 `design/narrative/`(스킬, 캐릭터, 대본). 스킬 이름과 대사는 사용자의 것이다.
- `data/config.json`의 밸런스 값. `fx`로 시작하는 연출 값은 바꿔도 된다. 막기 판정 값(`block…`)은 둔다.
- 저장 형식, `android/`, `.github/`, `tools/script-editor/`, `tools/script-server/`, `tools/content/`.
- 조작의 뼈대: 차례가 오면 기본 공격이 이미 골라져 있고, 적을 누르거나 고른 스킬을 한 번 더 누르면 실행한다. AUTO, 1×/2×, 일시정지, 탭으로 컷인 건너뛰기, 메뉴의 "막기 판정" 도움 설정은 계속 있어야 한다.

## 5. 코드에서 지킬 것

1. **좌표.** 월드는 1920×1080이고 이 안이 안전 영역이다. 휴대폰(20:9)에서는 양옆으로 240씩 더 보인다. 배경은 `viewArea(scene)`로 끝까지 칠하고, 글자와 버튼은 0~1920 안에 둔다. 테스트가 모든 글자와 버튼의 자리를 검사한다. 화면을 가로질러 움직이는 동안에는 `setInMotion(obj, true)`로 표시하고, 멈추면 `false`로 되돌린다.
2. **누르는 크기.** 88×88 이상.
3. **`window.game.state`를 깨지 않는다.** 장면이 `publishState`로 내보내는 값을 화면 테스트와 스크린샷 도구가 읽는다. 버튼을 옮기면 그 버튼의 `rect`도 새 자리를 내보내야 한다. 필드를 지우거나 이름을 바꾸면 `tests/integration/screens.ts`와 테스트도 같은 커밋에서 고친다.
4. **전투는 가볍게.** 사용자의 휴대폰(Galaxy S26+)에서 끊긴 적이 있다. 타격, 띠, 컷인이 시작되는 프레임에 새 오브젝트나 텍스처를 만들지 않는다. 미리 만들어 돌려쓰고(풀), 모양은 `bake()`로 텍스처에 구워 이미지로 보여 준다. 매 프레임 다시 그리는 `Graphics`, 실시간 블러, 필터는 쓰지 않는다. MSAA는 꺼 둔다. `vite.config.ts`의 `wholeSprites()`는 그림에 구멍이 나는 문제를 막으므로 지우지 않는다.
5. **시간.** 전투 연출은 2×에서 절반이 된다(`battleFx.ts`의 `ms()`). 막기 고리만 배속을 타지 않는다. 기다림은 `setTimeout`이 아니라 장면의 트윈 시계로 잰다.
6. **장면은 다시 쓰인다.** `create()`가 여러 번 불리므로 상태를 처음에 되돌리고, `this.events.on`으로 붙인 것은 `shutdown`에서 뗀다.
7. **값은 데이터에.** 색, 글꼴, 글자 크기, 움직임 시간은 `data/theme.json`에 둔다. 새 항목은 `src/ui/theme.ts`의 목록에도 넣어야 읽힌다. 연출 강도는 `data/config.json`의 `fx…`에 둔다.
8. **글꼴.** 상업 이용과 앱 내장이 허용된 것만(OFL 등). 파일은 `assets/fonts/`, 라이선스 글은 `assets/fonts/LICENSES/`, 등록은 `src/ui/fonts.ts`, 출처는 `assets/provenance.yaml`. 한글은 11,172자가 모두 있어야 한다.
9. **UI 그림을 새로 넣을 때.** `assets/ui/`에 `.webp`나 `.png`로 넣으면 확장자를 뺀 파일 이름이 그림 키가 되어 코드 수정 없이 불러온다(`src/ui/artFiles.ts`). 출처를 `assets/provenance.yaml`에 적는다. 성적으로 노골적인 그림은 넣지 않는다. 근육질의 벗은 상체는 된다([02](02-character-art-nai.md) 4.1).

## 6. 전후 화면 찍기

```sh
npm ci
npm run build:single
node tools/ui-shots/shots.mjs before      # 고치기 전
# … 고친 뒤 …
npm run build:single
node tools/ui-shots/shots.mjs after       # 고친 뒤
```

30초쯤 걸리고 화면 12장, 시즌 이벤트 7장, 전투 27장, 결과 1장이 나온다. 같은 순간을 같은 프레임에서 찍어 `.scratch/ui-shots/<이름>/`에 둔다(git에 올라가지 않는다). 1단계에서 볼 것은 `22-break`, `23-rally-button`, `24-rally`, `25-block-ring`, `26-block-perfect`, `28-ultimate`다. `--only battle`을 붙이면 전투만 찍는다. `--only events`는 시즌 이벤트 화면만 찍는다: 이벤트가 없을 때의 허브(`14-event-none`), 새 이벤트 알림(`15-event-notice`), 로비 배너와 칭호 칩(`16-lobby-event`), 칭호 고르기(`17-title-picker`), 허브의 이야기·보상 탭(`18-event-story`, `18-event-rewards`), 시즌이 끝난 뒤의 지난 이벤트 창(`19-event-past`). 시즌 고정 팩(`tests/unit/fixtures/season/pack.json`)을 내려받은 콘텐츠처럼 깔고 이벤트 시계를 `window.__funchNow`로 고정해 찍는다. 그림을 새로 넣었을 때는 `--only traits`(다섯 명의 스킬 화면과 특성 화면)와 `--only augments`(증강 카드 22장)로 본다. 크기는 휴대폰과 같은 2400×1080이 기본이고 `--size 1920x1080`으로 바꾼다.

**찍은 그림을 직접 열어 보고 판단한다.** 테스트가 통과해도 보기 좋다는 뜻은 아니다. 연출은 한 장이 아니라 이어지는 장면(`24-rally-1`부터 `-7`)으로 본다.

저장소에는 캐릭터 그림이 없어서 실루엣이 나온다. 실제 게임에서는 그 자리에 그림이 들어간다. 그림이 필요하면 사용자에게 받아 `assets/characters/`에 넣고 다시 빌드한다. 이 폴더는 `.gitignore`에 있다. **그림이 보이는 스크린샷도 커밋하지 않는다.**

## 7. 테스트

```sh
npx tsc --noEmit
npx vitest run                         # 규칙 테스트, 10초 안팎
npx playwright install chromium        # 처음 한 번만
npm run build:single
npx playwright test --trace off        # 화면 테스트 111개, 10분 안팎
npx playwright test --trace off -g "@run"   # 일부만
```

GitHub의 자동 검사는 규칙 테스트와 APK 빌드만 돌린다. **화면 테스트는 병합 전에 직접 돌려야 한다.** 화면 테스트는 `dist-single/`을 열기 때문에 고친 뒤에는 꼭 다시 빌드한다.

### 보이는 것을 바꾸면 함께 고칠 곳

색 9가지, 제목 글꼴, 사선과 모서리 깎기, 외침과 "적의 차례" 띠의 단어를 한꺼번에 바꿔 놓고 검사를 전부 돌려 본 결과다(2026-12-22). 규칙 테스트는 746개 중 2개, 화면 테스트는 111개 중 3개만 걸렸다. 모양과 색은 거의 자유롭고, **단어를 바꿀 때만** 아래를 같이 고치면 된다.

| 바꾼 것 | 함께 고칠 곳 |
|---|---|
| `data/theme.json`의 색이나 글꼴 | `docs/ui/ui-direction-preview.html` 안의 `<script id="theme">`에 같은 `colors`, `fonts`를 옮긴다(`tests/unit/ui/preview-sync.test.ts`가 비교한다) |
| 외침 단어(`wordsOf`) | `tests/unit/battle/battleView.test.ts` |
| 띠의 단어: 전투 개시, 적의 차례, 아군의 차례, 승리 | `tests/integration/run.spec.ts`의 같은 단어 |
| 버튼 글자: 출격, 전투 시작 | `tests/integration/run.spec.ts`, `loop.spec.ts`, `play.ts` |
| 전투의 자리와 크기 | `tests/unit/scenes/battleLayout.test.ts`(2:3 카드, 겹치지 않기, 땅의 높이) |
| 장면이 내보내는 값 | `tests/integration/screens.ts`와 `tools/ui-shots/shots.mjs` |

배치를 크게 바꾸면 자리를 재는 화면 테스트가 더 걸릴 수 있다. 컴퓨터가 바쁘면 시간을 재는 테스트(진단 창을 다섯 번 눌러 여는 `recovery.spec.ts`)가 헛되이 실패하기도 한다. 그때는 그 테스트만 따로 다시 돌려 본다.

테스트를 건너뛰거나 지워서 통과시키지 않는다. 화면을 일부러 바꿔서 틀린 것이 된 기대값만 고치고, 무엇을 왜 고쳤는지 PR에 적는다.

화면 테스트를 돌리면 `production/qa/evidence/`의 사진이 새로 찍힌다. 바꾼 화면의 사진만 커밋한다.

## 8. 작업하고 병합하기

사용자가 병합을 맡겼다. 아래를 모두 만족하면 묻지 않고 병합한다.

1. 최신 `main`에서 `gpt/ui-<주제>` 브랜치를 만든다. 예: `gpt/ui-battle-calls`
2. 고치고, 6절대로 전후를 보고, 7절의 검사를 모두 통과시킨다.
3. `main`이 움직였으면 `git merge origin/main`으로 합치고, 충돌이 있었으면 검사를 다시 돌린다. 강제 푸시는 하지 않는다.
4. PR을 연다. 제목은 `feat(ui): …`처럼 쓰고, 본문에 무엇이 왜 바뀌었는지, 전후 화면에서 볼 점, 돌린 검사와 결과를 적는다.
5. GitHub의 `debug-apk` 검사가 초록색이면 **Squash and merge**로 병합한다.
6. 병합 권한이 없는 환경이면 PR 주소를 사용자에게 주고 병합 버튼을 부탁한다.
7. 사용자에게 전후 그림과 함께 무엇이 달라졌는지 짧게 알린다.

**릴리스는 하지 않는다.** 휴대폰에 새 판이 나가는 것은 사용자가 "릴리스해 주세요"라고 말할 때만이다([05 문서](05-app-update.md)).

한 PR에는 한 단계만 담는다. Claude도 이 저장소에서 일하므로, 3절에 없는 파일은 건드리지 않는 것이 충돌을 줄인다.

## 9. 완료 기준

- [ ] 2절의 습관 가운데 손댄 화면에 남은 것이 없다. 남겼다면 이유를 말할 수 있다.
- [ ] 완벽한 막기, 자세 붕괴, 전원 협공, 필살기를 글자 없이 봐도 구별할 수 있다.
- [ ] 다른 게임의 프레임, 아이콘, 배치, 문구를 그대로 가져온 것이 없다.
- [ ] 휴대폰 크기(2400×1080)에서 작은 글자가 읽히고, 인물의 얼굴을 가리지 않는다.
- [ ] 4절의 "둔다"를 지켰다.
- [ ] 7절의 검사가 모두 통과했고, `main`에 병합됐다.
- [ ] `docs/ui/ui-direction.md`가 지금 화면과 맞는다.

## 10. 바로 붙여넣을 요청문

Codex(ChatGPT 데스크톱 앱, 웹, CLI)에서 저장소 `harp1455/FUNCH`를 고르고 붙여넣는다.

```text
저장소 harp1455/FUNCH의 AGENTS.md와 docs/handoff/07-gpt-ui.md를 끝까지 읽고, 그 지침대로 1단계(전투 연출)를 진행해 주세요.

완벽한 막기, 막기 고리, 전원 협공 버튼과 컷인, 자세 붕괴, 필살기 컷인, 차례 띠, 피해 숫자에서 한 AI가 만든 티가 납니다. 색만 바꾸지 말고 구성, 글자, 움직임을 새로 설계해 주세요. 일본과 한국 메이저 게임의 완성도를 기준으로 하되 베끼지는 마세요.

순서:
1. tools/ui-shots/shots.mjs로 지금 화면을 찍어 직접 보고, 무엇을 어떻게 바꿀지 순간마다 한두 줄로 먼저 알려 주세요. 제 답을 기다리지 말고 바로 이어서 작업하세요.
2. gpt/ui-battle-calls 브랜치에서 고치고, 같은 도구로 다시 찍어 전후를 비교하면서 마음에 들 때까지 다듬어 주세요.
3. 지침 7절의 검사를 모두 통과시키고, 8절대로 PR을 열어 병합까지 해 주세요. 릴리스는 하지 마세요.
4. 끝나면 전후 그림과 함께 무엇이 달라졌는지 짧게 알려 주세요.
```

2단계부터는 첫 문단의 단계 이름만 바꿔 다시 붙여넣는다.

### 준비

- GitHub 저장소가 Codex에 연결돼 있어야 한다. 브랜치를 올리고 병합까지 하려면 쓰기 권한이 필요하다.
- Node 24, 인터넷(`npm ci`와 Chromium 내려받기). Codex 클라우드는 작업 중 인터넷이 기본으로 꺼져 있으므로 **환경의 설정 스크립트**에 다음을 넣는다.

```sh
npm ci
npx playwright install --with-deps chromium
```

- 컴퓨터에서 돌리는 Codex라면 저장소를 새로 받아 여는 것으로 충분하다.
- 캐릭터 그림을 보면서 작업하게 하려면 `assets/characters/`에 그림 파일을 직접 넣어 준다(커밋되지 않는다).

출처(2026-12-22 확인): [AGENTS.md를 읽는 방식](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [Codex 클라우드](https://learn.chatgpt.com/docs/cloud.md), [클라우드 환경과 설정 스크립트](https://learn.chatgpt.com/docs/environments/cloud-environment). 메뉴 이름은 바뀔 수 있다.
