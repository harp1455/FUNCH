# 04 — GPT 교차 검수 지침서 (게임 + 대본 편집 앱)

Claude가 만든 코드를 다른 회사의 AI가 처음 보는 눈으로 검수한다. 같은 AI가 자기 결과를 다시 보면 같은 곳을 놓치기 쉽기 때문이다. 검수자는 **읽고 보고서만 쓴다.** 고치는 일은 보고서를 받은 Claude가 한다.

## 1. 목적

- 플레이어가 실제로 겪을 버그, 데이터 손실, 막히는 흐름을 찾는다.
- 보안·콘텐츠 규칙 위반(성인 콘텐츠, 비밀 값 노출)을 찾는다.
- 대본 md 형식을 게임과 편집 앱이 똑같이 읽는지 확인한다.
- 코드 품질(시험이 실제로 검사하는지, 구조)은 그다음이다.

## 2. 어떤 AI에 맡기면 좋은지

- **ChatGPT (GPT-6.3)**: 저장소 전체를 읽을 수 있는 기능을 쓴다. 두 가지 방법이 있다.
  1. ChatGPT 설정에서 GitHub을 연결하고 저장소 `harp1455/FUNCH`를 고른다. 공식 안내: [Connecting GitHub to ChatGPT](https://help.openai.com/en/articles/11145903-connecting-github-to-chatgpt). 메뉴 이름과 위치는 바뀔 수 있다(확인 필요, 2026-12-20 기준).
  2. 연결이 안 되면 GitHub 저장소 페이지에서 **Code → Download ZIP**으로 받아 ChatGPT에 올린다. 저장소는 공개라 로그인 없이 받을 수 있다.
- 코드를 직접 실행할 수 있는 모드라면 5절의 명령을 돌려 보게 한다. 실행 못 해도 읽기 검수만으로 충분하다.
- Gemini 4에 같은 요청문을 줘도 된다. 두 결과가 겹치는 지적은 신뢰도가 높다.

## 3. 입력

| 항목 | 값 |
|---|---|
| 저장소 | https://github.com/harp1455/FUNCH (공개) |
| 브랜치·커밋 | `main`, 커밋 `bdf2039` 또는 그 이후 |
| 이미 알려진 문제 목록 | [PR #2 설명](https://github.com/harp1455/FUNCH/pull/2)의 "Deferred items" 절들(게임). 편집 앱([PR #3](https://github.com/harp1455/FUNCH/pull/3))은 따로 적힌 목록이 없다 |

## 4. 검수 범위와 먼저 읽을 문서

### 4.1 게임 (Phaser 4 + TypeScript, Capacitor로 안드로이드 APK)

| 폴더·파일 | 내용 |
|---|---|
| `src/core/` | 순수 규칙(전투, 증강, 진행, 저장, 대본 해석). 화면 코드 없음 |
| `src/scenes/`, `src/ui/`, `src/platform/` | 화면(타이틀, 로비, 이야기, 편성, 전투, 증강, 결과, 갤러리), UI 부품, 폰 대응 |
| `data/base/*.json`, `data/config.json` | 기본 콘텐츠 팩과 조정 값 |
| `design/narrative/scripts/*.md` + `README.md` | 게임이 켜질 때 직접 읽는 대본과 그 문법 |
| `src/core/scriptMd.ts` | 대본 md 해석기 |
| `tests/unit/` (Vitest), `tests/integration/` (Playwright) | 시험 |
| `android/`, `capacitor.config.ts`, `.github/workflows/apk.yml` | APK 빌드 |
| `tools/balance/`, `tools/perf/` | 밸런스 시뮬레이션, 프레임 측정 도구 |

먼저 읽을 문서:
- 게임 설계: `docs/superpowers/specs/2026-12-19-funch-game-design.md`
- 추가 설계: `docs/superpowers/specs/2026-12-20-battle-ultimate.md`, `docs/superpowers/specs/2026-12-20-story-content.md`
- 구현 계획(작업별 결정): `docs/superpowers/plans/` 안의 네 파일
- 화면 방향: `docs/ui/ui-direction.md`
- 콘텐츠 팩 형식: `docs/handoff/03-content-pack-format.md`

### 4.2 대본 편집 앱 (`tools/script-editor/`, Vite + Preact + Capacitor, 웹 + APK)

| 폴더·파일 | 내용 |
|---|---|
| `tools/script-editor/FORMAT.md` | 대본 md 표기. 게임이 거부하는 모양은 §5 |
| `tools/script-editor/src/core/` | 해석(parse), 다시 쓰기(serialize), 편집, 게임 검사 |
| `tools/script-editor/src/vendor/game/` | 게임 `src/core/scriptMd.ts`를 그대로 복사한 것 |
| `tools/script-editor/src/store/` | 기기 저장(IndexedDB), 백업 |
| `.github/workflows/script-editor.yml` | 웹(GitHub Pages)·APK 배포 |

설계: `docs/superpowers/specs/2026-12-20-script-editor-design.md`, 계획: `docs/superpowers/plans/2026-12-20-script-editor.md`

## 5. 실행해 볼 명령 (실행 가능한 경우만)

Node 24 이상이 필요하다.

```bash
# 게임
npm ci
npm run test:unit        # Vitest 단위 시험
npx tsc --noEmit         # 타입 검사
node tools/balance/ult-sim.mjs --party taeho,ijun   # 첫 토벌 자동 전투 승률

# 편집 앱
cd tools/script-editor
npm ci
npm run test:unit
```

화면 시험(`npm run test:e2e`)은 Playwright용 Chromium이 필요해 생략해도 된다.

## 6. 검수 포인트 (중요한 순서)

1. **플레이어가 막히거나 잃는 것**
   - 처음 시작: 이름 입력 → 프롤로그 → 장면 1 「발령」 → 첫 토벌 편성. 중간에 앱을 끄고 다시 켜면 어떻게 되는가.
   - 이야기: 선택지 갈래와 합류, 호감도, 다시 보기.
   - 저장: 저장 형식 버전 3 이관(`src/core/save.ts`). 예전 저장, 깨진 저장, 다른 버전 저장.
   - 전투: 차례 순서, 필살기 게이지와 컷인, 자동 전투, 전멸과 승리, 토벌 포기.
   - 증강, 결과, 로비·갤러리의 잠금 조건.
2. **대본 md**
   - 편집 앱이 쓸 수 있는 md는 게임에서 그대로 읽히거나, `파일:줄: 설명` 오류로 멈춰야 한다. **조용히 잘못 읽히는 경우**(갈래가 엉뚱한 줄로 가는 것, 지시문이 다른 갈래에 붙는 것)가 가장 중요하다.
   - `tools/script-editor/src/vendor/game/scriptMd.ts`가 게임의 `src/core/scriptMd.ts`와 같은가.
   - 편집 앱에서 열고 저장만 했을 때 md 글자가 바뀌지 않는가(빈 줄 포함).
3. **보안·콘텐츠 규칙**
   - 저장소에 수위 있는 글·그림이 있으면 안 된다. 성인 장면 자리는 `"[성인 장면 더미 1단계]"` 같은 더미여야 한다.
   - 비밀 값(토큰, 키, 비공개 주소)이 없어야 한다. `data/config.json`의 `meta.contentBaseUrl`은 비어 있어야 한다.
   - 콘텐츠 팩 업데이트 경로(`manifest.json`, 팩 검사)에 위조·손상 팩이 들어올 틈.
   - 개발용 주소 매개변수(`?scene=`, `?script=`, `?run=`)가 공개 웹 빌드에서 잠금을 우회하는 문제(알려진 문제, 심각도 판단만).
4. **안드로이드**
   - 키보드(`adjustNothing`), 상단 바 숨김, 120Hz 화면 프레임 제한(`frameCap`). 뒤로 가기 버튼 처리 없음(알려진 문제).
5. **편집 앱의 데이터**
   - 기기 저장(IndexedDB), 버전 10개, 전체 백업·복원에서 대본을 잃을 수 있는 경우.
6. **코드 품질**
   - 아무것도 검사하지 않는 시험, 실행 순서나 시간에 따라 결과가 바뀌는 시험.
   - 규칙 코드(`src/core/`)에 화면 코드가 섞인 곳, 하드코딩된 조정 값.

## 7. 검수하지 않을 것

- 그림이 없어 생기는 모습: 단색 상자, 이름만 있는 컷인, 어두운 화면. 그림은 아직 안 넣었다.
- 이름 끝의 "(임시)": 정해지지 않은 기술 이름 표시다.
- 성인 콘텐츠가 없는 것: 의도다. 성인 콘텐츠는 저장소 밖 배포 서버로만 간다.
- 보류한 대본 `ch1-02-*.md`, `ch1-04-*.md`의 내용: 게임에 넣지 않은 초안이다(문법만은 4.2 검사 대상).
- 3절의 알려진 문제 목록에 있는 것. 적힌 것보다 심각하다고 판단할 때만 그 이유와 함께 다시 적는다.
- 글 맛, 세계관, 밸런스 취향. 숫자가 규칙을 깨는 경우(예: 이길 수 없는 전투)만 적는다.

## 8. 결과물 규격

파일 하나, 이름 `gpt-review-YYYY-MM-DD.md`, 한국어 Markdown.

```markdown
# FUNCH 교차 검수 결과 (검수 AI: ___, 기준 커밋: ___)

## 요약
- 한 줄 판정: (그대로 써도 됨 / 고칠 것 있음 / 크게 고칠 것 있음)
- 심각 n건, 중요 n건, 사소 n건

## 지적 목록
| ID | 심각도 | 영역 | 위치 | 무슨 일이 생기나 (플레이어 입장) | 왜 그런가 | 고치는 방향 | 확신 |
|---|---|---|---|---|---|---|---|
| G-01 | 심각 | 게임 | src/core/save.ts:63 | … | … | … | 확실 |
| E-01 | 중요 | 편집 앱 | tools/script-editor/src/core/parse.ts:120 | … | … | … | 추정 |

## 재현 방법
(지적마다: 입력 또는 조작 순서 → 기대한 결과 → 실제 결과. md 문제는 최소 md 본문을 그대로)

## 확인했고 문제없던 것
(검수 포인트별 한두 줄)

## 확인하지 못한 것
(실행 못 한 명령, 읽지 못한 파일, 이유)
```

- **심각도**: 심각 = 진행 불가, 저장 손실, 규칙 위반(성인 콘텐츠·비밀 값). 중요 = 틀린 동작, 조용히 잘못 읽히는 대본, 시험이 실제로 검사하지 않음. 사소 = 문구, 정리, 작은 개선.
- **위치**는 `파일:줄`. 줄 번호는 3절의 커밋 기준.
- **확신**: 실행이나 재현으로 확인했으면 "확실", 코드를 읽고 판단했으면 "추정".

## 9. 완료 기준

- 6절의 검수 포인트 1–6을 모두 거쳤고, 각각 "지적" 또는 "확인했고 문제없던 것"에 들어 있다.
- 모든 지적에 `파일:줄`과 재현 방법 또는 근거가 있다.
- 알려진 문제를 그대로 다시 적지 않았다.
- 보고서에 수위 있는 글이 없다.

## 10. 저장 위치 (Claude에게 돌려주는 법)

1. 보고서 파일을 이 프로젝트 스레드에 올린다. 또는 내용을 그대로 붙여 넣는다.
2. "04 검수 결과"라고 알린다.
3. Claude가 지적마다 실제로 맞는지 확인하고, 고칠 것과 이유를 정리해 보여 준 뒤 고친다.
4. 검수 AI에게 GitHub에 이슈·PR·댓글을 직접 올리게 하지 않는다. 저장소가 공개라 바로 남에게 보인다.

## 11. 바로 붙여넣을 요청문

```text
너는 처음 보는 코드베이스를 검수하는 시니어 게임 개발자다. 읽고 보고서만 쓴다. 코드를 고치거나 GitHub에 이슈·PR·댓글을 올리지 않는다.

저장소: https://github.com/harp1455/FUNCH (main 브랜치, 커밋 bdf2039 이후)
먼저 docs/handoff/04-gpt-code-review.md 를 끝까지 읽고 그 지침을 그대로 따른다. 특히 4절(범위와 먼저 읽을 문서), 6절(검수 포인트, 중요한 순서), 7절(검수하지 않을 것), 8절(결과물 규격)을 지킨다.

이미 알려진 문제는 PR #2 설명의 "Deferred items" 절들에 있다. 그것보다 심각하다고 판단할 때만 이유와 함께 다시 적어라.

가장 중요한 것:
1. 플레이어가 막히거나 저장을 잃는 경우
2. 대본 md가 오류 없이 조용히 잘못 읽히는 경우 (갈래가 엉뚱한 줄로 가는 것, 지시문이 다른 갈래에 붙는 것). 의심되면 최소 md 본문을 만들어 src/core/scriptMd.ts 의 동작을 따라가 보고, 재현 방법에 그 본문을 적어라
3. 저장소에 수위 있는 글·그림이나 비밀 값이 있는 경우

코드를 실행할 수 있으면 5절의 명령을 돌리고 결과를 적어라. 실행할 수 없으면 "확인하지 못한 것"에 적어라.

결과는 8절의 형식 그대로, 한국어 Markdown 파일 하나(gpt-review-YYYY-MM-DD.md)로 만들어라. 지적마다 파일:줄, 플레이어 입장에서 무슨 일이 생기는지, 재현 방법, 확신(확실/추정)을 꼭 넣어라. 지적이 없는 검수 포인트도 "확인했고 문제없던 것"에 한두 줄 적어라.
```
