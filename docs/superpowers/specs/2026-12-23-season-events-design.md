# 시즌 이벤트 설계 (2026-12-23, 만든 그대로)

- 요청(사용자, 2026-12-23): "게임 내에 랭킹이나 작은 커뮤니티, 혹은 시즌별 이벤트(그 시즌에만 진행되는 스토리나 얻을수 있는 한정 캐릭터) 등을 구성해서 배포할수도 있는지 검토해주세요. 추가적인 금액발생이 없는 선에서 가능하다면 어떻게 구현할지 계획 후 실현에 들어가주세요."
- 범위 결정(사용자, 2026-12-23): "랭킹, 게시판 서버는 구현하지 않고 시즌이벤트 기능만 구현."
- 그래서 **시즌 이벤트만** 만들었다. 서버, 랭킹, 게시판, 새 Cloudflare 자원은 없다. 조사한 내용은 8절에 짧게 남긴다.
- 이 문서는 코드가 실제로 하는 일을 적는다. 기준: 브랜치 `events/b-fix`(검토 지적 1차 수정까지). 시즌을 만드는 사람의 안내는 [`docs/handoff/09-season-events.md`](../../handoff/09-season-events.md)에 있다.
- 예전 이름은 `2026-12-23-seasons-ranking-board-design.md`였다. 코드 주석은 이 문서를 "spec 2026-12-23-season-events §2.x"로 가리킨다(절 번호는 예전 판과 같다). "spec D4"~"spec D11"은 6절 표의 설계 번호다.

## 0. 비용

추가 비용은 없다. 시즌은 지금 쓰는 길로 나간다.

- 시즌 정의, 대본, 그림은 지금의 R2 콘텐츠 팩(`funch/upload/` → 배포 작업 → `funch/live/pack.json`과 그림)에 들어간다. 06 문서의 배포 작업(`.github/workflows/content.yml`)을 그대로 쓴다.
- 게임은 이미 하던 요청만 한다. 시각을 서버에서 따로 묻지 않고, 원래 하던 콘텐츠 확인(2분마다)과 앱 업데이트 확인의 HTTP `Date` 헤더를 읽는다(2.4).
- 새 Worker, Durable Object, D1, KV는 없다. R2 쓰기는 배포 한 번에 몇 번으로, 지금과 같다.

## 1. 전체 구조

```text
작성자 ─▶ R2 funch/upload/
            seasons/<이름>.json   시즌 하나를 파일 하나에 (팩의 일부)
            scripts/<id>.md       대본 (대본 편집 앱이 씀)
            art/<그림 키>.webp     시즌 그림, 한정 캐릭터 그림
            pack.json             (있으면) 성인 팩
        ─▶ 배포 작업 tools/content/publish.mjs
            seasons/*.json을 pack.json에 더함 (src/core/uploadSeasons.ts)
            md를 읽어 scripts에 넣음 (src/core/uploadScripts.ts)
            부팅 검사(packProblems) + 시즌 검사(eventProblems). 하나라도 틀리면 아무것도 올리지 않음
        ─▶ R2 funch/live/ (pack.json의 "events")
        ─▶ 게임: 기본 팩과 합치고, 잘못된 이벤트만 빼고(dropBadEvents) 씀
                 시간은 ctx.clock.now() (서버 Date로 맞춘 시계)
```

순수 규칙은 `src/core`에 있다: `events.ts`(기간, 노드, 보상, 검사), `eventViews.ts`(기간 문구, 점, 한정 캐릭터·장면, 지난 이벤트), `eventHub.ts`(허브의 줄·버튼·문구), `eventNotice.ts`(새 이벤트 알림), `titles.ts`(칭호), `clock.ts`(시계), `uploadSeasons.ts`(시즌 파일), `packMerge.ts`·`packCheck.ts`(합치기와 조건 검사). Phaser를 쓰지 않는다.

## 2. 시즌 이벤트

### 2.1 팩 데이터

`ContentPack.events?: Record<string, EventDef>`. 없으면 이벤트가 없는 것이다. 예전 APK는 모르는 최상위 키를 무시한다.

```ts
type EventDef = {
  id: string;            // events의 키와 같게
  title: string;         // "겨울 지부 송년회"
  text?: string;         // 허브 제목 아래 한 줄
  opens: string;         // ISO 8601, 오프셋 필수: "2027-01-01T05:00:00+09:00"
  closes: string;        // opens보다 뒤
  art?: string;          // 그림 키(소문자·숫자·_)
  chars?: string[];      // 이 시즌의 주인공·한정 캐릭터 id
  rerunOf?: string;      // 복각이면 원래 이벤트 id
  nodes: EventNode[];
  rewards?: EventReward[];
};
type EventNode = { id: string; type: 'scene' | 'run'; ref: string; requires: Condition[]; title?: string };
type EventReward = { id: string; text: string; requires: Condition[]; currency?: number; title?: string };
```

- **조건은 기존 `Condition` 다섯 가지만** 쓴다(`quest`, `stat`, `affection`, `flag`, `sceneSeen`). 예전 APK는 모르는 조건 종류가 든 팩 전체를 거절하기 때문이다.
- **보상은 재화와 칭호만** 준다. 플래그는 주지 않는다. 보상만 세우는 플래그는 예전 APK의 `validatePack`이 "어디서도 켜지 않는 플래그"로 거절한다.
- **노드**: 장면(`scene`)이나 토벌(`run`) 하나. 노드의 `requires`와 장면 자신의 `requires`를 모두 채워야 열린다. 이 빌드가 모르는 `type`의 노드는 건너뛴다(앞으로 나올 노드 종류를 위해서). 그래서 `type` 오타는 오류 없이 노드가 사라진다.
- **복각**: 새 이벤트 id에 `rerunOf: <원래 id>`, 같은 장면·토벌을 가리킨다. `rerunOf`는 원래 이벤트여야 하고 다른 복각을 가리키면 안 된다(받음 기록이 한 단계만 거슬러 올라가기 때문).
- **한정 캐릭터**: `characters`에 넣고 `joins`에 시즌만 채울 수 있는 조건을 둔다(보통 시즌 이야기 장면의 `onComplete.setFlags`가 세우는 플래그). 정확한 판정은 2.5.5.
- **시즌 파일** `seasons/<이름>.json`: 팩의 일부(`characters`, `skills`, `enemies`, `augments`, `runs`, `scenes`, `chapters`, `scripts`, `events`, `upgrades` 중 아무것이나)를 담은 JSON 하나. 배포 때 이름 순서로 `pack.json`에 더해진다(`withUploadSeasons`). 최상위 `id`, `version`은 무시한다.
  - `pack.json`이나 다른 시즌 파일에 이미 있는 id(업그레이드는 `stat`)를 또 쓰면 배포가 멈춘다. 시즌이 무언가를 모르게 덮는 일을 막는다. 기본 팩(`data/base`)의 id를 덮는 것은 막지 않는다(`pack.json`도 원래 덮을 수 있다).
  - JSON이 아니거나, 모르는 부분이 있거나, 부분의 모양이 틀리면 멈춘다.
  - 시즌 파일은 md 대본보다 먼저 합쳐진다. 그래서 md가 시즌 캐릭터를 화자로 쓸 수 있고, 같은 id면 md 대본이 시즌 파일의 대본을 이긴다.
  - 오류 문장은 공개 로그에 찍힌다. 파일은 정렬 순서의 번호로만, 항목은 부분과 id로만 말한다. 파일 이름, 글 내용, JSON 해석기의 문장은 찍지 않는다.

### 2.2 기간과 상태 (`events.ts`, 순수 함수, `now` 인자)

| 단계 | 언제 | 이야기 | 보상 |
|---|---|---|---|
| `soon` | `opens` 전 | 잠김 "이벤트가 열리면 볼 수 있어요"(토벌은 "…출격할 수 있어요") | 잠김 "이벤트가 열리면 받을 수 있어요" |
| `open` | `opens` 이상 `closes` 미만 | 조건대로 | 조건을 채우면 받기 |
| `grace` | `closes`부터 7일(`EVENT_GRACE_DAYS`) | 본 장면만 다시 보기, 마친 토벌은 완료(다시 토벌 없음), 나머지는 잠김 "기간이 끝나 볼 수 없어요"(토벌은 "…출격할 수 없어요") | 아직 받을 수 있음 |
| `closed` | 그 뒤 | grace와 같음 | 기간 종료 |

- 시각을 읽을 수 없는 이벤트는 `closed`로 본다(검사가 미리 막는다).
- `eventNodes`: 열린 동안은 장(chapter) 노드처럼 판단한다. 본 장면이나 퀘스트를 마친 토벌(`nodeDone`)은 `done`, 조건이 맞으면 `open`, 아니면 `locked`. 그 밖의 때는 본 장면이 `open`(다시 보기), 퀘스트를 마친 토벌이 `done`(진짜 조건 그대로, 출격 버튼 없음), 나머지는 `locked`이고 조건 자리에 단계와 종류에 맞는 한 줄(`EVENT_SHUT_TEXT`, 위 표). 줄마다 `playable`: 열린 동안은 잠기지 않은 노드, 그 밖에는 본 장면만. 토벌 노드가 `done`이 되려면 그 토벌에 `completesQuest`가 있어야 한다(없으면 검사가 거절한다).
- **시즌 장면·토벌**(`seasonContent`): 이벤트의 장면·토벌 노드가 가리키는 것과, 거기서 `next`로 이어지는 장면·토벌(장면의 `next: {scene}`·`{run}`, 토벌의 `next: {scene}`, 몇 단계든). 장(chapter) 노드에서 같은 식으로 닿는 것은 뺀다(이벤트가 보여 주는 정규 장면은 정규로 남는다). 저마다 자기를 가리키는 이벤트 id를 갖는다.
- **닫힌 시즌 것**(`seasonShut(pack, now)`): 자기를 가리키는 이벤트가 하나도 `open`이 아닌 시즌 장면·토벌(곧 열릴 때, grace, 끝난 뒤). 이것은 새로 시작하지 않는다. 회상 목록(안 본 것), 케어의 과열 진정(`care.ts bondScene`), 다음 결속 막대(`bond.ts nextBond`), 결과 화면의 다시 토벌, 편성 화면의 출격이 모두 이것을 뺀다. 닫히기 전에 시작한 것은 정상으로 끝난다(2.5.3).
- `eventList`: 열린 것은 마감 빠른 순, 곧 열릴 것은 시작 빠른 순, grace와 끝난 것은 최근에 끝난 순. `bannerEvent`: 마감이 가장 빠른 열린 이벤트, 없으면 가장 최근에 끝난 grace 이벤트.
- **받기**(`claimReward`, `claimAll`): 받을 수 있는(`ready`) 보상만. 재화를 더하고, 받음 기록 `"<이벤트 id>:<보상 id>"`를 `eventClaims`에 붙이고, 칭호를 `titles`에 붙인다(이미 있으면 그대로). 복각의 받음은 **원래 이벤트 id**로 적는다. 원래 이벤트와 모든 복각이 한 기록을 나눠서 같은 보상을 두 번 받지 못한다.
- **남은 시간**(`timeLeftText`, 날과 시간은 내림): 열림 `D-12`(하루 이상, 24~47시간은 `D-1`), `13시간 남음`, `곧 종료`(1시간 미만). 곧 열림 `시작 D-2`, `곧 시작`(하루 미만). grace는 받는 기한: `마감 D-3`, `마감 5시간 전`(하루 미만), `곧 마감`(1시간 미만). 단계 칩 "보상 기간" 옆에 서므로 "보상"을 다시 쓰지 않는다. 끝남 `종료`.
- **기간 문구**(`eventPeriodText(ev, year)`): 한국 시각(+9시간을 더해 계산, 기기 시간대와 무관), `1월 1일 05:00 ~ 1월 31일 23:59`. 화면은 `{ now }`를 넘겨, 지금(한국 시각)과 해가 다른 끝에만 `2027년 `을 붙인다(다음 해 이벤트, 지난해 이벤트). 지난 이벤트 창에서 제목과 기간이 똑같이 읽히는 두 줄(같은 날짜의 복각과 원래 이벤트)은 양 끝 모두에 연도를 붙인다.
- **검사**(`eventProblems`): id(키와 같음), title, text, 시각(오프셋 있는 ISO 8601, 실제 날짜, opens<closes), `art`(그림 이름 규칙, 그리고 이야기 그림이 아닐 것: `cg_`로 시작하거나 배경 목록 `data/backdrops.json`에 있는 키는 이야기만 불러와서 로비·허브·알림이 보이지 못한다, `core/storyPictures.ts`), `chars`(있는 캐릭터), `rerunOf`, 노드(id 중복 없음, ref가 있는 장면·토벌, 토벌은 `completesQuest`가 있을 것, 조건), 보상(id 중복 없음, text, currency는 0 이상 정수, title은 1~12자이고 빈칸만은 안 됨, 조건). 조건은 `validatePack`과 같은 검사기(`packCheck.ts conditionChecker`)를 쓴다. 문장은 `events.<id>.<필드>: <문제>`이고 id만 말한다.
- **부팅**(`boot.ts loadContent`): 합친 팩이 `validatePack`을 통과한 뒤 `dropBadEvents`가 문제 있는 이벤트만 빼고 경고한다. 이벤트 하나 때문에 팩 전체를 버리지 않는다. `validatePack` 자체는 이벤트를 보지 않는다.

### 2.3 저장

저장 버전(`PROGRESS_VERSION`)은 4 그대로다. 예전 빌드가 더 새 버전의 저장을 손상으로 처리하기 때문이다. `Progress`에 선택 필드 셋을 더했다. 없으면 빈 것이다. `newProgress`는 넣지 않는다.

| 필드 | 뜻 | 저장 검사(`save.ts`) |
|---|---|---|
| `eventClaims?: string[]` | 받은 보상 `"<eventId>:<rewardId>"` | 있으면 글 목록 |
| `titles?: string[]` | 얻은 칭호, 얻은 순서 | 있으면 글 목록 |
| `title?: string` | 이름판에 단 칭호 | 있으면 글. `titles`에 없으면 없는 것으로 본다(`shownTitle`) |

저장과 따로 두는 것(키-값 저장소, 새 게임이나 저장 복구와 무관하게 남음):

- `funch.clock`: 시계 상태 `{ offset, floor }`(2.4).
- `funch.events.seen`: 이 기기에서 알림을 띄운 이벤트 id 목록(2.5.7).

### 2.4 시간 (`clock.ts`, `platform/serverClock.ts`)

시즌의 열림과 닫힘은 기기 시계만 믿지 않는다.

- 안드로이드 앱이 이미 하는 요청(콘텐츠 `manifest.json` 확인, 그림·팩 받기, 앱 업데이트 `latest.json`)이 응답의 HTTP `Date`를 함께 돌려준다. Java 플러그인 `fetchText`·`fetchBytes`가 `date`(`HttpURLConnection.getDate()`, 없으면 0)를 더해 돌려주고, `appUpdater`와 `nativeFetchBytes`가 양수인 값만 시계에 알린다.
- 시계는 마지막 관측의 `offset = 서버 - 기기`와 `floor = 지금까지 본 가장 늦은 서버 시각`을 갖는다. `now() = max(기기 + offset, floor)`. 서버를 한 번도 못 봤으면 `max(기기, floor)`.
- 믿지 않는 서버 시각: 없음(0), 숫자가 아님, 2026-01-01 이전(`CLOCK_SANE_FROM`), 2100-01-01 이후(`CLOCK_SANE_UNTIL`). floor는 오르기만 하므로 터무니없는 미래 날짜 하나가 시즌을 영영 잠그지 않게 상한을 두었다.
- floor는 **서버 시각에서만** 온다. 기기를 먼 미래로 돌려도 floor는 오르지 않는다. 기기를 뒤로 돌려도 마지막으로 본 서버 시각 아래로 내려가지 않는다.
- `funch.clock`에 저장하는 때: 첫 관측, offset이 60초 넘게 바뀜(`clockSaveDriftMs`), floor가 10분 넘게 오름(`clockSaveFloorMs`). 쓰기는 한 번에 하나씩, 실패하면 경고만 한다. 저장된 값은 너그럽게 읽는다(못 읽으면 서버를 못 본 상태).
- 웹 빌드는 요청을 하지 않으므로 기기 시계를 쓰고 아무것도 저장하지 않는다.
- 화면은 `ctx.clock.now()`만 쓴다. `Date.now()`를 직접 쓰지 않는다.
- 시험 틈: `window.__funchNow`가 유한한 숫자를 돌려주면 그 시각으로 고정한다(`src/env.d.ts`, e2e가 `page.addInitScript`로 넣는다).

### 2.5 화면 (D4~D10)

스크린샷은 모두 `production/qa/evidence/`에 있다.

#### 2.5.1 로비 (D4)

- **이벤트 판**: 재화 왼쪽에 늘 있는 "이벤트" 판. 달력 선 아이콘(`ui/marks.ts` `calendar`)과 글자, 옅은 테두리(`Button` plate의 `mark`). 누르면 이벤트 허브. 점(`eventsWaiting`): 열린 이벤트에 아직 안 한 열린 노드나 받을 보상이 있거나, grace 이벤트에 받을 보상이 있을 때.
- **배너**: 이벤트가 열려 있거나 grace일 때 왼쪽 위 이름판 아래(x 72, y 96, 400×168)에 `bannerEvent`의 카드. 그림(이벤트 그림 → 기본 스탠딩이 있는 첫 캐릭터 → 공용실 장소에 그려 둔 인물. 캐릭터는 `eventFaces` 순서: `chars` 가운데 한정 캐릭터(2.5.5)가 먼저, 그다음 나머지, 각각 `chars` 순서), 단계 표시(진행 중 / 보상 기간), 남은 시간, 두 줄까지의 제목(빈칸이 없거나 한 낱말이 너무 길면 글자 사이에서 줄을 바꾼다, `fitText`의 `breakWords`), 화살표, 점. 누르면 그 이벤트의 허브.
- 로비 캐릭터를 누르는 자리는 배너를 비켜 둘로 나뉜다. 1920×1080, 2400×1080, 1920×1440에서 다른 조작과 겹치지 않는 것을 e2e가 확인한다.
- 단계와 점은 `eventRefreshMs`(60초)마다와 앱이 앞으로 돌아올 때 다시 계산한다.
- 스크린샷: `events-lobby-banner-1920x1080.png`, `events-lobby-banner-2400x1080.png`, `events-lobby-banner-1920x1440.png`, `events-lobby-banner-nospace.png`(빈칸 없는 20자 제목).

#### 2.5.2 이벤트 허브 (D5)

장면 키 `'Event'`(`src/scenes/EventScene.ts`). `src/scenes/keys.ts`, `src/startup.ts`의 `IMPLEMENTED_SCENES`, `src/main.ts`, `tests/integration/screens.ts`에 등록했다. 시작 데이터 `{ eventId?, tab?: 'story' | 'rewards' }`. `eventId`가 없으면 `bannerEvent`, 그것도 없으면 빈 화면.

- **왼쪽**: 큰 그림(이벤트 그림이 화면 왼쪽을 x 1220까지 덮고 오른쪽은 밤색으로 어두워짐, 없으면 캐릭터 스탠딩, 그것도 없으면 그려 둔 인물. 배너와 같은 `eventFaces` 순서로 한정 캐릭터가 먼저). 아래에 시즌 캐릭터 띠: 아직 시즌으로만 합류할 수 있는 동안 "기간 한정", 합류했으면 "합류".
- **오른쪽**: 단계 칩(곧 시작 / 진행 중 / 보상 기간 / 종료, 종료는 흐린 글자색 바탕에 어두운 글자)과 남은 시간, 두 줄까지의 제목(빈칸이 없으면 글자 사이에서 바꾸고, 그래도 넘치면 …), 한 줄 글, 한국 시각 기간(해가 다른 끝에만 연도).
- **탭 둘**: `이야기 n/m`, `보상 n/m`(끝낸 수/전체), 기다리는 것이 있으면 점.
  - 이야기 줄: 종류(이야기 / 회상 / 토벌), 제목, 둘째 줄(완료 / 안 본 장면은 "아직 보지 않았어요"·토벌은 "토벌 2판 · 판 사이 증강" / 아직 못 채운 첫 조건 / 기간 밖이면 2.2 표의 한 줄), 열린 동안 본 장면 말고는 "기간 한정". 버튼 보기 / 다시 보기 / 출격 / 다시 토벌. 다음에 할 줄(CTA가 가리키는 것과 같은 규칙, `isNextNode`)의 버튼은 주황 테두리로 켠다. 잠긴 줄은 자물쇠, 기간 뒤 마친 토벌은 버튼도 자물쇠도 없다.
  - 보상 줄(112px): 표시(재화 동전, 칭호만이면 메달), 보상 글, 주는 것(`+1,200 · 칭호 「눈길 개척자」`, 재화는 세 자리마다 쉼표; 받았으면 앞에 확인 표시, 받았거나 기간이 지났으면 흐리게), 잠긴 것만 셋째 줄에 기다리는 조건(곧 열림이면 "이벤트가 열리면 받을 수 있어요"). 버튼 받기(켜면 주황 테두리) / 받음 / 잠김 / 기간 종료. 받기·잠김 보상이 남아 있는 동안 탭 줄 오른쪽 끝(줄 버튼과 같은 오른쪽 선)에 모두 받기, 다 받았거나 기간이 끝나면 숨긴다.
  - 줄이 넘치면 끌거나 휠로 넘긴다(`ui/RowPager.ts`, 보이는 줄만 만든다). 넘칠 때는 오른쪽 스크롤 막대 자리(`RowPager.gutter`)만큼 줄을 좁혀 막대 밑에 아무것도 오지 않는다.
- **아래 CTA**(`hubCall`, 꺼진 문구는 `HUB_CALL_OFF`): 열린 동안 다음에 할 노드 "다음 — <제목>", 할 것이 없고 받을 보상이 있으면 "보상 받기"(보상 탭으로, 보상 탭에서는 받을 보상을 모두 받기: 「모두 받기」와 같음), 아니면 꺼진 채 열리기 전 "곧 시작해요", 열린 동안 잠긴 줄(이야기든 보상이든)이 남았으면 "조건을 채우면 열려요"(무슨 조건인지는 그 줄이 말한다), 이야기 줄을 다 마치고 보상도 다 받았을 때만 "모두 마쳤어요", 끝난 뒤 "기간이 끝났어요". 스크린샷: `events-hub-locked.png`(바깥 진행에 걸린 줄만 남은 열린 이벤트).
- **위 띠**: 뒤로(로비), "이벤트", **지난 이벤트**, 재화, 메뉴. 지난 이벤트 창(`hubListRows`)은 지금 보는 이벤트를 빼고(어느 단계든) 다른 열린 이벤트, grace, 끝난 이벤트를 차례로(각각 최근 순) 보이고, 줄마다 단계, 제목, "기간 · 이야기 n/m"(이야기 탭과 같은 셈, `storyCount`), 보기 버튼. 고르면 그 이벤트의 허브를 연다. 곧 열릴 이벤트는 넣지 않는다. 보일 줄이 없으면 지난 이벤트 판을 끈다.
- **끝난 이벤트**: 본 장면만 다시 보기, 보상은 기간 종료. grace 이벤트는 보상을 아직 받을 수 있다.
- **빈 화면**: 열린 것도 grace도 없고 고른 것도 없으면 "진행 중인 이벤트가 없어요"와 둘째 줄. 지난 이벤트가 있으면 "끝난 이벤트의 이야기는 지난 이벤트에서 다시 볼 수 있어요"와 CTA "지난 이벤트", 없으면 "새 이벤트가 열리면 여기서 알려 드려요"이고 CTA가 없다(위 띠의 지난 이벤트도 꺼짐). 곧 열릴 이벤트가 있으면 "다음 이벤트" 카드(제목, 기간, `시작 D-n`).
- **토스트**: 오른쪽 칸 가운데, CTA 바로 위에서 올라온다(정보 칸과 겹치지 않음, `ToastPlace`).
- **시간**: 들어올 때, `eventRefreshMs`마다, 앱이 앞으로 돌아올 때 다시 계산한다. 보여 주는 이벤트가 바뀌거나, 어느 이벤트든 단계가 바뀌거나, 한국 시각으로 해가 바뀌면(`hubSignature`) 그 자리에서 다시 짓는다. 허브는 보여 주는 이벤트 말고도 다른 이벤트의 단계에 기대는 것(지난 이벤트 판이 켜지는지, 빈 화면의 다음 이벤트 카드와 둘째 줄, 시즌 캐릭터 띠의 "기간 한정")을 보이고, 기간 문구의 연도는 지금의 해에 기대기 때문이다. 그 밖에는 남은 시간(보여 주는 이벤트의 것, 빈 화면이면 다음 이벤트 카드의 `시작 D-n` / `곧 시작`)만 고쳐 쓴다. 지난 이벤트 창이 떠 있으면 그 줄도 매번 다시 계산한다. 로비 배너는 자기 이벤트와 그 단계만 본다.
- 스크린샷: `events-hub-story.png`, `events-hub-rewards.png`, `events-hub-claimed-toast.png`, `events-hub-closed.png`, `events-hub-grace-hunt-done.png`, `events-past-list.png`, `events-empty.png`, `events-empty-before.png`, `events-hub-2400x1080.png`, `events-hub-nospace.png`, `events-hub-no-art.png`(그림이 없어 한정 캐릭터를 그린 인물), `events-empty-soon.png`(빈 화면을 연 채 다음 이벤트가 하루 안으로 다가와 `곧 시작`).

#### 2.5.3 돌아오는 길 (D6, `src/scenes/eventRoute.ts`)

- 허브에서 연 이야기는 허브로 돌아온다. `StoryFrom`에 `'Event'`가 더해졌고 `StoryData`, `PartyData`, `RunData`가 `from?: 'Event'`, `eventId?`를 받는다. 이어지는 장면(`next`)도 같은 길을 이어받는다. 이야기에서 토벌로 이어지면 그 길을 토벌로 넘긴다.
- 허브의 토벌 노드는 그 토벌의 편성 화면을 연다. 길은 토벌 세션의 `back`에 담긴다(`beginRun(scene, runId, back)`). 결과 화면의 주 버튼은 "이벤트로"(다음 이야기가 있으면 "이야기 계속", 그 이야기도 길을 이어받음). 다시 토벌과 편성으로도 길을 지킨다.
- 닫히기 전에 시작한 장면이나 토벌은 닫힌 뒤에도 정상으로 끝난다. 그 플래그, 본 기록, 퀘스트, 합류가 그대로 들어가고, 이어지는 장면(`next`)도 이어진다. 돌아온 허브는 바뀐 단계(예: 보상 기간)를 보이고, 방금 마친 토벌은 완료로 센다.
- 다만 닫힌 시즌 토벌(`seasonShut`)은 **새로** 시작하지 않는다. 결과 화면의 다시 토벌은 꺼지고 "이벤트 기간이 끝나 다시 토벌할 수 없어요"라고 적는다(결과를 열 때와 누를 때 모두 확인). 닫히기 전에 열어 둔 편성 화면의 출격은 누르는 순간 확인해 "기간 종료"로 꺼진다.
- 스크린샷: `events-result-hunt-after-close.png`.

#### 2.5.4 보상과 칭호 (D7, `titles.ts`)

- 받으면 재화와 칭호를 더하고 저장하고, 지갑 숫자가 올라가고 토스트가 `eventToastMs`(2.2초) 동안 뜬다: `+300`, `칭호 「눈길 개척자」를 얻었어요`. 조사(을/를)는 칭호 끝소리를 따른다(`objectParticle`, 끝이 한글도 숫자도 아니면 `을(를)`).
- 이름판에 단 칭호가 없던 사람이 처음 칭호를 얻으면 그 칭호가 저절로 이름판에 달린다(`titleAfterClaim`). 그 줄은 `칭호 「…」를 얻어 이름판에 달았어요`. 이미 단 칭호가 있으면 바꾸지 않는다.
- 로비 이름판(`src/scenes/namePlate.ts`)은 단 칭호를 금색 칩으로 보인다. 이름판을 누르면 칭호 고르기 창(`src/scenes/titlePicker.ts`): 미리보기 이름판, "칭호 없음", 얻은 칭호마다 출처("<이벤트 제목> 보상"), 지금 쓰는 줄에 "사용 중", 고른 줄에 확인 표시, "적용"(고른 것이 지금과 다를 때만 켜짐). 칭호가 없으면 안내 한 줄. 줄이 넘치면 지금 쓰는 칭호가 보이는 데까지 넘겨서 열고(`RowPager.reveal`), 줄은 스크롤 막대 자리만큼 좁힌다.
- `ctx.playerTitle`과 대본의 `{{title}}`(호칭 "담당관")은 바꾸지 않았다. 칭호와 다른 것이다.
- 스크린샷: `events-lobby-title-chip.png`, `events-lobby-title-chip-2400x1080.png`, `events-title-picker.png`, `events-title-picker-2400x1080.png`, `events-title-picker-empty.png`, `events-title-picker-many.png`(칭호 여섯).

#### 2.5.5 한정 캐릭터 (D8, `eventViews.ts`)

- **한정 캐릭터**는 어떤 이벤트의 `chars`에 있고, **시즌만 채울 수 있는 합류 조건**을 가진 캐릭터다. 시즌만 채울 수 있는 조건: 시즌 장면(`seasonContent`, `next`로 이어지는 것 포함)만 세우는 플래그(그 장면의 `onComplete`나 대본 선택지), 시즌 장면의 `sceneSeen`, 시즌 토벌만 마치는 퀘스트.
- 그가 들어 있는 이벤트 가운데 하나라도 soon / open / grace이면 `limited`: 아직 합류하지 않은 캐릭터를 보이는 목록에 "기간 한정"을 달고 앞에 세운다. 모두 끝나면 `hidden`: 그 목록에서 뺀다. 복각이 오면 다시 나타난다.
- 합류한 캐릭터는 언제나 그대로 보인다.
- 아직 합류하지 않은 캐릭터를 보이는 곳은 편성 화면의 보유 칸(`charactersToCome`: 한정 캐릭터가 먼저, 옅은 주황 테두리, "기간 한정" 알약, 이름)과 허브의 캐릭터 띠다. 대원 고르기, 로비 팀 칸, 케어, 회상 탭은 합류한 동료만 보여서 바꿀 것이 없었다.
- 스크린샷: `events-roster-limited.png`.

#### 2.5.6 회상 (D9)

- `galleryHidden`: 닫힌 시즌 장면(`seasonShut`: 곧 열릴 때, grace, 끝난 뒤, `next`로 이어지는 장면 포함) 가운데 아직 안 본 것은 회상 목록에서 뺀다. 열린 다른 이벤트(복각)도 그 장면으로 이어지면 남긴다. 장(chapter)에서도 닿는 정규 장면은 이벤트가 보여 줘도 남긴다. 본 장면은 언제나 남는다.
- `galleryVisible`이 회상 화면, 로비 회상 칸의 수, 결과 화면의 "새로 열린 회상" 모두에 쓰인다. 다음 결속 막대(`nextBond`)와 케어의 과열 진정(`bondScene`)도 닫힌 시즌 장면을 건너뛴다.
- 열렸거나 grace인 이벤트로 이어지는 시즌 장면에는 제목 뒤에 "기간 한정" 알약(`limitedScenes`). 이벤트가 보여 주는 정규 장면에는 달지 않는다.
- 스크린샷: `events-gallery-limited.png`.

#### 2.5.7 새 이벤트 알림 (D10)

- 이벤트가 열려 있고 이 기기에서 아직 알리지 않았으면 로비에서 한 번 창을 띄운다(`eventToAnnounce`: 마감이 가장 빠른, 알리지 않은 열린 이벤트). 그림 카드, 단계와 남은 시간, 제목, 한 줄 글, 기간, 닫기 / 보러 가기(그 이벤트의 허브).
- 띄우는 때(`contentWatch.ts announceEventWhenSafe`): 로비가 준비됐고 다른 창이 없고, 적용할 새 배포본도 기다리는 앱 업데이트도 없고, 콘텐츠 안내(`#content-note`)가 떠 있지 않고, 첫 이야기(오프닝)를 아직 볼 차례가 아닐 때. 새 배포본 적용과 앱 업데이트가 먼저다.
- 알린 id는 `funch.events.seen`에 두고 띄우는 순간 더한다. 저장과 따로라 새 게임에서도 다시 띄우지 않는다. 메뉴의 데이터 초기화(2026-12-28)만 이 목록까지 지운다.
- 스크린샷: `events-notice.png`.

## 3. 콘텐츠 배포와 검사

배포 작업은 06 문서 4절 그대로이고, `publish.mjs`가 다음을 더 한다. 단계는 `src/core/publishCheck.ts`의 `checkUpload`에 이 순서로 있고, 먼저 틀린 단계에서 멈춘다(그 단계의 머리줄과 처음 20개 문제).

0. `uploadPack`(`distribution.ts`): 올린 `pack.json`을 맨 먼저 한 번 읽는다. JSON이 아니면 시즌 파일·대본이 있든 없든 부팅 검사 머리줄 아래 `pack.json is not JSON` 한 줄(객체가 아니면 `pack.json is not a pack`)로 멈춘다.
1. `withUploadSeasons`: `seasons/*.json`을 이름 순서로 `pack.json`에 더한다(`pack.json`이 없으면 빈 팩에서 시작).
2. `withUploadScripts`: md 대본을 읽어 같은 id의 대본을 덮는다. 시즌 캐릭터도 화자로 알아본다.
3. `packProblems`: 기본 팩과 합친 팩이 `validatePack`을 통과하는지(게임 부팅과 같은 검사).
4. `dropBadEvents(mergePacks([base, pack])).warnings`가 비어 있어야 한다. 게임이 빼 버릴 이벤트가 있는 배포는 내보내지 않는다.

어느 단계든 틀리면 exit 1, 아무것도 올리지 않는다. 기록은 공개라 검사가 스스로 쓴 문장(`UploadError`와 문제 목록, 파일은 정렬 순서의 번호로, 항목은 id로)만 찍고, 엔진이 쓴 오류 문장은 찍지 않는다. JSON 해석기나 `TypeError`의 문장은 멈춘 곳의 바이트(대사 조각)를 그대로 옮길 수 있기 때문이다. 그런 오류는 종류만(`an unexpected TypeError (its message is not shown: the log is public)`), 팩 모양이 틀려 부팅 검사가 멈춘 줄은 `pack: malformed (a part of it has the wrong shape; …)`로 찍는다(게임 안의 경고는 지금처럼 엔진 문장까지 적는다). 성공 기록도 수와 id만 찍는다: `release 1.0.N: … pictures, K season files, M scripts from md, …, E season events, … KB`. 실수별 오류 문장은 09 지침서 9절에 있고, `tests/unit/content/seasonGuide.test.ts`가 그 표를 `checkUpload`에 대어 본다(5절 예를 줄마다 틀려 돌림). 앞 단계가 먼저 멈추므로, 장면이 조건으로 쓰는 퀘스트를 토벌에서 빼면 이벤트 검사의 `completes no quest`가 아니라 부팅 검사의 `unknown quest`가 먼저 찍힌다.

## 4. 호환

- **예전 APK**(예: 빌드 117): 이벤트가 든 팩도 받는다. 모르는 최상위 키 `events`를 무시하고, 새 조건 종류도 기존 컬렉션의 새 필수 필드도 없다. 시즌 캐릭터·장면·토벌 자체는 보통 항목이라 검사를 통과한다. 다만 허브가 없어 시즌 이야기를 할 수 없고, 시즌 회상이 잠긴 채 보이거나 한정 캐릭터가 빈 칸으로 보일 수 있다.
- **예전 저장**: 새 필드가 없으면 지금과 똑같이 돈다. 저장 버전은 그대로다.
- **이벤트 없는 팩**: `mergePacks`는 어느 팩에도 `events`가 없으면 결과에도 넣지 않는다. 지금과 똑같다.
- **내보내는 순서**: 새 APK를 먼저(05 문서, 요청할 때만), 그다음 시즌 콘텐츠. 앱 업데이트 창이 콘텐츠 새로고침 뒤에 뜨므로, 시즌을 열기 며칠 전에 APK를 내고, 시즌 파일은 `opens` 전에 올려 둔다.
- 서버 시각을 읽는 Java 변경(`AppUpdatePlugin.java`)은 이 환경에 안드로이드 SDK가 없어 APK 작업에서 처음 컴파일된다.

## 5. 테스트

- 단위(Vitest, `tests/unit/`): `events/events.test.ts`(단계 경계, grace, 끝난 뒤 다시 보기, 받기·모두 받기·복각 받음, 남은 시간, 회상 숨김, 검사), `events/eventViews.test.ts`(기간 문구, 점, 한정 캐릭터 규칙, 지난 이벤트), `events/eventHub.test.ts`(줄·버튼·CTA·토스트 문구, 다른 이벤트의 단계와 해 바뀜에 바뀌는 `hubSignature`), `events/eventNotice.test.ts`, `events/titles.test.ts`, `events/season.test.ts`(시즌 고정 팩), `clock/clock.test.ts`, `platform/serverClock.test.ts`, `platform/nativeFetch.test.ts`, `content/uploadSeasons.test.ts`, `content/publishCheck.test.ts`(배포 검사의 단계 순서와 머리줄), `content/seasonGuide.test.ts`(09 지침서 5절 예와 9.1 표를 배포 검사에 대어 봄), `content/packMerge.test.ts`, `content/packCheck.test.ts`, `content/basePack.test.ts`, `boot/bootEvents.test.ts`, `save/eventFields.test.ts`, `scenes/eventRoute.test.ts`, `scenes/uiShots.test.ts`(화면 비교 스크린샷 도구가 `Event`까지 모든 화면을 찍음), `ui/eventArt.test.ts`(한정 캐릭터가 먼저). 시간은 모두 넣어 주고(`now`), 기기 시계를 읽지 않는다.
- 고정 팩: `tests/unit/fixtures/season/pack.json`(이벤트 `winter`, 한정 캐릭터 민호, 이야기 둘, 더미 회상 하나, 토벌 하나). 수위 없는 말만 쓴다.
- e2e(Playwright, `tests/integration/events.spec.ts`, 태그 `@events`): 배너 위치(세 화면비), 점, 허브 진입과 돌아오기, 이야기·토벌 왕복, 포기 후 다시 토벌, 받기와 모두 받기(토스트 위치), 빈 화면과 끝난 이벤트, 단계가 화면에서 바뀜(앱 복귀, 안드로이드 `resume`, 허브 타이머만으로), 허브를 연 채 다른 이벤트가 열리거나 보상 기간에 들어감(지난 이벤트 판과 창), 빈 화면 다음 이벤트 카드의 남은 시간, 그림 없는 이벤트의 한정 캐릭터 얼굴, 알림 한 번과 기다리는 조건, 20자 제목(빈칸 있음·없음), 닫히기 전에 시작한 이야기, 장면→장면·토벌→장면으로 이어져도 허브로 돌아옴, 닫힌 뒤 이긴 토벌이 완료로 남고 다시 토벌·출격이 꺼짐, grace 허브의 지난 이벤트, 칭호 칩과 고르기(넘치는 목록), 한정 캐릭터 칸, 회상 태그와 숨김. `tests/integration/clock.spec.ts`(태그 `@flow`): 시험 틈이 시계를 고정하고 움직임, 틈 없이 웹은 기기 시계. e2e는 고정 팩 사본의 없는 적 `slime`을 `snowman`으로 바꿔 쓴다.
- 실행: `npx vitest run`, `npm run test:e2e`(전체) 또는 `npm run build:single && npx playwright test --grep @events`.
- 화면 비교용 스크린샷(`tools/ui-shots/shots.mjs`, docs/handoff/07): 기본 묶음에 `events`가 들어 있어 이벤트 없는 허브, 새 이벤트 알림, 로비 배너·칭호 칩, 칭호 고르기, 허브의 두 탭, 지난 이벤트 창을 늘 같은 프레임으로 찍는다(`--only events`). 고정 팩을 e2e와 같은 방법으로 깔고(`slime`→`snowman`, 이벤트 그림은 도시 그림으로 대신) `window.__funchNow`로 시계를 고정한다.

## 6. 설계 번호(D1~D11)와 만들면서 바뀐 점

| 번호 | 내용 | 이 문서 |
|---|---|---|
| D1 | 시즌만. 랭킹·게시판·서버 흔적 걷어 냄(`EventDef.ranking`, `rules.json`, `battlePack.ts`, Worker 묶음 검사) | 0, 8 |
| D2 | 데이터와 `seasons/*.json` | 2.1, 3 |
| D3 | 서버 Date 시계 | 2.4 |
| D4 | 로비 판·배너 | 2.5.1 |
| D5 | 허브 `'Event'` | 2.5.2 |
| D6 | 돌아오는 길 | 2.5.3 |
| D7 | 보상과 칭호 | 2.5.4 |
| D8 | 한정 캐릭터 | 2.5.5 |
| D9 | 회상 | 2.5.6 |
| D10 | 새 이벤트 알림 | 2.5.7 |
| D11 | 글은 한국어, 간격·한도는 `data/config.json`, 모양은 `data/theme.json` | 전체 |

만들면서 바뀐 점:

- **D8**: "chars에 있고 대원에 없으면 한정"으로 하면, 시즌에 나오는 정규 동료(장이 데려오는 사람)가 시즌 뒤에 숨겨진다. 그래서 "시즌만 채울 수 있는 합류 조건"을 더했다(2.5.5).
- **D3**: 서버 시각 상한 `CLOCK_SANE_UNTIL`(2100-01-01)을 더했다.
- **D4**: 이벤트 판은 달력 선 아이콘과 글자다(아이콘 킷에 이벤트 아이콘이 없어 선 아이콘을 더했다).
- **D4**: 그림이 없을 때 설계는 "첫 한정 캐릭터의 기본 스탠딩, 없으면 그린 판"이다. 만든 것은 한정 캐릭터를 먼저 보고, 스탠딩이 있는 한정 캐릭터가 없으면 이벤트가 내세운 다른 캐릭터(정규 동료)의 스탠딩, 그것도 없으면 그 순서의 첫 캐릭터를 그린 인물이다(`eventFaces`). 정규 동료만 나오는 이벤트도 빈 판 대신 얼굴이 보이게 하려는 것이다. 한정 여부는 진행과 상관없이 정해서, 합류한 뒤에도 같은 얼굴이다. 로비 배너, 허브, 알림이 같은 규칙을 쓴다.
- **D5**: 탭은 둘(랭킹 탭 없음). 지난 이벤트 창에 다른 열린 이벤트도 넣었다. grace를 끝난 것보다 먼저 둔다. 지금 보는 이벤트는 넣지 않는다.
- **D6**: 다시 토벌은 원래 허용이었지만, 닫힌 시즌 토벌은 다시 토벌과 출격을 끈다(닫힌 뒤 보상·재화를 계속 버는 길을 막음). 닫히기 전에 시작한 토벌만 정상으로 끝난다.
- **D7**: 토스트의 조사를 끝소리로 고른다(을/를). 첫 칭호를 이름판에 저절로 단다. `칭호 없음`을 일부러 고른 사람도 다음 첫 칭호가 달린다(구분하려면 새 저장 필드가 필요해 넣지 않았다).
- **D10**: 첫 이야기(오프닝)를 볼 차례인 동안도 알림을 미룬다.
- **D11**: config에 `eventRefreshMs`(60000), `eventToastMs`(2200), `clockSaveDriftMs`(60000), `clockSaveFloorMs`(600000)를 더했다.
- `eventProblems`, `dropBadEvents`, `LoadContentOptions`의 `tuning` 인자가 없어졌다(랭킹 검사에만 쓰였다).
- 시즌 파일의 최상위 `id`, `version`은 무시한다. 기본 팩 항목을 덮는 것은 허용한다. 같은 id면 md 대본이 시즌 파일의 대본을 이긴다.

## 7. 알려진 한계와 남은 일

- 노드 `type` 오타와 기본 팩 id를 덮는 시즌 항목은 오류 없이 지나간다(09에 적었다).
- 시계의 offset은 요청이 끝난 때를 쓰므로 큰 파일을 받을 때 몇 초 틀릴 수 있다. 다음 확인(2분)에 바로잡힌다. 서버를 다시 보기 전, 오프라인에서 기기 시계를 앞으로 돌리면 그동안은 앞당겨진 시각으로 본다.
- 회상의 숨김·태그와 편성 칸은 화면을 열 때 계산한다. 그 화면을 연 채로 단계가 바뀌면 다시 열어야 바뀐다(편성 화면의 출격만은 누를 때 다시 확인한다). 로비와 허브는 스스로 다시 계산한다.
- 닫히기 전에 시작한 장면에서 `next`로 이어지는 시즌 장면·토벌은 닫힌 뒤에도 이어진다(D6, 시작한 것은 끝까지).
- 곧 열릴(soon) 이벤트도 한정 표시를 켠다. 복각을 일찍 올리면 원래 시즌과 복각 사이 내내 한정 캐릭터가 편성 칸에 남는다(09 지침서는 복각을 열기 며칠 전에 올리라고 적었다).
- 편성 칸에 한정 캐릭터의 이름을 보인다. 다른 합류 전 칸은 이름이 없다. 숨기려면 이름 줄만 빼면 된다.
- 로비 회상 칸은 전처럼 합류 전 캐릭터의 장면도 센다. 시즌 장면 중 숨긴 것만 뺀다.
- 고정 팩 `tests/unit/fixtures/season/pack.json`은 기본 팩에 없는 적 `slime`을 쓴다. 기본 팩 위에 그대로 설치하면 검사에 걸린다.
- 고친 문제(2026-12-24): 예전에는 `pack.json`이 깨진 JSON이면 JSON 해석기의 문장이, 팩 모양이 틀리면 `pack: malformed (…)` 안의 엔진 문장이 공개 로그에 찍혀 파일 조각이 섞일 수 있었다. 이제 3절대로 검사가 쓴 문장만 찍는다(`tests/unit/content/publishCheck.test.ts`가 로그에 파일 글이 없는지 본다).

## 8. 조사했지만 만들지 않은 것: 랭킹·게시판

랭킹과 작은 게시판도 비용 없이 만들 수 있는지 2026-12-23에 조사했다. Cloudflare Workers 무료 요금제는 계정 전체 하루 10만 요청과 요청당 CPU 10ms까지이고(넘으면 요금 없이 오류 1027, 한국 시각 오전 9시에 풀림), SQLite Durable Object 무료는 하루 행 읽기 500만·쓰기 10만, 5GB까지다. 대본 서버 `funch-scripts`와 한도를 나눠 써야 하고, R2는 무료 한도를 넘으면 요금이 붙는다. 국내 법(변호사 자문 아님)으로는 게시판이 규모와 상관없이 권리침해 신고 때 임시조치(정보통신망법 §44-2), 불법 글을 안 뒤 삭제(§44-7), 청소년 유해 표시(§42), 개인정보 처리방침과 국외 이전 고지(개인정보보호법 §30, §28-8)를 지켜야 하고, 랭킹 보상은 현금·상품권처럼 바꿀 수 있는 것이면 게임산업법 §28 3호에 걸린다. 만들었다면 신고 처리, 연락처, 처리방침 같은 운영 일과 요청 한도 보호가 함께 필요했다. 사용자 결정으로 만들지 않았다. 다시 검토하려면 git 기록의 이 문서 예전 판(`2026-12-23-seasons-ranking-board-design.md`)을 본다.
