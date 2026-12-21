# docs/handoff — 이관 지침서

Claude가 혼자 하기 어려운 일을 정리한 지침서 모음이다. 그림 생성과 성인 장면 글 변환이 여기에 든다.
사용자는 이 지침서를 보고 다른 AI(ChatGPT, Gemini, NovelAI)에 맡기거나 직접 처리한 뒤 결과를 Claude에게 돌려준다(사양서 §10-2).

모든 지침서는 같은 순서로 쓰여 있다: **목적 / 어떤 AI에 맡기면 좋은지 / 입력 / 결과물 규격 / 완료 기준 / 저장 위치 / 바로 붙여넣을 요청문.**

## 지침서 목록

| 파일 | 무엇을 만드나 | 주로 쓰는 AI | 결과가 가는 곳 |
|---|---|---|---|
| [01-ui-art-kit.md](01-ui-art-kit.md) | UI 아트 킷 63장: 프레임·판, 버튼, 선 아이콘, 증강 문장. 로고는 선택 | Gemini 앱(나노 바나나 3) 주력, ChatGPT 앱 비교. 아이콘은 SVG도 가능 | `assets/ui/` |
| [02-character-art-nai.md](02-character-art-nai.md) | 캐릭터 스탠딩·표정 차분·전투·초상, 비주얼노벨 CG·배경. 캐릭터 5명 설정 메모 표 | NovelAI. 태그는 Claude의 `nai-prompt-tags` 스킬 | 수위 없음: `assets/characters/`, `assets/cg/`, `assets/bg/` / 수위 있음: 저장소 밖 |
| [03-content-pack-format.md](03-content-pack-format.md) | 대본 JSON(`ScriptLine[]`), 장면 정의(`SceneDef`), 성인 팩(`pack.json` + `manifest.json`), 배포 서버에 올리기 | 사용자 직접. 수위 없는 대본은 GPT·Gemini | 수위 없음: `data/base/`(Claude가 넣음) / 성인 팩: 배포 서버 |
| [04-gpt-code-review.md](04-gpt-code-review.md) | 게임과 대본 편집 앱의 교차 검수 보고서(버그, 대본 md, 보안·콘텐츠 규칙) | ChatGPT(GitHub 연결 또는 ZIP), Gemini도 가능 | 스레드에 보고서 파일 → Claude가 확인 후 수정 |
| [04-review-2026-12-21-game.md](04-review-2026-12-21-game.md) | 04 검수 결과(2026-12-21, 1차·2차) 게임 쪽 지적별 판정과 조치, 전투 끊김 확인 방법 | (기록) | — |
| [05-app-update.md](05-app-update.md) | 앱(APK) 자동 업데이트: 최신판 올리기(요청할 때만), 첫 설치, 저장소 비공개 전환 시 옮길 것 | (운영 기록) | GitHub 릴리스 `game-latest` |
| [06-distribution.md](06-distribution.md) | 배포 서버(Cloudflare R2): 그림·성인 팩을 올리는 폴더, 배포 작업, 게임이 받아 바로 보여 주는 때 | 사용자 직접(대시보드에 올리기), Claude(배포 실행) | R2 버킷 `funch/upload/` → `funch/live/` |

## Claude가 언제 어떤 지침서를 부탁하나

| 때 | 지침서 |
|---|---|
| UI 방향 문서(`docs/ui/ui-direction.md`)가 승인되고 UI 부품(Task 11)이 코드 도형으로 자리 잡아, 그림으로 바꿀 차례일 때 | 01 |
| 캐릭터 설정이 정해졌을 때(세계관 스레드). 새 캐릭터, 복장, 표정, CG가 필요할 때 | 02 |
| 스토리나 성인 장면 대본을 쓸 때. 성인 팩을 서버에 올릴 때 | 03 |
| 큰 작업이 병합된 뒤, 다른 AI의 눈으로 코드를 한 번 더 볼 때 | 04 |

Claude는 부탁할 때 지침서 번호와 절을 함께 말한다. 예: "01 지침서 7.2로 `ui_frame_panel_normal` 부탁합니다."

## 공통 규칙

### 1. 수위 있는 글·그림은 저장소에 절대 넣지 않는다

GitHub 이용약관은 노골적인 성인 콘텐츠 게시를 금지한다(사양서 §10). 이관 작업에도 똑같이 적용된다(§10-2).

- **저장소에 넣어도 되는 것**: 성적으로 노골적이지 않은 글과 그림. 성기, 성행위, 성적 체액 묘사가 없어야 한다. **애매하면 저장소 밖에 둔다.**
- **수위 있는 결과물**: 프로젝트 폴더 **바깥**의 작업 폴더(예: `D:\FUNCH-adult\`, `~/FUNCH-adult/`)에 둔다. 성인 팩으로 묶어 배포 서버(Cloudflare R2)의 `funch/upload/`에 올린다. 팩 형식은 03 지침서 6–7절, 올리는 곳과 배포는 06 문서에 있다.
- 프로젝트 폴더 안이라면 `.gitignore`된 폴더에도 두지 않는다. 실수로 커밋될 수 있다.
- **수위 있는 결과물은 Claude에게 보내지 않는다.** 구조 검사가 필요하면 대사를 가린 사본을 보낸다(03 지침서 7.3).
- 저장소의 성인 장면 자리는 `"[성인 장면 더미 1단계]"` 같은 더미 문구로 채워 둔다.

### 2. 결과물이 가는 곳

| 결과물 | 수위 | 가는 곳 |
|---|---|---|
| UI 아트 | 없음 | `assets/ui/` |
| 캐릭터 스탠딩·표정·전투·초상 | 없음 | `assets/characters/` |
| 스토리 CG, 배경 | 없음 | `assets/cg/`, `assets/bg/` |
| 스토리 대본, 장면 정의 | 없음 | `data/base/scripts.json`, `data/base/scenes.json` (Claude가 넣는다) |
| 성인 장면 CG, 성인 대본 | 있음 | 저장소 밖 작업 폴더 → 성인 팩 → 배포 서버(06) |

### 3. Claude에게 돌려주는 법

1. 스레드에 파일을 올린다. 또는 프로젝트 폴더의 `.scratch/handoff-in/<ui|characters|scripts>/`에 넣는다(`.scratch/`는 git에 올라가지 않는다). 그리고 "01 결과 넣었어"처럼 지침서 번호와 함께 알린다.
2. Claude가 규격을 검사하고(크기, 알파, 9-slice 여백, 파일명, JSON 검사) 보정한다. PNG 메타데이터를 지우고, `assets/provenance.yaml`에 `origin: ai`로 기록한 뒤 제자리로 옮긴다.
3. AI가 준 원본 파일은 커밋하지 않는다. 커밋은 사용자가 지시할 때만 한다.

### 4. AI 기능은 자주 바뀐다

지침서의 AI 기능 설명은 **2026-12-19**에 공개 자료로 확인한 내용이고, 출처를 달아 두었다. "확인 필요" 표시는 확인하지 못한 부분이다. 써 보고 결과가 지침과 다르면 Claude에게 알려 준다. 지침서를 고친다.

### 5. 유료 외부 서비스는 필요 없다

구독 중인 ChatGPT, Gemini, NovelAI와 무료 도구, Claude의 후처리로 끝낼 수 있게 썼다.
