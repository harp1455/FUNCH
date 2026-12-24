# 06 배포 서버 (Cloudflare R2)

게임 그림과 성인 팩은 GitHub에 올리지 않고 Cloudflare R2 버킷에서 플레이어에게 간다.
이 문서는 버킷에 무엇을 어디에 올리는지, 배포가 어떻게 이루어지는지, 게임이 언제 새 콘텐츠를 쓰는지 적는다.

## 1. 한눈에

1. **사용자**가 버킷의 `funch/upload/` 폴더에 그림(과 나중에 `pack.json`)을 올린다. Cloudflare 대시보드에서 직접 올린다.
2. **Claude**가 GitHub의 배포 작업(`.github/workflows/content.yml`)을 main에서 실행한다.
   - 작업은 `funch/upload/`을 복사해 배포본을 만들고 `funch/live/`에 올린다.
   - 사용자가 "배포해 줘"라고 하거나, 올렸다고 알리면 실행한다.
   - 대본은 **편집 앱**이 대본 서버(Worker)를 거쳐 `funch/upload/scripts/`에 쓰고, "수정 완료"·"모두 올리기" 때 이 배포 작업을 스스로 시작한다(7절).
3. **게임 앱**은 켜질 때와 켜 둔 동안 몇 분마다 `funch/live/manifest.json`을 확인한다. 새 배포본이면 뒤에서 받아 설치하고, 타이틀이나 홈 화면에서 **한 번 새로고침해 그 실행 안에서 바로** 보여 준다(5절).

## 2. 버킷 구조

```text
<버킷>/
  funch/
    upload/                  ← 사용자가 올리는 곳 (원본)
      art/<그림 키>.webp       예: art/ijun_default_neutral.webp
      pack.json              성인 팩 (있을 때만, 03 지침서 6절)
      seasons/<이벤트 id>.json 시즌 이벤트 하나 (있을 때만, 09 지침서). 배포 때 pack.json에 더해진다
      scripts/<이름>.md       대본 원본. 편집 앱이 대본 서버로 쓴다 (7절)
    live/                    ← 배포 작업이 만드는 곳 (손대지 않는다)
      manifest.json          파일 목록과 sha256. 마지막에 올라간다
      pack.json              upload의 pack.json, 없으면 빈 팩
      art/<sha 12자리>/<그림 키>.webp
```

- `funch/live/`는 배포 작업만 쓴다. 손으로 고치거나 지우면 게임이 받은 파일을 검사하다 새 배포본을 버린다.
- 그림은 내용이 바뀔 때만 바뀌는 경로(`art/<sha>/`)에 올라가서, 예전 그림이 캐시에서 잘못 나오는 일이 없다.
- 버킷의 다른 폴더(캐릭터 채팅용 에셋 등)는 배포 작업이 읽지도 고치지도 않는다.

## 3. 올리는 법 (사용자)

1. Cloudflare 대시보드 → **R2** → 버킷 → `funch` → `upload` → `art` 폴더로 들어간다. 없으면 만든다.
2. 그림 파일을 올린다. **파일 이름이 그림 키**다. 이름을 바꾸지 않는다.
   - 영문 소문자, 숫자, `_`만 쓴다. 확장자는 `.webp` 또는 `.png`(소문자).
   - 그림 키와 크기 규칙은 02 지침서와 `tools/art/characters.json`에 있다. 화면마다 바꿔 끼울 수 있는 자리의 키는 [02 지침서 4.9](02-character-art-nai.md)에 모았다. Claude가 맞춰 만든 파일(프로젝트 파일 `art/fitted/`)을 그대로 올리면 된다.
3. 같은 이름으로 다시 올리면 그 그림이 바뀐다. 지우면 다음 배포본에서 빠진다.
4. 성인 팩은 `funch/upload/pack.json`에 올린다. 형식과 검사는 03 지침서 6–7절. `id`는 `"adult"`로 둔다.
5. 시즌 이벤트는 `funch/upload/seasons/<이벤트 id>.json`에 올린다(폴더가 없으면 만든다). 만드는 법, 올리는 순서, 오류는 [09 지침서](09-season-events.md). 끝난 시즌의 파일도 지우지 않는다.
6. 다 올렸으면 Claude에게 "올렸어요"라고 알린다.

이름 규칙에 맞지 않는 파일과 `raw_`로 시작하는 파일(아직 규격에 맞추지 않은 원본)은 배포본에서 빠지고, 작업 기록에 "빠진 파일 N개"로만 나온다.

## 4. 배포 작업 (Claude)

```sh
# 배포
gh api -X POST repos/harp1455/FUNCH/actions/workflows/content.yml/dispatches -f ref=main
# 연결만 확인 (아무것도 배포하지 않음)
gh api -X POST repos/harp1455/FUNCH/actions/workflows/content.yml/dispatches -f ref=main -f 'inputs[check]=true'
```

작업 순서:

1. GitHub 비밀값 5개(`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_PUBLIC_URL`)가 있는지 본다.
2. **연결 확인:** `funch/live/`에 시험 파일을 올리고, 공개 주소로 읽어 보고, 지운다. `funch/upload/`, `funch/upload/art/`, `funch/live/`의 파일 수를 적는다.
3. `funch/upload/`을 복사해 `tools/content/publish.mjs`로 배포본을 만든다.
   - 버전은 `1.0.<작업 실행 번호>`. 실행할 때마다 커진다.
   - `seasons/*.json`을 이름 순서로 `pack.json`에 더한다(`src/core/uploadSeasons.ts`). 읽을 수 없거나 이미 있는 id를 또 쓰면 멈춘다. 그다음 md 대본을 넣는다.
   - `pack.json`은 게임이 실제로 켜질 때와 같은 검사(기본 팩과 합친 `validatePack`)를 통과해야 한다. 시즌 이벤트도 하나하나 검사한다(`events.ts eventProblems`). 통과하지 못하면 아무것도 올리지 않고 멈춘다. 이 검사들은 `src/core/publishCheck.ts`에 차례로 있고 먼저 틀린 단계에서 멈춘다. 맨 먼저 `pack.json`이 JSON인지 본다(아니면 `pack.json is not JSON` 한 줄). 기록은 공개라 검사가 스스로 쓴 문장만 찍고, JSON 해석기 같은 엔진의 오류 문장(파일 조각을 옮겨 적을 수 있음)은 찍지 않는다. 오류 문장은 09 지침서 9절.
4. 그림 → `pack.json` → `manifest.json` 순서로 올린다. 그림은 1년 캐시, 나머지 둘은 캐시하지 않는다.
5. 공개 주소에서 `manifest.json`을 다시 읽어 새 버전인지 확인한다. 요약에 그림 수와 버전을 적는다.

**작업 기록은 공개다.** 그래서 파일 수, HTTP 코드, 버전만 적는다. 파일 내용, 버킷의 파일 이름, 서버 주소는 적지 않는다.

## 5. 게임이 받는 법

- 서버 주소는 저장소에 없다. APK를 만들 때 `R2_PUBLIC_URL` 비밀값을 받아 `funch/live`를 붙인다(`data/config.json`의 `meta.contentPath`).
  - 주소는 빌드 파일 안에 뒤섞인 글자로 들어간다(`src/core/obscure.ts`). APK를 열어 "http"로 찾아도 나오지 않는다. 다만 열쇠도 앱 안에 있으니 **암호화는 아니다.** 작정하고 뜯으면 찾을 수 있다.
  - `meta.contentBaseUrl`을 채우면 그 주소가 먼저다. 시험 서버용이고, 평소에는 비워 둔다.
- 안드로이드 앱은 앱 안의 통신 기능(`AppUpdatePlugin.fetchBytes`)으로 받는다. 웹 브라우저의 다른 출처 제한(CORS)을 받지 않는다.
- 받은 파일은 크기와 sha256을 모두 확인한 뒤 설치하고, 목록(`manifest.json`)은 맨 마지막에 바꾼다. 하나라도 틀리면 새 배포본을 버리고 쓰던 것을 그대로 쓴다.
- **언제 확인하나:** 켜질 때 한 번, 켜 둔 동안 2분마다(`data/config.json`의 `contentCheckMs`), 그리고 다른 앱(예: 대본 편집 앱)에 갔다가 게임으로 돌아올 때(마지막 확인에서 30초 넘게 지났으면, `resumeCheckGapMs`). 그래서 게임을 켜 둔 채 새 배포본을 올려도 다시 켤 필요가 없다(`src/core/updateWatch.ts`).
  - 받기나 검사에 실패한 판은 한 실행에서 3번까지만 다시 받는다. 팩 검사에 실패한 판은 그 실행에서 다시 받지 않는다. 더 새 판이 올라오면 그 판은 처음부터 받는다.
- **새 콘텐츠는 받은 그 실행 안에서 보인다.** 받는 일은 게임 시작을 막지 않고 뒤에서 일어난다. 설치가 끝나면 게임이 알맞은 때에 한 번 새로고침한다(`src/core/contentApply.ts`, `src/scenes/contentWatch.ts`).
  - **언제:** 타이틀이나 홈(로비) 화면에 있고, 그 위에 아무 창도 열려 있지 않을 때. 전투, 토벌, 대사 진행 중에는 바꾸지 않고, 플레이어가 홈으로 돌아오면 그때 바꾼다.
  - **어떻게:** 저장을 먼저 끝까지 쓴 뒤 페이지(웹뷰)를 한 번 다시 불러온다. 다시 불러온 게임은 떠났던 화면(타이틀 또는 홈)으로 돌아오고, 화면 위쪽에 "새 콘텐츠를 적용했어요"가 3초 동안 뜬다. 저장 데이터는 그대로다.
  - **한 번만:** 다시 불러온 게임도 서버를 확인하지만, 이미 설치된 판이라 아무것도 받지 않는다. 같은 판으로 두 번 새로고침하지 않도록 그 실행 안에서 판 번호도 기억한다.
  - **안 하는 때:** 받기나 검사(크기, sha256, 팩 검사)에 실패하면 쓰던 배포본을 그대로 쓰고 새로고침하지 않는다. 저장이 잠겼거나(저장을 못 읽은 실행) 저장 쓰기가 실패하는 중이어도 새로고침하지 않는다. 그때 받은 판은 다음 실행부터 보인다.
- 시즌 이벤트의 열림·닫힘은 이 확인(과 앱 업데이트 확인) 응답의 HTTP `Date`로 맞춘 시계를 따른다. 기기 시계를 뒤로 돌려도 끝난 시즌이 다시 열리지 않는다(09 지침서 10절).
- 그림 키가 앱에 든 그림과 같으면 받은 그림이 이긴다. 받은 그림 중 검사에 실패한 것은 빠지고 경고만 남는다.
- 이야기에만 나오는 그림(`cg_…`, `data/backdrops.json`의 배경)은 게임이 켜질 때는 목록만 만들고, 그 이야기가 열릴 때 그 대본에 나오는 것만 읽어 화면에 올렸다가 끝나면 내린다(`src/ui/storyArt.ts`, `src/scenes/StoryScene.ts`). 2560×1440 한 장이 그래픽 메모리 약 15MB라, 장면이 늘어도 켜지는 시간과 메모리가 늘지 않게 하려는 것이다.
- **이 기능이 든 APK가 폰에 있어야 한다.** `R2_PUBLIC_URL` 없이 만든 APK(예전 빌드, 포크)는 서버가 없어서 받지 않는다. 새 APK를 폰에 올리는 일은 05 문서(요청할 때만 최신판 올리기)를 따른다.
- 웹판은 지금 서버에서 받지 않는다(주소가 빌드에 없음). 웹에서 받으려면 버킷에 CORS 설정이 필요하다.

## 6. 지키는 것

- 수위 있는 글과 그림은 GitHub에 절대 올리지 않는다. 비공개 저장소도 안 된다. R2에만 둔다(README 공통 규칙 1).
- 앱에 버킷 열쇠(R2 API 토큰)를 넣지 않는다. 앱은 공개 주소에서 읽기만 한다.
- R2 열쇠는 GitHub 비밀값에만 있다. Claude는 그 값을 읽을 수 없고, 저장소나 메모에 적지 않는다.
- 대본 서버(Worker)는 R2를 바인딩으로 쓰고 GitHub 토큰을 비밀값으로 가진다. 편집 앱에는 편집 열쇠만 있다.

## 7. 대본 (R2가 원본)

- 대본 원본은 `funch/upload/scripts/<이름>.md`(이름은 보통 첫 스크립트 ID). 편집 앱이 **대본 서버**(`tools/script-server`, Cloudflare Worker `funch-scripts`)를 거쳐 읽고 쓰고 지운다. 서버는 받은 판(etag) 위에만 쓰고, 목록에서 본 판만 지운다. 설계: `docs/superpowers/specs/2026-12-21-script-server-design.md`.
- 배포 작업은 그 md를 게임 해석기로 읽어 `pack.json`의 `scripts`에 넣는다(`src/core/uploadScripts.ts`, 같은 id면 md가 이김). 읽지 못하는 md가 있으면 배포가 멈추고, 로그에는 몇 번째 파일 몇째 줄인지만 찍힌다.
- 저장소의 `design/narrative/scripts/*.md`는 게임에 함께 묶이는 기본판이다. R2 대본이 같은 id를 덮는다. 처음 한 번, 보류가 아닌 저장소 대본을 R2로 옮겼다(`script-server.yml`의 `seed`). 그 뒤로 대본은 R2에서 고친다.
- 대본 서버 배포: `.github/workflows/script-server.yml` (main에서 `tools/script-server`가 바뀌면 자동). 비밀값 `CLOUDFLARE_API_TOKEN`, `SCRIPT_SERVER_TOKEN`(편집 열쇠), `SCRIPT_SERVER_GH_TOKEN`(FUNCH Actions 읽기·쓰기).
- 무료 요금제: Workers 하루 10만 요청(넘으면 오류 1027, 과금 없음, 오전 9시에 풀림), R2 쓰기 월 100만 회.

## 8. 아직 하지 않은 것

- **배포 목록 서명 (검수 P-03).** 지금은 HTTPS와 파일별 sha256만 믿는다. 버킷 열쇠가 새면 남이 배포본을 바꿀 수 있다. 서명 키 관리와 함께 정한다.
- **예전 그림 정리.** `funch/live/art/`에 예전 배포본의 그림이 남는다. 받는 중인 폰이 있을 수 있어 바로 지우지 않는다. 쌓이면 오래된 것을 지우는 단계를 더한다.
- **Claude가 직접 올리기.** 지금 작업 환경은 R2에 닿지 않는다. R2 주소만 열린 새 작업 환경과 Claude 전용 R2 열쇠가 있으면, 새 대화에서 Claude가 `funch/upload/`에 바로 올릴 수 있다.
