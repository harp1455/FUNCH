# 시즌 이벤트 · 랭킹 · 게시판 설계 (2026-12-23, 검토 반영판)

- 요청(송유일, 2026-12-23): "게임 내에 랭킹이나 작은 커뮤니티, 혹은 시즌별 이벤트(그 시즌에만 진행되는 스토리나 얻을수 있는 한정 캐릭터) 등을 구성해서 배포할수도 있는지 검토해주세요. 추가적인 금액발생이 없는 선에서 가능하다면 어떻게 구현할지 계획 후 실현에 들어가주세요."
- 결론: 셋 다 추가 비용 없이 된다. 시즌은 지금의 R2 콘텐츠 팩으로, 랭킹과 게시판은 Cloudflare Workers 무료 요금제의 새 Worker 하나(`funch-social`)와 그 안의 SQLite Durable Object 하나로 만든다.
- 초안을 보안·플랫폼 한도·게임 코드·플레이 경험과 법 네 관점에서 따로 검토했고(2026-12-23), 그 지적을 이 판에 반영했다. 주요 변경: 랭킹은 고정 육성치로, 도전권과 재현 검증 강화, 카운터는 메모리에, 신고 남용 방지, 임시조치 통지·이의 제기, 읽기도 기기 인증, 서버 주소는 R2의 작은 파일에서, 관리자 키는 편집 키에서 파생, 게시판은 하나에 말머리.
- 숫자(제한, 점수)는 모두 이름 붙은 상수나 데이터로 둔다.

## 0. 조사 요약 (2026-12-23)

| 항목 | 사실 | 설계에 미친 영향 |
|---|---|---|
| Workers Free | 계정 전체 하루 10만 요청(00:00 UTC = 한국 09:00 초기화), 요청당 CPU 10ms, 넘으면 오류 1027(요금 없음, HTML 응답) | `funch-scripts`와 한도를 나눈다(§1.3). 게임은 화면을 열 때만 부르고 결과를 잠깐 들고 있는다 |
| Durable Objects Free | SQLite 방식만. 하루 10만 요청, 행 읽기 500만·쓰기 10만(인덱스 갱신도 쓰기), 5GB, 하루 13,000 GB-s. 지금 토큰으로 배포 가능 | 저장소로 채택. D1은 토큰 권한 추가가 필요, KV는 하루 쓰기 1천 번이라 제외 |
| DO 대기 비용 | 2026-10-01 호환일부터 대기 중인 입출력이 있으면 15분까지 살아 있고 시간이 계산된다 | DO 안에서 기다리지 않는 fetch·타이머 금지. 팩 fetch에는 `AbortSignal.timeout` |
| DO 위치 | 처음 만든 곳에 고정된다 | `locationHint: 'apac'`로 처음부터 아시아에 만든다 |
| R2 | 무료 한도를 넘으면 요금(한도 없음) | 커뮤니티 서버는 R2에 쓰지 않는다. 배포 워크플로가 작은 파일 둘(`funch/social.json`, `funch/live/rules.json`)만 쓴다 |
| 국내 법(변호사 자문 아님) | 규모와 무관: 권리침해 요청 시 임시조치와 양쪽 통지·게시(망법 §44-2), 불법 글 인지 시 삭제(§44-7), 19세 표시(§42), 개인정보 처리방침과 국외 이전 고지(개인정보보호법 §30, §28-8). 경품은 게임법 §28 3호(실물·현금·상품권·환전 가능한 것). 가장 현실적인 위험은 만남·성매매 연락처 교환 | 글만, 연락처·만남 필터, 신고와 임시조치 절차, 처리 기록, 처리방침과 연락처(없으면 서버 닫힘), 랭킹 보상은 칭호만 |
| 일본·한국 게임 | 블루 아카이브(이벤트 배포 학생, 총력전 순위 구간·하루 도전 횟수), 니케(솔로 레이드 레벨 동기화, 상위 % 보상, 부정 기록 사후 검증), 우마무스메(서클, 최고 기록만 반영) | 이벤트 허브 + 순위 구간 + 하루 3회 + 고정 육성치 + 서버 재현 검증 + 짧은 글 게시판 |

## 1. 전체 구조

```
게임(APK) ──(R2 공개 주소, 읽기)──▶ funch/live/…(시즌 정의·대본·그림), funch/social.json(커뮤니티 서버 주소)
    │
    └──(HTTPS fetch, CORS)──▶ funch-social Worker ──▶ Durable Object "SocialHub"(SQLite 하나, apac)
                                   ▲        └──(읽기만, 메모리 보관)──▶ funch/live/rules.json(전투 데이터와 이벤트만, 대본 없음)
편집 앱(관리 탭) ──(관리 키)───────┘
```

### 1.1 서버 주소

- 게임은 부팅 때 콘텐츠 주소의 `funch/social.json`(`{ "url": "https://…", "v": 1 }`)을 읽어 커뮤니티 서버 주소를 안다. 배포 워크플로(`social-server.yml`)가 배포한 주소를 그 파일에 쓴다(작업 하나당 R2 쓰기 1번). 그래서 주소가 바뀌어도 APK를 다시 낼 필요가 없고, APK에는 Cloudflare 계정의 workers.dev 하위 이름이 들어가지 않는다.
- 읽지 못하면(오프라인, 파일 없음) 마지막으로 알던 주소(`funch.social`에 저장)를 쓰고, 그것도 없으면 랭킹·게시판 입구에 "준비 중"을 보인다. 개발용 덮어쓰기: `data/config.json` `meta.socialBaseUrl`.

### 1.2 관리자 키

- `ADMIN_TOKEN = HMAC-SHA256(SCRIPT_SERVER_TOKEN, "funch-social-admin-v1")`의 16진수. `social-server.yml`이 계산해 Worker 비밀값으로 넣고, 편집 앱도 이미 가진 편집 키로 WebCrypto로 같은 값을 계산한다. 사용자가 새로 넣을 값이 없고, `funch-social`은 대본을 고치고 배포하는 편집 키를 갖지 않는다. 바꾸려면 `v1`을 올린다.
- 편집 앱 관리 탭은 글을 React 텍스트로만 그린다(innerHTML 금지, 테스트로 지킨다).

### 1.3 요청 한도 보호 (사용자 결정 대기, 2026-12-23 카드)

- 계정의 하루 10만 요청을 `funch-scripts`와 나눠 쓴다. APK를 뜯은 누군가 요청을 퍼부으면 두 서버가 한국 시각 09:00까지 멈출 수 있다.
- 배포 워크플로는 GitHub 비밀값 `SOCIAL_HOST`(예: `funch-api.<사용자 도메인>`)가 있으면 그 주소를 Custom Domain으로 붙이고 workers.dev를 끈다. 사용자는 Cloudflare 화면에서 그 주소에 요청 제한 규칙 하나(IP당 10초에 40번 넘으면 10초 차단)를 만든다. 막힌 요청은 Worker를 부르지 않아 한도에 들어가지 않는다. 비밀값이 없으면 workers.dev로 둔다.
- 서버 안의 제한(§4.5)과 별개로, 게임은 `hello`를 실행당 한 번만 부르고 목록은 30초 동안 다시 부르지 않는다.

## 2. 시즌 이벤트

### 2.1 팩 데이터

`ContentPack`에 선택 컬렉션 `events?: Record<string, EventDef>`. 예전 APK는 모르는 최상위 키를 무시한다. `mergePacks`의 `COLLECTIONS`에 `events`를 더하고, 없는 팩은 빈 것으로 본다(`emptyPack`, 기본 팩, 테스트용 팩 포함).

```ts
type EventDef = {
  id: string;
  title: string;            // "겨울 지부 송년회"
  text?: string;            // 허브 제목 아래 한 줄
  opens: string;            // ISO 8601, 오프셋 필수: "2027-01-01T05:00:00+09:00"
  closes: string;           // opens보다 뒤
  art?: string;             // 허브 큰 그림 키(2560×1440 권장). 없으면 chars[0]의 기본 그림, 그것도 없으면 그려 둔 배경
  chars?: string[];         // 이 시즌의 주인공·한정 캐릭터 id
  rerunOf?: string;         // 복각이면 원래 이벤트 id(같은 장면을 다시 씀)
  nodes: EventNode[];
  rewards?: EventReward[];
  ranking?: { run: string; attempts: number; level: number; title?: string };
};
type EventNode = { id: string; type: 'scene' | 'run'; ref: string; requires: Condition[]; title?: string };
type EventReward = { id: string; text: string; requires: Condition[]; currency?: number; title?: string };
```

- 조건은 기존 `Condition`만 쓴다. 예전 APK가 모르는 조건 종류가 든 팩 전체를 거절하기 때문이다.
- 보상은 재화와 칭호만. 플래그를 주지 않는다(보상만 세우는 플래그는 예전 APK의 validatePack이 거절).
- **앞으로의 호환**: 새 APK는 모르는 노드 종류와 모르는 필드를 건너뛴다(경고만). 잘못된 이벤트 하나는 그 이벤트만 빼고(경고) 팩 전체는 받는다. 이벤트가 아닌 부분의 검사는 지금 그대로다.
- **한정 캐릭터**: `characters`에 넣고 `joins: [{ kind: 'flag', id: 'join_<id>' }]`, 그 플래그는 시즌 이야기 장면의 `onComplete.setFlags`가 세운다. 시즌이 끝나도 캐릭터 항목, 그림, 대사 풀은 팩에서 지우지 않는다.
- **시즌 성인 장면**: `requires`에 시즌 이야기가 세운 플래그를 넣는다. 기존 캐릭터의 시즌 장면은 `stage`를 정규 장면보다 높게(케어의 과열 진정이 정규 장면부터 고르도록).
- **복각**: 새 이벤트 id에 `rerunOf`와 같은 장면 ref를 쓴다. 이미 본 장면은 "다시 보기", 이미 받은 보상은 원래 이벤트의 받음 기록으로 막는다(`<rerunOf>:<rewardId>`도 받음으로 본다). 한정 캐릭터를 못 데려간 플레이어는 복각에서 데려간다.
- validatePack(새 APK) 이벤트 검사: id==키, `opens`/`closes`가 오프셋 있는 ISO 시각이고 opens<closes, 노드 ref가 있음, 노드 id 중복 없음, `art`가 그림 이름 규칙, `chars`가 캐릭터에 있음, 보상 currency 0 이상 정수, title 1~12자, `ranking.run`이 있고 그 토벌에 `par`가 있음, attempts 1~10 정수, level 1~levelMax 정수, 조건은 기존 규칙과 같이.

### 2.2 기간과 상태 (`src/core/events.ts`, 순수 함수, `now` 인자)

- `eventPhase(ev, now)`: `'soon'` · `'open'` · `'grace'`(끝나고 7일, 보상만 받을 수 있음) · `'closed'`.
- `eventList(pack, now)`: 열린 것(마감 빠른 순), 곧 열릴 것, 끝난 것(최근 순).
- `eventNodes(ev, pack, progress, now, stats)`: `chapterNodes`와 같은 `NodeView`. 열린 동안: 조건대로. 그 밖에는 본 장면만 "다시 보기"(open), 나머지는 잠김(조건 대신 "기간 한정").
- `rewardViews` / `claimReward(progress, ev, rewardId, now)` / `claimAll`: 받음 · 받을 수 있음(열림이나 grace, 조건 충족) · 잠김 · 기간 종료.
- 남은 시간 문구: `D-12`, 하루 미만 `13시간 남음`, 1시간 미만 `곧 종료`, grace `보상 받기 D-3`.
- 회상(갤러리): 끝난 이벤트의 노드인데 아직 못 본 성인 장면은 목록에서 뺀다. 열린 이벤트의 장면에는 "기간 한정" 표시.

### 2.3 저장

버전은 올리지 않는다(예전 빌드가 새 버전 저장을 손상으로 처리). `Progress`에 선택 필드, 없으면 빈 것:

- `eventClaims?: string[]` — `"<eventId>:<rewardId>"`.
- `titles?: string[]` — 얻은 칭호(보상, 랭킹 구간).
- `isProgress`는 있을 때만 문자열 배열인지 검사한다. `newProgress`에는 넣지 않는다(없는 것이 기본).

커뮤니티 신원은 저장과 따로 `funch.social` 키(`KeyValueStore`)에 둔다: `{ id, secret, nick, agreed, lastServerNow, url, muted: string[], pending?: PendingSubmit, rankRun?: SavedRankRun }`. 저장 초기화·손상 복구와 무관하게 남는다.

### 2.4 시간

- `GET /v1/hello`의 `now`로 기기 시계와의 차이를 잰다. `serverNow() = max(Date.now() + offset, lastServerNow)`; `lastServerNow`는 저장해 시계를 되돌려도 지난 시즌이 다시 열리지 않는다. 서버를 한 번도 못 만났으면 기기 시계.
- 이벤트 화면은 들어올 때와 1분마다 상태를 다시 계산한다.

### 2.5 화면

- **로비 위 띠**: 재화 왼쪽에 아이콘 판 둘 — 이벤트(열린 시즌이 있거나 받을 보상이 있으면 점), 커뮤니티(내 글에 새 댓글이 있으면 점). 이벤트 판은 늘 있어서 끝난 시즌의 이야기도 언제든 다시 볼 수 있다. 커뮤니티 판은 서버 주소가 없으면 "준비 중".
- **로비 배너**: 열린 시즌(없으면 grace 시즌)이 있으면 왼쪽 위 플레이어 이름판 아래 배너 카드(시즌 그림, 제목, D-12, 받을 보상 점). 캐릭터를 누르는 자리와 겹치지 않게 깊이와 입력 순서를 정하고 스크린샷으로 확인한다.
- **이벤트 허브(`Event` 장면)**: 왼쪽 큰 그림과 한정 캐릭터, 오른쪽에 제목·기간·남은 시간과 탭 셋: 이야기(노드 줄), 보상(받기, 모두 받기), 랭킹(내 순위 요약, "랭킹 보기", "도전 2/3"). 아래 CTA는 다음 할 일. 위쪽 "지난 이벤트"로 끝난 시즌을 고른다. 시즌이 하나도 없으면 "진행 중인 이벤트가 없어요" 빈 화면.
- 이야기 장면은 허브에서 열면 허브로 돌아온다(`StoryFrom`에 `'Event'`).

## 3. 랭킹

### 3.1 규칙

- 랭킹은 시즌에 딸린다(`ranking: { run, attempts, level }`).
- **고정 육성치**: 랭킹 토벌에서는 모든 캐릭터가 `level` 레벨, 강화 0, 장면 보너스 없음으로 싸운다(니케의 레벨 동기화처럼). 그래서 저장을 고쳐도 이득이 없고, 서버에 진행 정보를 보내지 않는다(어떤 장면을 봤는지 서버가 모른다). 고르는 것은 파티(합류한 동료 중 1~partyMax명)와 전투의 선택뿐이다.
- 랭킹 토벌은 경험치·재화·피로도를 주지 않는다(연습이나 시즌 토벌과 따로). 그래서 과열이 랭킹 도전을 막지 않는다. 파티 고르기는 과열과 무관하게 합류한 동료 전부.
- **하루 도전 횟수** `attempts`(보통 3), 한국 시각 05:00에 바뀐다. 도전권을 받을 때 쓴다.
- **점수**(`src/core/rankScore.ts`, 상수 `RANK_POINTS`): 이긴 토벌만. 기본 10,000 + 메달마다 3,000(무사 귀환 / 속전속결 / 총공세) + 기준 라운드(`par`)보다 빨리 끝낸 라운드 하나마다 500 + 끝났을 때 파티 남은 체력 비율 평균 × 2,000(반올림). 운보다 메달 쪽에 무게를 둔다. 최고 기록 하나만 남고, 동점이면 먼저 낸 기록이 앞.
- **순위 구간**: 확인된 기록 n개에서 상위 p의 마지막 순위 `max(1, ceil(n·p))`, p = 1% / 10% / 30%, 나머지는 참가. 화면에 "참가자 n명"을 함께 보인다. 시즌이 끝나는 순간의 컷과 구간을 서버가 고정해 두고(끝난 뒤 처음 요청 때 계산해 저장), 그 뒤의 지우기·되살리기는 다른 사람의 구간을 바꾸지 않는다.
- **칭호**: "<시즌 제목> 상위 10%"처럼. 서버가 `/v1/me`의 `newTitles`로 알려 주고 게임이 로비에서 "칭호를 얻었어요" 창을 띄운 뒤 저장한다.
- 보상은 칭호뿐이다. 법은 실물·현금·상품권·환전 가능한 것을 막지만, 칭호만 두는 것은 조작할 이유를 줄이기 위해서다.

### 3.2 조작 방지

토벌은 순수 TS(`src/core`)이고 무작위는 시드 하나에서만 나온다. 서버가 같은 시드·같은 입력으로 다시 돌려 점수를 직접 계산한다. 클라이언트가 보낸 점수는 비교용이다.

1. **토벌마다 자기 난수**: `RunSession`에 `seed`와 `rng = makeRng(seed)`. 토벌 안의 모든 규칙 호출(`startRun`, `startBattle`, `act`, `autoAct`, `onBattleEnd`, `rerollOffer`)이 이것을 쓴다. 연습·시즌 토벌의 시드는 `(ctx.rng() * 2 ** 32) >>> 0`, 랭킹 토벌은 서버가 준다. 이 변경으로 시드 고정 e2e(`loop.spec.ts`, `run.spec.ts`)와 `tools/ui-shots`의 결과가 바뀔 수 있으니 다시 확인하고 기준을 맞춘다.
2. **입력 기록** `RunSession.log: RunMove[]`:
   ```ts
   type RunMove =
     | { k: 'pick'; id: string } | { k: 'reroll' }
     | { k: 'auto' }                                     // 그 차례를 AUTO가 둠(아군·적)
     | { k: 'act'; skill: string; target: string | null } // 플레이어가 고른 행동(필살기 포함)
     | { k: 'block'; b: 'miss' | 'good' | 'perfect' }    // 적의 큰 공격을 막기로 맞음
     | { k: 'rally' };
   ```
   기록 자리: `BattleScene` 734(auto), 783(block), 1136(act), 1143(rally), `AugmentScene` 384(reroll)·405(pick). 이 목록으로 모든 상태 변화가 덮인다(필살기는 act, AUTO 중간 전환·무너짐 건너뛰기·passTurn·라운드 한도·전원 쓰러짐·포기는 상태로 정해짐).
3. **재현** `src/core/replay.ts` `replayRun(input, opts?)`:
   - 입력: `pack`, `tuning`, `runId`, `party`, `level`, `seed`, `log`. 진행 정보는 고정 육성치로 만든다(`fixedProgress(party, level, pack, tuning)`).
   - 화면과 같은 순서: `startRun` → pick이면 log의 pick/reroll → battle이면 `alliesFor`(비면 `onBattleEnd(lose)`) → `startBattle` → 끝날 때까지 log 적용 → `foughtBattle(rs, {}, tally)` → `onBattleEnd(…, hpAfterBattle, …, ultAfterBattle, …)` → `restBetween`.
   - log 적용: 아군 차례에 `auto` → `autoAct`, `act` → `act(s, q0, skill, target, …)`, `rally` → `rally`. 적 차례에 `auto` → `autoAct`, `block` → `act(s, q0, intentOf(s, q0).skill, enemyTarget(…), …, b)`(BattleScene 783과 같게). 적 차례에 act/rally, 아군 차례에 block이면 거절. 규칙 함수가 던지는 예외(쓸 수 없는 스킬·대상)는 거절 `illegal`.
   - 속도: 한 행동마다 상태 전체를 복제하므로 전투 기록이 길면 느려진다. 재현은 행동마다 새 기록에서 `battleTally`가 세는 항목만 따로 모으고 `s.log`를 비운다. log 길이가 `RANK_MAX_MOVES`(400)를 넘으면 재현 전에 거절한다. 라운드 한도까지 가는 전투의 재현 시간을 재는 테스트를 둔다.
   - `opts.stopAt`(log 수): 거기까지만 돌리고 `{ rs, rng }`를 돌려준다 → 랭킹 도전 이어하기(§3.4).
   - 출력: `status`, `tally`, `medals`, 남은 체력 비율, `rounds`, 쓴 log 수, 거절이면 이유 코드(`illegal`, `short`, `long`, `party`, `lost`).
4. **규칙 일치**: 재현은 게임과 서버가 같은 규칙 코드와 데이터를 쓸 때만 의미가 있다.
   - `rulesHash`: `tools/social/rules-hash.mjs`가 `src/core/replay.ts`에서 시작해 상대 import(JSON 포함)를 따라간 모든 파일과 `data/synergies.json`, `data/care_actions.json`, `data/base/*.json`, 그리고 `meta`를 뺀 `data/config.json`의 내용을 정렬해 SHA-256으로 묶는다. 게임에는 Vite define(`__FUNCH_RULES__`), Worker에는 생성 파일로 들어간다.
   - 서버는 live 팩 버전도 함께 본다. 게임은 설치된 팩 버전(없으면 `"base"`)을 보낸다. `"base"`면 서버도 기본 팩만으로 재현한다.
   - `start`가 `{ rules, content }`를 받아 서버와 다르면 도전권을 주지 않는다(`stale`, "업데이트 후 도전"). 도전권에는 발급 때 서버의 hash와 팩 버전을 적어 두고, 제출 때 서버 쪽이 그 사이 바뀌었을 때만 도전 횟수를 돌려준다(클라이언트가 보낸 값으로는 돌려받을 수 없다).
   - Worker는 **공개된 APK(game-latest)의 커밋**의 `src/core`와 `data`로 빌드한다. `latest.json`에 전체 `sha`를 더하고(지금 `commit`은 7자리), 배포 작업은 `git fetch --depth=1 origin <sha>` 후 `git checkout <sha> -- src/core data`, 그 상태로 `npm run check && npm test`를 통과해야 배포한다. 그 커밋에 `src/core/replay.ts`가 없으면 main 그대로. APK를 릴리스하면 `apk.yml`이 `social-server.yml`을 dispatch한다(`actions: write`).
5. **도전권**: `POST /v1/rank/:event/start { party, rules, content }` → `{ ticket, seed, left }`. ticket은 128비트 무작위, 발급한 기기만 제출 가능, 시즌 마감 전에 받은 것이면 마감 뒤 2시간까지 제출 가능, 그 밖에는 발급 2시간 뒤 만료. 제출은 ticket당 결과 하나: 같은 내용을 다시 보내면 저장된 결과를 돌려주고, 다른 내용이면 `ticket` 오류.
6. **제출**: `POST /v1/rank/submit { ticket, party, log, claim }`. 서버는 먼저 ticket을 `pending`으로 적고 재현한다. 재현이 끝나면 `ok`/`rejected`로 바꾼다. 다른 요청이 1분 넘은 `pending`을 보면 `unverified`로 바꿔 관리 탭에 올린다(재현이 서버를 죽여도 무한 반복하지 않게). 제출 시각 − 발급 시각이 `라운드 × RANK_MIN_SECONDS_PER_ROUND(1)`보다 짧으면 거절.
7. **재현 불일치**: 같은 규칙인데 재현이 클라이언트 주장과 다르면 우리 버그일 가능성이 크다. `rejected`(이유 `mismatch`)로 두되 도전 횟수를 돌려주고 관리 탭에 올린다. `illegal`·`short`는 돌려주지 않는다.
8. 알려진 한계(문서에 남긴다): 시드를 미리 아는 수정 클라이언트는 오프라인에서 최선의 수를 찾을 수 있고, 막기 판정은 기기가 보고한다. 점수를 메달 쪽에 두고, 보상을 칭호로만 두며, 관리 탭에서 기록을 지울 수 있게 한다.

### 3.3 화면

- **랭킹(`Ranking` 장면)**: 위에 시즌 이름·남은 시간·참가자 n명, 구간 컷(상위 1/10/30% 점수). 목록은 상위 50명(순위, 칭호, 닉네임, 파티 얼굴, 점수). 아래 내 줄 고정(순위, 구간, 최고 점수). CTA "도전 2/3" → 편성(랭킹 모드). 횟수를 다 쓰면 CTA를 끄고 "05:00 초기화". 끝난 시즌은 최종 순위와 "확정".
- **편성(랭킹 모드)**: "랭킹 도전 · Lv.30 고정 · 남은 2/3". 출격을 누를 때 도전권을 받는다. 서버에 못 닿으면 출격하지 않고 이유를 알린다.
- **결과 화면**: 랭킹 토벌이면 settle 전에 제출 내용(ticket, party, log)을 `funch.social.pending`에 먼저 쓴다. 이긴 뒤 "기록 확인 중" → "12,340점 · 12위 · 상위 10%"와 내역(기본, 메달, 빠른 라운드, 남은 체력). 네트워크·서버 오류면 "다시 보내기"(같은 ticket), `rejected`면 "기록 불인정(이유)", `stale`이면 "업데이트 후 다시 도전". 진 토벌은 점수 없이 "도전 횟수를 썼어요". 다시 토벌 버튼은 랭킹 화면으로 간다(새 도전권 필요).
- 앱이 닫혀 제출을 못 했으면 다음 실행 로비에서 `pending`을 다시 보낸다.

### 3.4 랭킹 도전 이어하기

- 랭킹 토벌 중 전투가 끝날 때마다, 그리고 증강을 고를 때마다 `{ ticket, event, seed, party, log }`를 `funch.social.rankRun`에 쓴다.
- 앱이 죽은 뒤 로비에서 "랭킹 도전 이어하기"를 고르면 `replayRun(…, { stopAt: log.length })`로 그 순간의 RunState와 난수 상태를 되살려 다음 화면(증강/허브/전투)부터 잇는다. 진행 중이던 전투는 처음부터 다시 한다(같은 난수 자리에서). ticket이 만료되면 지운다.

## 4. 게시판

### 4.1 모양

- 게시판 하나에 말머리 셋: 자유 · 공략 · 응원(응원 글은 합류한 동료 하나를 고르고 얼굴이 붙는다). 기본 보기는 전체, 말머리 칩으로 거른다. 작은 커뮤니티가 세 방으로 쪼개져 비어 보이지 않게.
- 글 1~120자(UTF-16), 댓글 1~80자. 글자만: 링크·사진·쪽지 없음. 줄바꿈은 공백으로.
- 좋아요(기기당 글마다 한 번, 다시 누르면 취소), 댓글(한 단계), 신고, 내 글·댓글 지우기, "이 사람 글 숨기기"(내 기기에서만).
- 맨 위에 관리자 공지 하나. 정렬: 최신(쪽 넘김), 인기(최근 7일 좋아요 순, 첫 쪽만, 60초 캐시).
- 빈 게시판: "첫 글을 남겨 보세요".

### 4.2 처음 쓸 때(가입)와 내 정보

- 처음 랭킹·게시판을 열면 한 번: 이용 규칙(금지: 음란 글, 실존 인물 성적 묘사, 미성년자로 보이는 인물의 성적 묘사(아청법), 만남·연락처, 혐오·비방, 권리침해 / 임시조치와 이의 제기 절차 / 제재 단계), 개인정보 처리방침(§4.6), "만 19세 이상이며 규칙에 동의합니다", 닉네임(2~10자). 닉네임 칸은 비워 둔다(이야기 속 이름과 다를 수 있게).
- 규칙 문구와 버전은 서버(`tools/social-server/src/rules.ts`)가 내려 준다. 버전이 바뀌면 다시 동의를 받고, 동의하지 않으면 읽기만 막힌 채 "동의 후 이용"으로 남는다.
- 19세 확인은 자기 신고다. 실제 성인 확인은 배포 사이트(성인인증 회원제)가 한다. 모든 읽기도 기기 인증을 요구한다.
- 닉네임: NFKC 뒤 `[가-힣A-Za-z0-9_]`만, 글 필터 통과, 캐릭터 이름과 운영·관리·GM·FUNCH 등 예약어 금지, 같은 키(소문자) 금지, 바꾸기는 하루 한 번, 버린 닉네임은 30일 묶음.
- 칭호: 서버가 준 것(랭킹 구간)이나 live 팩의 `events[*].rewards[*].title`에 있는 것만 고를 수 있다.
- **기기 옮기기**: 내 정보에서 "옮기기 코드 만들기" → 10분짜리 일회용 코드(8자). 새 기기에서 넣으면 같은 사람이 되고 비밀값이 바뀐다(옛 기기는 로그아웃).
- **내 정보 지우기**: 내 글·댓글·좋아요(수 감소)·신고·도전권·랭킹 기록·닉네임을 지운다. 검토 중인(숨긴) 내 글과 차단 기록(해시)은 처리 끝까지 남는다고 안내한다.
- **알림**: `/v1/me`가 `notices`(내 글 임시조치·복구·삭제, 내 신고 처리 결과, 제재)와 `unread`(내 글의 새 댓글 수)를 준다. 게임은 창으로 보여 주고 읽음 처리한다.

### 4.3 거르기 (`src/core/socialText.ts`, 게임과 서버가 같은 코드)

- 정규화: NFKC → 형식 문자(`\p{Cf}`)·한글 채움 문자(U+3164, U+FFA0, U+115F, U+1160)·공백 제거 → 소문자 → 한글 숫자(공일공, 영, 일…구)와 o/l→0/1 → "닷/쩜/dot" → `.`.
- 막는 것(이유 코드):
  - `contact`: 전화번호(구분자 `-./·_` 포함 9자리 이상, 010 꼴), 이메일, 메신저(카톡·까톡·카1톡·ㅋㅌ·카카오·오픈채팅·open.kakao·텔레·텔레그램·t.me·라인·위챗·디코·디스코드·인스타·트위터 아이디, `@영문아이디`).
  - `link`: URL·도메인(`.com .kr .net .me .io .xyz` 등).
  - `meet`: 만남 낱말은 **조합**으로만 — 만남/오프/번개/ㅂㄱ/ㅇㅍ와 지역·장소·시간·조건부 거래 낱말이 함께 있을 때, 섹파·ㅅㅍ·원나잇·ㅇㄴ·스폰·조건만남·조건 + 금액/만남, 키/몸무게/나이 세 숫자 꼴("180 75 28", "180/75/28"), 탑·바텀 + 지역.
  - `minor`: 중딩·고딩·초딩·미자·학생(나이·만남 낱말과 함께), 10~18살/세.
  - `abuse`: 욕설·혐오 표현 기본 목록.
- "조건", "페이즈", "스폰 지점", "오프닝", "학생 때" 같은 게임 낱말은 통과해야 한다. 기본 팩과 live 팩의 모든 글이 통과하는지 테스트한다.
- 서버만 가진 추가 목록(DO `meta`, 관리 탭에서 고침)으로 공개된 목록을 보완한다. 거절 이유는 코드로만 알려 준다.

### 4.4 신고, 임시조치, 이의 제기 (망법 §44-2 흐름)

- 신고 이유: 욕설·비방(`abuse`), 음란·불법(`illegal`), 만남·연락처(`contact`), 미성년자(`minor`), 도배·광고(`spam`), 권리침해(`rights`, 10~200자 소명 필수).
- **바로 숨김**: `rights`, `minor`, `contact` 신고가 가입 72시간 이상이고 뒤집힌 신고(관리자가 복구한 글을 신고한 것)가 2번 미만인 기기에서 왔을 때. 한 기기가 바로 숨길 수 있는 것은 하루 3번, 넘으면 대기열.
- **모아서 숨김**: 그 밖의 신고는 서로 다른 기기 3곳(가입 72시간 이상)이 신고하면 숨긴다. 72시간 안 된 기기의 신고는 대기열에만 오른다.
- 숨긴 글은 모두에게 "신고로 임시조치된 글 · M/D까지 검토"로 보인다(본문은 쓴 사람만). 쓴 사람과 신고한 사람에게 알림이 간다. 쓴 사람은 "이의 제기"(200자)를 보낼 수 있고 관리 대기열에 오른다.
- 임시조치는 30일. 그 안에 관리자가 복구 또는 삭제한다. 30일이 지나도 처리되지 않으면 지우지 않고 대기열 맨 위에 "기한 지남"으로 남긴다.
- 관리자가 복구하면 그 글을 신고한 기기에 뒤집힌 신고가 1 쌓인다.
- 제재 단계: 경고 알림 → 3일 → 30일 → 영구 차단. 관리자 처리는 모두 기록(90일).

### 4.5 제한 (상수 `LIMITS`)

카운터는 DO 메모리에 둔다(DO는 하나라 전역이고, 쫓겨나 사라져도 느슨한 제한이라 괜찮다). 쓰기 행 한도(하루 10만)를 아끼려고 저장하지 않는다. 저장하는 것은 도전 횟수(tickets)뿐.

| 항목 | 기본값 |
|---|---|
| 가입 | IP 묶음(IPv4 그대로, IPv6 /64)당 하루 10번(통신사 공용 IP 고려) |
| 새 기기(가입 24시간 안) | 글 하루 3개 |
| 글 | 60초에 1개, 하루 15개 |
| 댓글 | 20초에 1개, 하루 40개 |
| 좋아요 | 하루 200번 |
| 신고 | 하루 20번(바로 숨김은 3번) |
| 기기당 요청 | 하루 1,000번, IP 묶음당 하루 3,000번 |
| 요청 본문 | 32KB, 파싱 전에 자름 |

- IP는 날마다 새로 뽑는 무작위 소금(메모리에만)으로 해시해 메모리 카운터 키로만 쓴다. 저장하지 않는다.
- 서버 전체 안전장치: 그날 쓴 행(`cursor.rowsWritten` 합)이 8만을 넘으면 그날은 읽기 전용, 요청 수가 9만을 넘으면 새 글·제출을 막는다(편집 앱 몫을 남김).
- 정리: 한국 날짜가 바뀐 뒤 첫 요청 때 한 번(`meta.purgedDay`), `rowid` 순 50행씩 여러 번. 글 180일, 지운 글 30일, 도전권 2일, 처리 기록 90일, 신고 90일. 알람은 쓰지 않는다.

### 4.6 개인정보 처리방침(서버 문구, §28-8 항목 포함)

- 처리하는 것: 기기 id(무작위), 닉네임, 칭호, 글·댓글·좋아요·신고, 랭킹 기록(파티·점수·입력 기록). IP는 남용 방지에 메모리에서만 쓰고 저장하지 않는다.
- 목적, 보관 기간(§4.5), 지우는 방법(내 정보 지우기), 국외 이전: Cloudflare, Inc.(미국 회사, 저장 위치 아시아·태평양 지역), 이전 시점·방법(이용할 때 네트워크로), 항목, 목적, 기간, 거부 방법(게시판·랭킹을 쓰지 않으면 이전되지 않음, 게임은 그대로 이용 가능). 서버 백업 사본은 최대 30일 남는다.
- 개인정보 보호책임자 연락처: Worker 변수 `CONTACT`(GitHub 비밀값 `SOCIAL_CONTACT`). **없으면 서버는 `off` 모드로만 연다**(처리방침 없이 개인정보를 받지 않기 위해). 이벤트는 서버 없이도 된다.

### 4.7 화면

- **커뮤니티(`Board` 장면)**: 위 말머리 칩(전체·자유·공략·응원), 정렬, 공지 한 줄, 글 카드(닉네임·칭호·시간, 본문, 응원 얼굴, ♥, 댓글 수). CTA "글쓰기" → 입력 창. 카드 → 글 창(댓글, 댓글 입력, ♥, 신고, 이의 제기, 지우기, 이 사람 숨기기). 위쪽 "내 정보"와 "랭킹"(열린 시즌 랭킹으로) 판.
- **입력**: `TextField`에 여러 줄(`<textarea>` 3줄) 옵션과 "87/120" 글자 수. 화면 위쪽 40% 안. 필터에 걸리면 내용을 지우지 않고 이유를 한국어 문장으로.
- **상태 표**:

| 상황 | 보이는 것 |
|---|---|
| 서버 주소 없음 | 입구 "준비 중" |
| 오프라인·시간 초과 | 마지막으로 받은 목록(있으면) + "연결할 수 없어요 · 다시 시도" |
| 오류 1027 등 JSON이 아닌 응답 | "오늘 서버 사용량이 다 찼어요. 오전 9시에 다시 열려요" |
| `readonly` | 쓰기 버튼 끄고 "지금은 읽기만 할 수 있어요" |
| `off`(연락처 없음 포함) | "커뮤니티가 잠시 닫혀 있어요"(랭킹 포함) |
| 차단 | 이유·끝나는 날·문의 연락처 |
| 규칙 미동의 | 동의 창 다시 |
| 빈 게시판·빈 랭킹 | "첫 글을 남겨 보세요" / "아직 기록이 없어요 · 첫 도전" |

## 5. 서버 (`tools/social-server`)

### 5.1 구성

- `src/index.ts`: Worker 진입. CORS(허용 출처 `https://localhost`, `capacitor://localhost`, `http://localhost:*`, 편집 앱 `https://harp1455.github.io`), OPTIONS, 본문 32KB 제한, `/v1/*`를 `env.SOCIAL.get(env.SOCIAL.idFromName('main'), { locationHint: 'apac' })`로. `export { SocialHub }`.
- `src/hub.ts`: `SocialHub extends DurableObject`(`cloudflare:workers`). `ctx.storage.sql`을 `Sql` 인터페이스(`exec`, `one`, `all`, `tx(fn)` = `transactionSync`, `rowsWritten`)로 감싸 `src/app.ts`에 넘긴다.
- `src/app.ts`와 `src/routes/*.ts`: 순수 처리. `Sql`, `now`, `random`, `pack` 공급자만 받는다. 테스트는 `node:sqlite`로 진짜 SQL을 돌리고 `hub.ts`/`index.ts`는 import하지 않는다(`cloudflare:workers`가 Node에 없음).
- `src/rules.ts`: 이용 규칙·처리방침 문구와 버전, `CONTACT`.
- `src/pack.ts`: `CONTENT_ROOT/funch/live/rules.json` 읽기(AbortSignal 5초), 모듈 범위에서 만든 기본 전투 팩과 얕게 병합, 메모리 5분. `rules.json`이 없으면 랭킹만 닫힌다.
- `src/verify.ts`: `replayRun` + `rankScore`(코어를 import, wrangler/esbuild가 묶음). `content.ts`(→`baseScripts.ts`의 `import.meta.glob`)는 import하지 않는다.
- `wrangler.jsonc`: name `funch-social`, `"durable_objects":{"bindings":[{"name":"SOCIAL","class_name":"SocialHub"}]}`, `"migrations":[{"tag":"v1","new_sqlite_classes":["SocialHub"]}]`, compatibility_date 고정, observability 끔, preview_urls false. 클래스 이름은 바꾸지도 지우지도 않는다(지우면 데이터가 사라짐).

### 5.2 코어 쪽 준비

- `src/core/packMerge.ts`: `COLLECTIONS`(events 포함), `mergePacks`(content.ts에서 옮기고 다시 내보냄).
- `src/core/battlePack.ts`: `data/base/*.json`만으로 만든 팩(대본 없음). `loadBasePack`도 이것 위에 md 대본을 얹도록.
- `tools/content/publish.mjs`: 릴리스 파일과 별도로 `rules.json`(characters, skills, enemies, augments, runs, upgrades, events, id, version; 대본·장면 글 없음)을 만들고, `content.yml`이 `funch/live/rules.json`으로 올린다(manifest에는 넣지 않음, 게임은 받지 않음).

### 5.3 API (`/v1`, JSON, 응답마다 `now`)

인증: 기기 `Authorization: Device <id>.<secret>`(비밀값 128비트, 서버엔 SHA-256만), 관리자 `Authorization: Bearer <ADMIN_TOKEN>`(상수 시간 비교). `hello`, `register`, `move` 말고는 모두 인증 필요.

| 방법 | 경로 | 누가 | 하는 일 |
|---|---|---|---|
| GET | /v1/hello | 누구나 | `{ now, mode, rules: { version, text, privacy, contact }, notice }` |
| POST | /v1/register | 누구나 | `{ nick, agree, adult: true }` → `{ id, secret, nick }` |
| POST | /v1/move | 누구나 | `{ code }` → `{ id, secret, nick }`(코드 일회용, 비밀값 교체) |
| GET | /v1/me | 기기 | `{ nick, title, titles, newTitles, renameAt, ban?, notices, unread, agreed }` |
| POST | /v1/me | 기기 | `{ nick?, title?, agree?, seen? }` |
| POST | /v1/me/move | 기기 | `{ code, expires }` |
| DELETE | /v1/me | 기기 | 내 정보 지우기 |
| GET | /v1/posts?tag=&sort=new\|hot&before= | 기기 | `{ posts, next, notice }` 20개씩 |
| POST | /v1/posts | 기기 | `{ tag, text, char? }` |
| GET | /v1/posts/:id | 기기 | `{ post, replies }` |
| POST | /v1/posts/:id/replies | 기기 | `{ text }` |
| POST | /v1/posts/:id/like | 기기 | 토글 → `{ likes, liked }` |
| POST | /v1/:kind/:id/report | 기기 | `{ reason, text? }`(kind = posts·replies) |
| POST | /v1/:kind/:id/appeal | 기기(쓴 사람) | `{ text }` |
| DELETE | /v1/:kind/:id | 기기(내 것) | 지우기 |
| GET | /v1/rank/:event | 기기 | `{ board, top, me, total, cut, final, left }` |
| POST | /v1/rank/:event/start | 기기 | `{ party, rules, content }` → `{ ticket, seed, left }` |
| POST | /v1/rank/submit | 기기 | `{ ticket, party, log, claim }` → `{ status: 'ok', score, best, rank, tier, parts }` · `{ status: 'rejected' \| 'stale', reason, refunded }` |
| GET | /v1/admin/queue | 관리자 | 신고·숨김·이의 제기·`unverified` 기록 |
| GET | /v1/admin/posts?tag= | 관리자 | 최근 글(숨긴 것 포함) |
| POST | /v1/admin/items/:kind/:id | 관리자 | `{ action: 'hide' \| 'show' \| 'delete', note? }` |
| POST | /v1/admin/devices/:id | 관리자 | `{ action: 'warn' \| 'ban' \| 'unban', days? }` |
| GET | /v1/admin/rank/:event | 관리자 | 모든 기록(거절·미확인 포함) |
| POST | /v1/admin/rank/:event/:device | 관리자 | `{ action: 'remove' \| 'restore' }` |
| POST | /v1/admin/mode | 관리자 | `{ mode }` |
| POST | /v1/admin/notice | 관리자 | `{ text }`(빈 글이면 지움) |
| POST | /v1/admin/words | 관리자 | `{ words: { contact: [], meet: [], abuse: [] } }` 추가 목록 |
| GET | /v1/admin/stats | 관리자 | 오늘 요청·행 읽기/쓰기·글·제출 수 |

오류: `{ error: 'auth' | 'banned' | 'mode' | 'rate' | 'filter' | 'body' | 'missing' | 'closed' | 'attempts' | 'ticket' | 'stale' | 'nick' | 'nick-taken' | 'agree' | 'quota', reason? }`, HTTP 400/401/403/404/409/413/429/503.

### 5.4 표 (SQLite, `WITHOUT ROWID`는 합성 키 표)

- `devices(id PK, secret_hash, nick, nick_key UNIQUE, title, titles, created, renamed, agreed, ban_until, ban_level, struck, notices_seen)`
- `nick_hold(nick_key PK, until) WITHOUT ROWID`
- `posts(id PK, tag, device, nick, title, char, text, at, likes, replies, hidden, hidden_at, hide_until, deleted)` + 인덱스 `(at)`, `(tag, at)`
- `replies(id PK, post, device, nick, text, at, hidden, hidden_at, deleted)` + 인덱스 `(post, at)`
- `likes(post, device, PK(post, device)) WITHOUT ROWID`
- `reports(kind, item, device, reason, text, at, instant, PK(kind, item, device)) WITHOUT ROWID`
- `appeals(kind, item, text, at, PK(kind, item)) WITHOUT ROWID`
- `notices(id PK, device, kind, item, text, at)` + 인덱스 `(device)`
- `tickets(id PK, device, event, day, seed, rules, content, at, status, body_hash, result)` + 인덱스 `(device, event, day)`
- `scores(event, device, score, rounds, party, at, status, detail, PK(event, device)) WITHOUT ROWID` + 인덱스 `(event, score)`
- `finals(event PK, n, cut1, cut10, cut30, at)`
- `modlog(id PK, at, action, kind, item, note)`
- `meta(k PK, v) WITHOUT ROWID`(mode, notice, words, purgedDay)
- 메모리 캐시: 최신 첫 쪽(말머리별, 쓰기 때 버림), 인기 첫 쪽(60초), 이벤트별 확인된 점수 정렬 배열(제출·관리 때 갱신, COUNT 안 씀), 오늘 카운터.

### 5.5 배포 (`.github/workflows/social-server.yml`)

- PR·main push(경로 `tools/social-server/**`, `tools/social/**`, `src/core/**`, `data/**`, 워크플로)에서 테스트. main에서, 그리고 `apk.yml`의 dispatch로 배포.
- 배포: game-latest `latest.json`의 `sha`로 `src/core`·`data`를 맞춤(§3.2.4) → `rules-hash.mjs`로 생성 파일 → `npm run check && npm test` → `wrangler deploy` → 비밀값(`ADMIN_TOKEN` = HMAC 파생, `CONTENT_ROOT` = R2_PUBLIC_URL, `CONTACT` = SOCIAL_CONTACT) → `SOCIAL_HOST`가 있으면 Custom Domain과 workers_dev 끔 → 서버 주소를 `funch/social.json`으로 R2에 올림(aws cli, content.yml과 같은 방식).
- 로그는 공개: 주소를 가리고 HTTP 코드와 수만 찍는다. 확인: `/v1/hello` 200, 키 없는 `/v1/admin/stats` 401, 키 있는 것 200, `social.json` 공개 GET 200.

## 6. 편집 앱 관리 탭

- 설정의 "커뮤니티 서버" 칸: R2 `funch/social.json`을 읽을 수 없으므로(편집 앱엔 R2 주소가 없음) 대본 서버 주소의 `funch-scripts`를 `funch-social`로 바꾼 값을 기본으로 채우고 고칠 수 있게 한다. 관리 키는 편집 키에서 HMAC으로 계산한다(§1.2).
- `#/social` 화면: 대기열(신고·숨김·이의 제기·기한 지남·미확인 랭킹 기록, 이유와 수, 복구/삭제/쓴 기기 경고·차단), 최근 글, 랭킹(이벤트 고르기 → 기록, 지우기/되살리기), 공지, 모드, 추가 금칙어, 오늘 숫자.

## 7. 시즌 만드는 법

`docs/handoff/09-seasons-ranking-board.md`(한국어): pack.json 예시(이벤트, 한정 캐릭터, 이야기 장면, 토벌, 랭킹), 그림 키, 대본 md, 지켜야 할 것(시즌 뒤에도 캐릭터 항목 유지, 플래그는 이야기 장면이 세움, 성인 장면 조건과 stage, 시각은 +09:00, 랭킹 토벌에 par, 시즌 동안 랭킹 토벌 데이터 고정, 이벤트·플래그 id에 성인 표현 금지(공개 로그)), 올리는 순서(그림·대본 → pack.json → 콘텐츠 배포), 복각, 관리 방법, 무료 한도 숫자, 법 메모.

## 8. 테스트

- 단위(vitest): events(기간 경계, grace, 끝난 뒤 다시 보기, 보상·모두 받기·복각 받음), validatePack 이벤트 검사와 잘못된 이벤트만 빠지는 것, save 선택 필드, packMerge·battlePack이 지금 팩과 같음, replay(화면 순서와 같은 결과, 거절 이유마다, stopAt, 라운드 한도 전투 시간 예산), rankScore, socialText(우회 표기 걸러짐 / 게임 낱말과 모든 팩 글 통과), rules-hash 안정성.
- 같은 시드·입력이면 게임에서 끝낸 토벌과 `replayRun` 결과가 같다는 e2e.
- 서버(node:test + node:sqlite, core-loader): 가입·인증·제한·거르기·신고 흐름(바로 숨김 조건, 3신고, 뒤집힌 신고, 이의 제기, 알림)·좋아요·지우기·관리 동작·도전권(stale, 횟수, 만료, 마감)·제출(정상/조작/짧은 시간/중복/불일치 환불/pending→unverified)·모드·연락처 없으면 off·행 쓰기 안전장치.
- e2e(Playwright): `window.__funchSocial` 대역으로 커뮤니티·랭킹·이벤트 허브·가입 창·결과 제출·이어하기. 스크린샷 `tools/ui-shots`에 `14-event`, `15-ranking`, `16-board`, `17-join`, `18-result-rank`.

## 9. 사용자에게 남는 일

- 개인정보 보호책임자 연락처(이메일 등)를 GitHub 비밀값 `SOCIAL_CONTACT`로 넣기. 없으면 랭킹·게시판은 닫힌 채로 나간다.
- 서버 주소 방식 고르기(§1.3 카드). 내 도메인을 고르면 비밀값 `SOCIAL_HOST`와 Cloudflare 요청 제한 규칙 하나.
- 첫 시즌 기획(기간, 이야기, 한정 캐릭터 그림)은 콘텐츠라서 따로 정한다.
- 기능이 든 APK 릴리스(요청하실 때만).
