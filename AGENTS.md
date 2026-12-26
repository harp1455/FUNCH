# AGENTS.md

이 저장소에서 일하는 AI 코딩 도구(Codex 등)를 위한 규칙이다. `CLAUDE.md`와 `.claude/`는 Claude Code 전용이니 따르지 않아도 된다.

## 무엇인가

FUNCH는 성인용 현대 판타지 수집형 RPG와 비주얼 노벨이다. Phaser 4 + TypeScript + Vite로 만들고 Capacitor로 안드로이드 APK를 낸다. 사용자는 한국어를 쓴다. 답, PR, 문서는 한국어로 쓴다.

| 폴더 | 내용 |
|---|---|
| `src/core/` | 순수 규칙(전투, 성장, 저장, 대본). 화면 코드가 없다 |
| `src/scenes/`, `src/ui/` | 화면과 UI 부품 |
| `data/theme.json`, `data/config.json` | 보이는 값(색, 글꼴, 크기, 움직임)과 조정 값 |
| `data/base/`, `design/narrative/scripts/` | 콘텐츠와 대본(사용자의 것) |
| `tests/unit/`(Vitest), `tests/integration/`(Playwright) | 테스트 |
| `docs/handoff/` | 맡길 일의 지침서 |

**UI나 연출을 고치는 일이면 먼저 [`docs/handoff/07-gpt-ui.md`](docs/handoff/07-gpt-ui.md)를 끝까지 읽는다.**

**대본, 틀, 대사, 케어·과열·결속 같은 시스템을 고치는 일이면 먼저 [`design/world-rules.md`](design/world-rules.md)를 읽는다.** 세계관 규칙(히트, 과열, 진정, 담당관, 포지션)은 이 문서가 기준이고, 옛 초안과 어긋나면 이 문서가 맞다.
[`design/game-structure.md`](design/game-structure.md)는 모든 시스템을 모은 요약이라 코드, `data/`, 새 설계서보다 늦을 수 있다. 숫자는 `data/`가 맞고, 시스템을 바꾸면 이 문서도 고친다.

## 명령

```sh
npm ci
npm run dev                       # 브라우저에서 보기. ?scene=Battle&run=ch1_mujin&seed=1 로 바로 전투
npx tsc --noEmit
npx vitest run
npm run build:single              # 화면 테스트와 스크린샷 도구가 여는 빌드
npx playwright test --trace off   # 화면 테스트
node tools/ui-shots/shots.mjs before   # 모든 화면과 전투 순간을 .scratch/ui-shots/before/ 에 찍기
```

## 절대 하지 않는 것

- 저장소는 **공개**다. 성적으로 노골적인 글과 그림, 캐릭터 그림(`assets/characters/`), 캐릭터 그림이 보이는 스크린샷, 서명 키, 비밀 값, 배포 서버 주소를 커밋하거나 PR·이슈에 올리지 않는다. 단 하나의 예외는 앱 아이콘이다: 사용자가 2026-12-26에 아이콘에는 캐릭터 그림을 써도 된다고 정했으므로, `tools/icon/src/`의 아이콘 층과 거기서 그린 Android 아이콘 PNG에는 수위 없는 캐릭터 그림이 들어갈 수 있다(`docs/handoff/10-app-icon.md`).
- 릴리스(`apk` 워크플로를 손으로 실행)와 콘텐츠 배포(`content` 워크플로)는 사용자가 직접 요청할 때만 한다.
- `main`에 바로 푸시하거나 강제 푸시하지 않는다.
- 테스트를 지우거나 건너뛰어 통과시키지 않는다.
- 저장 형식(`src/core/save.ts`, `src/core/progress.ts`)을 바꾸지 않는다. 기존 사용자의 저장이 깨진다.

## 일하는 순서

1. 최신 `main`에서 `gpt/<주제>` 브랜치를 만든다.
2. 고치고, 타입 검사와 규칙 테스트, 화면 테스트를 통과시킨다. GitHub의 자동 검사는 규칙 테스트와 APK 빌드만 돌리므로 화면 테스트는 직접 돌린다.
3. PR을 열고 `debug-apk` 검사가 초록색이면 **Squash and merge**로 병합한다. 병합은 묻지 않아도 된다. 병합 권한이 없으면 PR 주소를 사용자에게 준다.
4. 커밋 제목은 `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`로 시작한다.

## 코드 규칙

- 공개 함수와 타입에는 짧은 설명 주석을 단다. 새 값은 코드에 박지 않고 `data/theme.json`이나 `data/config.json`에 둔다.
- `src/core/`에는 Phaser나 브라우저 코드를 넣지 않는다.
- 새 파일을 `assets/`에 넣으면 `assets/provenance.yaml`에 출처와 라이선스를 적는다.
- 글자 수는 UTF-16 기준(`string.length`)으로 센다.
