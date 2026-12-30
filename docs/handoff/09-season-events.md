# 09 · 시즌 이벤트 만들기 (시즌 파일 · 대본 · 그림 · 배포)

- 작성일: 2026-12-23
- 기준 코드: `src/core/events.ts`(기간, 노드, 보상, 검사), `src/core/eventViews.ts`(기간 문구, 한정 캐릭터, 회상), `src/core/uploadSeasons.ts`(시즌 파일), `tools/content/publish.mjs`(배포 검사), `src/scenes/EventScene.ts`(이벤트 화면)
- 설계: [`docs/superpowers/specs/2026-12-23-season-events-design.md`](../superpowers/specs/2026-12-23-season-events-design.md)
- 이 문서의 예시는 모두 수위가 없다. 성인 장면 자리에는 `[성인 장면 더미 1단계]` 같은 자리표시만 쓴다.

---

## 1. 목적

시즌 이벤트 하나를 만들어 플레이어에게 내보내는 방법이다. 사용자와, 나중에 시즌을 쓸 Claude 세션이 같이 본다.

**이 게임의 시즌 이벤트**는 정해진 기간에만 열리는 이야기 묶음이다.

- 기간 동안 **이야기 장면**, **토벌**, **결속 장면(성인 장면)** 을 차례로 연다. 장(chapter)과 비슷하지만 기간이 있다.
- **보상**은 재화와 **칭호**다. 칭호는 로비 이름판에 달 수 있다. 끝나고 7일 동안은 보상만 더 받을 수 있다.
- **한정 캐릭터**는 시즌 이야기로만 합류하는 동료다. 시즌 동안 "기간 한정"으로 보이고, 놓치면 시즌이 끝난 뒤 목록에서 사라진다. 합류한 동료는 계속 남는다.
- **복각**: 같은 이야기를 나중에 다시 열 수 있다. 이미 받은 보상은 다시 받지 못한다.
- 서버도 비용도 없다. 시즌은 지금의 콘텐츠 배포(06 문서)로 나간다.

## 2. 누가 무엇을 하나

| 일 | 누가 |
|---|---|
| 기간, 주제, 한정 캐릭터, 이야기 흐름 정하기 | 사용자 |
| 시즌 파일(`seasons/<id>.json`) 쓰기, 검사 | Claude(18절 요청문). 사용자가 직접 써도 된다 |
| 수위 없는 대본 | 대본 편집 앱. Claude나 GPT·Gemini가 초안을 써도 된다 |
| 성인 장면 대본 | 사용자가 대본 편집 앱으로(저장소에 넣지 않는다, README 공통 규칙 1) |
| 그림(시즌 그림, 한정 캐릭터, CG) | 사용자가 NovelAI로. 규격은 6절과 02 지침서. Claude가 맞춰 준다 |
| R2에 올리기 | 사용자(Cloudflare 대시보드) |
| 배포 | Claude가 배포 작업 실행(06 문서 4절). 편집 앱의 "수정 완료"도 배포를 시작한다 |

## 3. 입력 (먼저 정할 것)

- **이벤트 id**: 영문 소문자, 숫자, `_`. 예: `spring_2027`. 한 번 열면 바꾸지 않는다.
- **기간**: 시작과 끝 시각(한국 시각, 10절).
- **제목**(12자 안팎)과 한 줄 소개(24자 이하).
- **흐름**: 이야기 몇 편, 토벌 몇 번, 결속 장면 몇 편, 순서와 여는 조건.
- **보상**: 무엇을 하면 무엇을 주나(재화, 칭호).
- **한정 캐릭터**(있으면): id, 이름, 능력치, 스킬, 어느 장면에서 합류하나.
- **id는 모두 수위 없는 말로 짓는다.** 이벤트·장면·플래그·퀘스트 id는 공개 배포 기록과 오류 문장에 찍힌다. 지금 기본 팩의 캐릭터 id는 `taeho` `ijun` `doyun` `mujin` `giseok`이다. 겹치지 않게 짓는다.

## 4. 시즌 파일 규격

시즌 하나 = JSON 파일 하나, `seasons/<이벤트 id>.json`. 팩(`pack.json`)의 일부를 담는다. 배포할 때 `pack.json`에 더해진다.

### 4.1 파일에 넣을 수 있는 부분

`characters` `skills` `enemies` `augments` `runs` `scenes` `chapters` `scripts` `scriptTitles` `scriptTeasers` `events` `upgrades`. 필요한 것만 쓴다. 각 부분의 형식은 기본 팩과 같다(03 지침서 5–7절, `data/base/*.json`). `id`, `version`은 써도 무시된다. 다른 키(예: 오타 `event`)는 배포를 멈춘다.

- **같은 id는 한 번만.** `pack.json`이나 다른 시즌 파일에 이미 있는 id를 또 쓰면 배포가 멈춘다.
- **기본 팩의 id는 덮어쓴다.** 시즌 파일에 `characters.taeho`를 쓰면 오류 없이 태호가 통째로 바뀐다. 시즌 것에는 새 id만 쓴다.
- `upgrades`는 보통 쓰지 않는다.

### 4.2 `events.<id>` (이벤트)

| 필드 | 필수 | 규칙 | 뜻 |
|---|---|---|---|
| `id` | 필수 | `events`의 키와 같은 글 | 이벤트 id |
| `title` | 필수 | 빈 글이면 안 됨 | 배너, 허브, 알림의 제목. 두 줄까지 보이고 넘치면 `…`. 빈칸에서 줄을 바꾸고, 빈칸이 없으면 글자 사이에서 바꾼다. 20자까지 화면에 맞는 것을 확인했다(빈칸 있음·없음). 한 줄로 보이려면 12자 안팎 |
| `text` | 선택 | 글 | 허브 제목 아래 한 줄(넘치면 `…`). 24자 이하 권장 |
| `opens` | 필수 | 오프셋 있는 ISO 8601 시각(10절) | 열리는 때 |
| `closes` | 필수 | 같은 형식, `opens`보다 뒤 | 닫히는 때. 이 시각부터 7일이 보상 기간 |
| `art` | 선택 | 그림 이름(영문 소문자·숫자, `_`로 잇기). 이야기 그림은 안 됨: `cg_`로 시작하는 키, 배경 키(`data/backdrops.json`) | 시즌 그림 키(6절). 없거나 그림이 안 올라와 있으면 `chars` 가운데 기본 스탠딩이 있는 첫 캐릭터(한정 캐릭터를 먼저 보고, 그다음 나머지를 `chars` 순서로), 그것도 없으면 게임이 그린 인물(같은 순서의 첫 캐릭터). 이야기 그림은 이야기를 열 때만 불러와서 로비·허브·알림이 보이지 못하므로 배포가 멈춘다 |
| `chars` | 선택 | 있는 캐릭터 id 목록 | 이 시즌의 주인공과 한정 캐릭터. 허브 아래 띠에 이 순서로 이름이 뜬다. 그림이 없을 때는 한정 캐릭터가 순서와 상관없이 먼저 얼굴이 된다 |
| `rerunOf` | 선택 | 원래 이벤트 id(복각의 복각은 안 됨) | 복각(13절) |
| `nodes` | 필수 | 목록 | 이야기 줄(4.3) |
| `rewards` | 선택 | 목록 | 보상 줄(4.4) |

### 4.3 `nodes[]` (이야기 줄)

| 필드 | 필수 | 규칙 | 뜻 |
|---|---|---|---|
| `id` | 필수 | 이 이벤트 안에서 겹치지 않는 글 | 예: `n1` |
| `type` | 필수 | `"scene"` 또는 `"run"` | 장면 또는 토벌. **다른 글이면 오류 없이 그 줄이 사라진다**(9.2) |
| `ref` | 필수 | `scene`이면 있는 장면 id, `run`이면 `completesQuest`가 있는 토벌 id | 무엇을 여나 |
| `requires` | 필수 | 조건 목록, 없으면 `[]` | 이 줄을 여는 조건. 장면 자신의 `requires`도 함께 채워야 열린다 |
| `title` | 선택 | 글 | 줄 제목. 없으면 장면의 `title`, 성인 장면은 "<이름> · N단계", 토벌은 "<name> 토벌". 10자 이하 권장(넘치면 끝이 …로 잘린다) |

- 종류 표시는 게임이 붙인다: 이야기 장면(`kind: "story"`)은 "이야기", 성인 장면(`"adult"`)은 "결속 장면", 토벌은 "토벌". (결속 장면을 다시 보는 화면 이름이 "회상"이다.)
- 줄은 적은 순서대로 보이고, 허브 아래의 "다음 — <제목>" 버튼은 지금 할 수 있는 첫 줄을 연다. 할 수 있는 줄도 받을 보상도 없는데 조건에 걸린 줄이 남아 있으면 그 버튼은 꺼진 채 "조건을 채우면 열려요"라고 하고(어떤 조건인지는 줄의 둘째 줄이 말한다), 줄을 다 마치고 보상도 다 받았을 때만 "모두 마쳤어요"라고 한다. 그래서 장(chapter) 퀘스트·호감도·능력치처럼 이벤트 밖의 진행을 조건으로 걸어도 된다.
- **토벌에는 `completesQuest`를 꼭 둔다.** 게임은 그 퀘스트로 줄의 "완료"를 안다. 없으면 배포가 멈춘다(9.1).
- **이어지는 장면도 시즌 것이다.** 이벤트 줄의 장면·토벌에서 `next`로 이어지는 장면·토벌(몇 단계든)은 이벤트 줄에 없어도 그 이벤트의 기간을 따른다: 기간 밖에는 새로 시작하지 않고, 안 본 회상은 회상 목록에서 숨는다. 장(chapter)에서도 닿는 장면은 정규로 남는다.
- 이야기 장면에는 `title`을 둔다. 장(chapter)에 없는 장면은 `title`이 없으면 id가 제목으로 보인다. 토벌에는 `name`을 둔다.

### 4.4 `rewards[]` (보상)

| 필드 | 필수 | 규칙 | 뜻 |
|---|---|---|---|
| `id` | 필수 | 이 이벤트 안에서 겹치지 않는 글 | 받음 기록 `"<이벤트 id>:<보상 id>"`에 쓰인다. 연 뒤에는 바꾸지 않는다 |
| `text` | 필수 | 빈 글이면 안 됨 | 보상 줄 제목. 예: "이야기 끝까지 보기". 14자 이하 권장 |
| `requires` | 필수 | 조건 목록, 없으면 `[]` | 받을 수 있게 되는 조건. 보통 `sceneSeen`이나 `quest` |
| `currency` | 선택 | 0 이상 정수 | 주는 재화 |
| `title` | 선택 | 1~12자, 빈칸만은 안 됨 | 주는 칭호 |

- 보상은 **재화와 칭호만** 준다. 플래그를 주는 칸은 없다.
- 같은 칭호를 두 보상이 줘도 한 번만 얻는다.

### 4.5 조건과 한정 캐릭터

- 조건은 기존 다섯 가지만 쓴다: `quest`, `stat`, `affection`, `flag`, `sceneSeen`(03 지침서 5절 표). 통합 15에 더한 `level`, `clear`, `medal`도 시즌 파일에는 쓰지 않는다. 새 종류를 쓰면 그 종류를 모르는 예전 APK가 팩 전체를 거절한다.
- `flag` 조건의 플래그는 어떤 장면의 `onComplete.setFlags`나 대본 선택지가 켜야 한다. `quest`는 어떤 토벌의 `completesQuest`에 있어야 한다.
- **한정 캐릭터로 보이는 조건**: `chars`에 있고, `joins`에 시즌만 채울 수 있는 조건이 있어야 한다. 가장 쉬운 방법은 `"joins": [{ "kind": "flag", "id": "join_<id>" }]`이고, 그 플래그를 이벤트에만 있는(어느 장에도 없는) 이야기 장면의 `onComplete.setFlags`가 켜는 것이다. 이벤트에만 있는 장면의 `sceneSeen`, 이벤트에만 있는 토벌의 퀘스트도 된다. 장이 데려오는 정규 동료는 `chars`에 넣어도 한정이 아니다(시즌 뒤에 숨지 않는다).

## 5. 완전한 예: 「봄밤 야시장」

이 파일은 실제 배포 스크립트(`tools/content/publish.mjs`)로 검사해 통과했다(2026-12-23). 이벤트 하나, 한정 캐릭터 윤선우, 이야기 둘, 토벌 하나, 선우의 합류 플래그로 잠긴 결속 장면 하나(이벤트 줄 밖), 보상 셋(재화, 칭호).

흐름: 「장터 준비」를 보면 선우가 합류한다(`join_seonu`) → 「야시장 골목」 토벌이 열린다 → 이기면 「등불 아래」가 열린다 → 보고 나면(`spring_done`) 선우의 결속 장면이 열린다(회상 화면과 과열 진정에서, 시즌이 끝나도).

`seasons/spring_2027.json`:

```json
{
  "characters": {
    "seonu": {
      "id": "seonu",
      "name": "윤선우",
      "aka": ["선우"],
      "joins": [{ "kind": "flag", "id": "join_seonu" }],
      "base": { "hp": 100, "atk": 15, "def": 7, "spd": 12, "crit": 0.05, "reflect": 0 },
      "skills": ["seonu_strike"],
      "ultimate": "seonu_ult",
      "traits": [
        { "id": "seonu_night", "name": "밤눈", "text": "어두운 골목에서도 길을 잃지 않는다.", "level": 2 }
      ],
      "outfits": [{ "id": "seonu_default", "requires": [] }],
      "portrait": "seonu_portrait"
    }
  },
  "skills": {
    "seonu_strike": { "id": "seonu_strike", "name": "등불 휘두르기", "target": "enemy", "power": 1, "kind": "damage", "cooldown": 0, "text": "한 명을 친다", "type": "strike" },
    "seonu_ult": { "id": "seonu_ult", "name": "불꽃놀이", "target": "allEnemies", "power": 1.6, "kind": "damage", "cooldown": 0, "text": "적 전체를 친다", "type": "strike" }
  },
  "enemies": {
    "lantern_imp": {
      "id": "lantern_imp",
      "name": "등불 도깨비",
      "base": { "hp": 60, "atk": 12, "def": 3, "spd": 8, "crit": 0, "reflect": 0 },
      "pattern": ["e_bite"],
      "weak": ["strike"],
      "posture": 2
    }
  },
  "runs": {
    "spring_alley": {
      "id": "spring_alley",
      "name": "야시장 골목",
      "stage": "redevelopment",
      "battles": [["lantern_imp"], ["lantern_imp", "dumbbell"]],
      "augmentChoices": 2,
      "par": 8,
      "rewards": { "exp": 40, "currency": 50 },
      "completesQuest": "q_spring_alley"
    }
  },
  "scenes": {
    "spring_story_1": {
      "id": "spring_story_1",
      "kind": "story",
      "char": "seonu",
      "title": "장터 준비",
      "requires": [],
      "script": "spring_story_1",
      "onComplete": { "setFlags": ["join_seonu"] }
    },
    "spring_story_2": {
      "id": "spring_story_2",
      "kind": "story",
      "char": "seonu",
      "title": "등불 아래",
      "requires": [{ "kind": "quest", "id": "q_spring_alley" }],
      "script": "spring_story_2",
      "onComplete": { "setFlags": ["spring_done"], "affection": { "char": "seonu", "delta": 5 } }
    },
    "seonu_adult_1": {
      "id": "seonu_adult_1",
      "kind": "adult",
      "char": "seonu",
      "stage": 1,
      "requires": [{ "kind": "flag", "id": "join_seonu" }, { "kind": "flag", "id": "spring_done" }],
      "script": "seonu_adult_1",
      "onComplete": {}
    }
  },
  "scripts": {
    "spring_story_1": [
      { "text": "[대본 자리: 편집 앱의 같은 ID 대본이 덮는다]", "end": true }
    ],
    "spring_story_2": [
      { "text": "[대본 자리: 편집 앱의 같은 ID 대본이 덮는다]", "end": true }
    ],
    "seonu_adult_1": [
      { "text": "[성인 장면 더미 1단계]", "end": true }
    ]
  },
  "events": {
    "spring_2027": {
      "id": "spring_2027",
      "title": "봄밤 야시장",
      "text": "지부 앞 골목에 등불이 켜졌다",
      "opens": "2027-04-01T05:00:00+09:00",
      "closes": "2027-04-15T05:00:00+09:00",
      "art": "event_spring_2027",
      "chars": ["seonu"],
      "nodes": [
        { "id": "n1", "type": "scene", "ref": "spring_story_1", "requires": [] },
        { "id": "n2", "type": "run", "ref": "spring_alley", "requires": [{ "kind": "sceneSeen", "id": "spring_story_1" }] },
        { "id": "n3", "type": "scene", "ref": "spring_story_2", "requires": [] }
      ],
      "rewards": [
        { "id": "r1", "text": "이야기 시작하기", "requires": [{ "kind": "sceneSeen", "id": "spring_story_1" }], "currency": 100 },
        { "id": "r2", "text": "야시장 골목 토벌하기", "requires": [{ "kind": "quest", "id": "q_spring_alley" }], "currency": 200, "title": "등불 지기" },
        { "id": "r3", "text": "이야기 끝까지 보기", "requires": [{ "kind": "sceneSeen", "id": "spring_story_2" }], "title": "야시장 단골" }
      ]
    }
  }
}
```

짚어 둘 것:

- `scripts`의 세 대본은 **자리표시**다. 시즌 파일만 올려도 배포가 통과하게 하려는 것이다. 진짜 대본은 대본 편집 앱에서 **같은 스크립트 ID**로 쓴다. 배포 때 md 대본이 같은 id의 대본을 덮는다(7절).
- 결속 장면 `seonu_adult_1`은 이벤트 줄에 **넣지 않았다.** 한정 동료의 결속 장면은 늘 이벤트 줄 밖에 둔다(12절). 이벤트 줄에 넣으면 기간 안에 못 본 장면은 시즌이 끝나며 회상 목록에서 빠지고 과열 진정에서도 나오지 않아, 합류한 동료의 결속 장면이 닫혀 버린다. 기간은 합류 조건(`join_seonu`)이 대신 지킨다: 기간 안에 합류한 플레이어만 조건을 채운다.
- `dumbbell`, `e_bite`는 기본 팩에 있는 적과 스킬이다. 시즌 파일은 기본 팩의 것을 그대로 가리킬 수 있다.
- 토벌 `stage`는 `gym` `redevelopment` `dorm` 가운데 하나(전투 배경). 모르는 이름은 재개발 구역으로 보인다.

## 6. 그림

그림은 저장소에 넣지 않고 R2 `funch/upload/art/<그림 키>.webp`(또는 `.png`)로 올린다(06 문서 3절). 파일 이름이 그림 키다. Claude가 규격에 맞춰 만들어 줄 수 있다.

| 그림 | 키 | 규격 | 없으면 |
|---|---|---|---|
| 시즌 그림 | `event_<이벤트 id>` 권장(`art`에 적은 키) | 2560×1440 불투명 | 한정 캐릭터(없으면 `chars`의 다른 캐릭터)의 기본 스탠딩, 그것도 없으면 게임이 그린 인물 |
| 한정 캐릭터 스탠딩 | `<id>_default_<표정>` (최소 `_neutral`) | 1024×1536 투명(02 지침서 4.2) | 임시 실루엣 |
| 한정 캐릭터 전투 | `<id>_battle_neutral` | 560×840(02 지침서 4.3) | 기본 스탠딩 |
| 초상, 컷인 등 | `<id>_bust_neutral`, `cutin_<id>` … | 02 지침서 4.4, 4.7, 4.9 | 스탠딩에서 잘라 씀 |
| 새 적 | `enemy_<적 id>` | 02 지침서 4.3 | 코드 그림 |
| 이야기 CG | `cg_<장면 id>_<두 자리>` | 2560×1440(02 지침서 4.5) | 배경과 스탠딩 |

**시즌 그림의 구도.** 화면마다 같은 그림을 다르게 잘라 쓴다.

| 화면 | 보이는 범위(2560×1440 캔버스) |
|---|---|
| 이벤트 허브 왼쪽 | 가운데를 세로 전체로. 16:9에서 가로 466–2093, 4:3에서 670–1890. 오른쪽은 가로 약 1370부터 어둡게 사라지고, 위 띠(세로 약 330까지)와 아래 캐릭터 띠(세로 약 940부터)가 덮는다 |
| 로비 배너(400×168) | 가로 전체, 세로 약 127–1202. 왼쪽 위에 단계와 남은 시간, 아래에 제목이 얹힌다 |
| 새 이벤트 알림(1040×400) | 가로 전체, 세로 약 159–1144 |

그래서 **주인공 얼굴과 눈길을 끄는 것은 캔버스 (670, 330)–(1370, 940) 안**에 둔다. 글자(제목)는 그림에 넣지 않는다. 게임이 쓴다.

## 7. 대본 (대본 편집 앱)

1. **편집 앱 설정 → 등장인물 → 등장인물 추가**: 이름 칸에 `선우, 윤선우`(여럿이면 쉼표로), 캐릭터 id 칸에 `seonu`, 그리고 저장. 이걸 해야 앱의 "게임 검사"가 `[등장: 선우]`와 `선우 호감도 +1`을 알아본다.
2. 새 대본의 머리말에 스크립트 ID를 시즌 파일의 장면 `script`와 같게 쓴다. 처음 올릴 때 파일 이름이 이 ID로 정해진다(`spring_story_1.md`).
3. 형식은 편집 앱의 `FORMAT.md`와 `design/narrative/scripts/README.md` 그대로다. 글자 수 규칙도 같다(대사 120자 이하).
4. **수정 완료**를 누르면 서버에 올라가고 배포가 시작된다.

예(배포 검사를 통과한 md):

```markdown
# 봄밤 야시장 · 1 「장터 준비」

- 스크립트 ID: `spring_story_1`

---

[배경: 지부 앞 골목, 저녁]

지부 앞 골목에 등불이 하나둘 켜졌다.

[등장: 선우]

**선우:** 장터 준비, 같이 해 줄래요?

> **선택지**
> 1. 좋아요. → 선우 호감도 +1
> 2. 조금만 도울게요.

**선우:** 고마워요. 그럼 등불부터 걸어요.

[장면 끝]
```

- **시즌 파일을 먼저 올린다.** 선우가 들어 있는 시즌 파일이 R2에 없으면 이 md의 `[등장: 선우]`를 배포가 읽지 못해 멈춘다(9.1의 대본 오류).
- 성인 장면 대본도 같은 방법으로 편집 앱에서 쓴다. 저장소에는 넣지 않는다. Claude에게 보내지 않는다.
- 대본을 편집 앱 대신 시즌 파일의 `scripts`에 `ScriptLine[]` JSON으로 바로 써도 된다(03 지침서 4절).

## 8. 올리기와 배포 (순서)

```text
<버킷>/funch/upload/
  seasons/spring_2027.json   시즌 파일 (이 문서)
  art/event_spring_2027.webp 시즌 그림
  art/seonu_default_neutral.webp …
  scripts/spring_story_1.md  편집 앱이 씀
  pack.json                  성인 팩 (있을 때만, 그대로 둔다)
```

1. (처음 한 번) 이 기능이 든 **새 APK**를 낸다(15절).
2. Claude가 시즌 파일을 쓰고 검사한다(18.2). 자리표시 대본이 든 채로 통과해야 한다.
3. 사용자가 Cloudflare 대시보드 → R2 → 버킷 → `funch` → `upload`에 `seasons` 폴더를 만들고 시즌 파일을 올린다. 그림은 `upload/art/`에.
4. Claude에게 "올렸어요" → Claude가 배포 작업을 실행한다(06 문서 4절). 기록에 `1 season files`, `1 season events`가 찍히면 됐다.
5. 편집 앱에서 진짜 대본을 쓰고 수정 완료(배포가 다시 돈다).
6. **`opens` 하루 전까지** 끝낸다. 게임은 켤 때, 켜 둔 동안 2분마다, 돌아올 때 새 배포본을 확인한다. 미리 받아 둔 기기는 시각이 되면 로비와 허브가 1분 안에 바꿔 보인다. 곧 열릴 시즌은 허브의 빈 화면에 "다음 이벤트"로 보이고, 한정 캐릭터는 편성 칸에 "기간 한정"으로 보인다.

배포는 검사 하나라도 틀리면 **아무것도 올리지 않는다.** 플레이어는 직전 배포본을 그대로 쓴다.

## 9. 배포 오류

배포 기록(공개)에 찍히는 문장이다. 파일은 정렬 순서의 번호로만 말한다(`uploaded season 1 of 2`). 아래 문장은 5절 예를 하나씩 틀려 실제로 돌려 얻었다. 검사는 아래 머리줄의 순서로 돌고, 먼저 틀린 단계에서 멈춘다. 그래서 한 실수가 앞 단계의 다른 문장으로 먼저 보일 수 있다(아래 `completesQuest` 줄). 단위 시험 `tests/unit/content/seasonGuide.test.ts`가 5절 예를 표의 줄마다 틀려 배포 검사(`src/core/publishCheck.ts`, `publish.mjs`가 쓰는 것)에 돌리고, 줄에 적힌 문장이 모두 찍히는지와 처음 찍히는 문장이 그 가운데 있는지 본다. 표를 고치면 그 시험의 경우도 함께 고친다.

문장 앞에는 단계마다 머리줄이 붙는다. 올린 `pack.json`이 JSON이 아니면 다른 무엇보다 먼저 부팅 검사 머리줄 아래 한 줄로 멈춘다(아래 표). 기록은 공개라 검사가 스스로 쓴 문장만 찍는다. 검사가 예상하지 못한 오류는 종류만 찍힌다: `an unexpected TypeError (its message is not shown: the log is public)`. 그때는 Claude에게 배포 기록을 보여 주면, 올린 파일의 사본으로 직접 돌려 원인을 찾는다.

- 시즌 파일을 읽는 단계: `the uploaded seasons could not be read: …`(한 줄)
- 대본 md를 읽는 단계: `the uploaded scripts could not be read: …`(한 줄)
- 부팅 검사: `pack.json would not boot (N problems):` 다음 줄부터 하나씩(20개까지)
- 이벤트 검사: `pack.json has season events the game would leave out (N problems):` 다음 줄부터 하나씩(20개까지)

### 9.1 실수별 문장

| 실수 | 기록에 찍히는 문장 |
|---|---|
| JSON 문법(끝의 쉼표 등) | `uploaded season 1 of 1 is not JSON` |
| `pack.json`의 JSON 문법 | `pack.json is not JSON` (부팅 검사 머리줄 아래, 시즌 파일보다 먼저. 어디가 틀렸는지는 찍지 않는다: 해석기의 문장은 파일을 옮겨 적는다) |
| 값의 모양이 틀림(예: 장면 `next`에 글) | `pack: malformed (a part of it has the wrong shape; …)` (부팅 검사. 어느 항목인지는 찍지 않는다) |
| 모르는 부분(예: `event`) | `uploaded season 1 of 1 has a part that is not one of characters, skills, enemies, augments, runs, scenes, chapters, scripts, scriptTitles, scriptTeasers, events, upgrades` |
| `events`를 목록(`[…]`)으로 | `uploaded season 1 of 1: events is not a set by id` |
| 다른 시즌 파일과 같은 id | `uploaded season 2 of 2: scenes 'spring_story_1' is also in uploaded season 1` |
| `pack.json`과 같은 id | `uploaded season 1 of 1: events 'spring_2027' is already in pack.json` |
| 키와 `id`가 다름 | `events.spring_2027.id: not 'spring_2027'` |
| 시각에 오프셋 없음(`2027-04-01T05:00:00`), 없는 날짜(4월 31일) | `events.spring_2027.opens: not an ISO 8601 time with an offset` (`closes`도 같음) |
| `closes`가 `opens`보다 앞 | `events.spring_2027.closes: not after opens` |
| `art`에 대문자나 `-` | `events.spring_2027.art: not a picture name` |
| `art`에 이야기 그림(`cg_…`, 배경 키) | `events.spring_2027.art: a story picture (cg_ or a background), which only a story loads; name another picture` |
| `chars`에 없는 캐릭터 | `events.spring_2027.chars: unknown character 'sunwoo'` |
| 노드 `ref` 오타 | `events.spring_2027.nodes.n1.ref: unknown scene 'spring_story1'` / `….nodes.n2.ref: unknown run 'spring_aley'` |
| 토벌 노드의 토벌에 `completesQuest` 없음 | 그 퀘스트를 조건으로 쓰는 장면이 있으면(5절의 `spring_story_2`) 부팅 검사가 먼저 멈춘다: `scenes.spring_story_2.requires: unknown quest 'q_spring_alley'`. 그런 장면이 없으면 이벤트 검사에서 `events.spring_2027.nodes.n2.ref: run 'spring_alley' completes no quest` (그 퀘스트를 조건으로 쓰는 보상에는 `events.spring_2027.rewards.r2.requires: unknown quest 'q_spring_alley'`도) |
| 노드 id 중복 | `events.spring_2027.nodes.n1.id: used twice` |
| 어디서도 켜지 않는 플래그 | `events.spring_2027.nodes.n3.requires: unknown flag 'spring_dnoe'` |
| 보상 `requires` 빠짐 | `events.spring_2027.rewards.r1.requires: not a list of conditions` |
| 보상 id 중복 | `events.spring_2027.rewards.r1.id: used twice` |
| 재화가 소수나 글(`10.5`, `"100"`) | `events.spring_2027.rewards.r1.currency: not a whole number 0 or more` |
| 칭호 13자 이상, 빈칸만 | `events.spring_2027.rewards.r2.title: not 1 to 12 characters` |
| 복각의 복각 | `events.spring_2029.rerunOf: 'spring_2028' is a rerun of 'spring_2027'; name the original` |
| 장면의 대본이 없음 | `scenes.spring_story_2.script: unknown script 'spring_story_2'` (부팅 검사) |
| 합류 플래그 오타 | `characters.seonu.joins: unknown flag 'join_seon'` (부팅 검사) |
| md에 모르는 이름·형식 오류 | `uploaded script 1 of 1, line 11 cannot be read (the script editor's 게임 검사 shows why)` (대본 단계) |

캐릭터, 스킬, 적, 토벌, 장면의 다른 오류는 03 지침서 7.1의 검사와 같은 문장이다.

### 9.2 오류 없이 지나가는 실수 (직접 확인)

- **노드 `type` 오타**(`"story"`, `"Scene"`): 앞으로의 노드 종류로 보고 건너뛴다. 그 줄이 허브에서 사라진다.
- **기본 팩 id를 쓴 항목**: 기본 팩의 것을 통째로 덮는다.
- **그림이 안 올라옴**: 대체 그림이 나온다.
- **글자 수**: 검사하지 않는다(14절).
- **기간을 너무 짧게**: 기기가 새 배포본을 받기 전에 끝날 수 있다.

## 10. 시각과 시간대

- 형식: `YYYY-MM-DDTHH:MM:SS+09:00`. **늘 `+09:00`을 붙인다.** 초는 빼도 된다(`2027-04-01T05:00+09:00`). `Z`(UTC)도 읽지만 헷갈리니 쓰지 않는다. 오프셋이 없는 시각은 기기마다 다른 순간이 되므로 거절한다.
- `opens` 순간부터 열리고, `closes` 순간에 닫힌다(그 순간은 포함하지 않음). 닫힌 때부터 7일 동안 보상 기간.
- 화면의 기간은 한국 시각으로 보인다: `4월 1일 05:00 ~ 4월 15일 05:00`. 지금과 해가 다른 끝에만 연도가 붙는다(`2028년 4월 1일 05:00 ~ …`). 기기 시간대와 상관없다.
- 마감을 하루의 끝으로 보이려면 `T23:59:00+09:00`(화면에 `23:59`)으로 쓴다.
- 게임의 시각은 기기 시계를 그대로 믿지 않는다. 안드로이드 앱은 콘텐츠 확인 때 받는 서버 시각(HTTP `Date`)으로 기기 시계를 맞추고, 마지막으로 본 서버 시각보다 이전으로 돌아가지 않는다. 그래서 기기 시계를 뒤로 돌려도 끝난 시즌이 다시 열리지 않는다. 웹판은 기기 시계를 쓴다.

## 11. 플레이어가 보는 것 (단계별)

| 단계 | 로비 | 이벤트 허브 | 한정 캐릭터 | 회상 |
|---|---|---|---|---|
| 곧 시작(`opens` 전) | 배너 없음 | 다른 이벤트가 없으면 빈 화면에 "다음 이벤트" 카드(`시작 D-3`, 하루 미만 `곧 시작`). 그 이벤트를 열면 줄마다 "이벤트가 열리면 볼 수 있어요"(토벌은 "…출격할 수 있어요") | 편성 칸에 "기간 한정" | 시즌 회상 숨김 |
| 진행 중 | 이름판 아래 배너(`D-13`, `13시간 남음`, `곧 종료`), 이벤트 판과 배너에 점. 처음 한 번 새 이벤트 알림 창 | 이야기·보상 탭, "다음 — <제목>"(그 줄의 버튼도 주황 테두리) | 편성 칸에 "기간 한정"(합류하면 보통 동료) | 시즌 회상에 "기간 한정" |
| 보상 기간(닫힌 뒤 7일) | 배너(`마감 D-6`, `마감 5시간 전`, `곧 마감`), 받을 보상이 있으면 점 | 본 장면만 다시 보기, 마친 토벌은 "완료", 나머지는 "기간이 끝나 볼 수 없어요"(토벌은 "…출격할 수 없어요"). 보상은 받을 수 있음 | 아직 "기간 한정" | 본 것만, "기간 한정" |
| 종료 | 배너 없음. 이벤트 판은 늘 있음 | "지난 이벤트"에서 열기. 이야기는 보상 기간과 같고, 보상은 "기간 종료" | 합류 못 했으면 목록에서 빠짐 | 본 것만 |

- 알림 창은 기기마다 이벤트 하나에 한 번이다. 새 배포본 적용, 앱 업데이트, 콘텐츠 안내, 첫 이야기(오프닝)가 먼저다.
- 받으면 토스트: `+300`, `칭호 「등불 지기」를 얻었어요`. 칭호를 단 적 없는 사람은 첫 칭호가 이름판에 저절로 달린다(`…를 얻어 이름판에 달았어요`). 이름판을 누르면 칭호를 고른다.
- 닫히기 전에 시작한 이야기와 토벌은 닫힌 뒤에도 끝까지 정상으로 끝난다(합류, 플래그, 퀘스트 포함). 그러나 닫힌 뒤에는 시즌 토벌을 새로 시작하지 않는다: 결과 화면의 "다시 토벌"이 꺼지고("이벤트 기간이 끝나 다시 토벌할 수 없어요"), 미리 열어 둔 편성 화면의 출격은 "기간 종료"로 꺼진다.
- 지난 이벤트 창은 지금 보는 이벤트를 넣지 않고, 줄마다 "기간 · 이야기 n/m"을 적는다. 보일 이벤트가 없으면 지난 이벤트 판이 꺼진다. 허브를 연 채 다른 이벤트가 열리면 판이 그 자리에서 켜지고, 창이 떠 있으면 줄의 단계도 바로 바뀐다.
- 스크린샷(`production/qa/evidence/`, 예시 이벤트 「겨울 지부 송년회」): 로비 `events-lobby-banner-1920x1080.png`(2400×1080, 1920×1440판도 있음), 빈칸 없는 제목 `events-lobby-banner-nospace.png`, 허브 `events-hub-story.png`, `events-hub-rewards.png`, `events-hub-claimed-toast.png`, `events-hub-nospace.png`, 그림이 없는 이벤트(한정 캐릭터를 그린 인물) `events-hub-no-art.png`, 보상 기간에 마친 토벌 `events-hub-grace-hunt-done.png`, 닫힌 뒤 토벌 결과 `events-result-hunt-after-close.png`, 끝난 이벤트 `events-hub-closed.png`, 지난 이벤트 `events-past-list.png`, 빈 화면 `events-empty.png`·`events-empty-before.png`·`events-empty-soon.png`(하루 안으로 다가와 `곧 시작`), 알림 `events-notice.png`, 칭호 `events-lobby-title-chip.png`, `events-title-picker.png`, `events-title-picker-many.png`, 편성 칸 `events-roster-limited.png`, 회상 `events-gallery-limited.png`.

## 12. 한정 캐릭터, 칭호, 회상 — 알아 둘 것

- 한정 캐릭터의 항목, 그림, 대사 풀은 시즌이 끝나도 지우지 않는다. 합류한 플레이어에게 계속 필요하다.
- **한정 캐릭터의 결속 장면은 늘 이벤트 줄 밖에 둔다**(5절 예, 비평 29). 이벤트 줄에도 없고 이벤트 줄에서 `next`로 이어지지도 않는 결속 장면은 시즌 것이 아니라서 기간과 상관없이 회상 목록에 남고(조건을 못 채웠으면 잠긴 채), 과열 진정에서도 나온다. 조건에 합류 플래그를 넣어 기간 안에 합류한 플레이어에게만 열리게 한다.
- 이벤트 줄에 넣은 결속 장면(시즌 장면, 4.3)은 기간 밖에 케어의 **과열 진정**에서도, 다음 결속 막대(로비·케어·결과·편성)에서도 빠진다. 정규 동료(태호 등)의 것도 그렇다. 그래서 기간 한정으로 둘 결속 장면만 이벤트 줄에 넣는다.
- 칭호는 보상에서만 나온다. 얻은 칭호는 시즌이 끝나도 남는다. 대본의 `{{title}}`(호칭 "담당관")과는 다르다.

## 13. 복각

같은 이야기를 다시 열 때는 **새 이벤트**를 만든다.

1. 새 시즌 파일 `seasons/spring_2028.json`에 `events.spring_2028`만 넣는다. 장면, 토벌, 캐릭터는 원래 시즌 파일의 것을 가리킨다(복사하면 같은 id라 배포가 멈춘다).
2. `"rerunOf": "spring_2027"`, 새 `opens`·`closes`. 제목은 바꿔도 된다(예: "봄밤 야시장 · 복각").
3. 원래 보상과 같은 보상 id를 쓰면 원래 시즌에 받은 사람은 "받음"으로 보인다. 받음 기록이 원래 이벤트 id로 묶이기 때문이다. 새 보상은 새 id로.
4. 이미 본 장면은 "다시 보기"다. 한정 캐릭터는 복각 동안 다시 "기간 한정"으로 보이고, 놓친 사람이 이번에 합류할 수 있다. 숨었던 회상도 다시 열린다.
5. `rerunOf`는 언제나 **원래** 이벤트를 가리킨다. 두 번째 복각도 `spring_2027`.
6. 복각 파일은 **열기 며칠 전에** 올린다. 곧 열릴 이벤트도 한정 캐릭터를 "기간 한정"으로 보이게 하므로, 일찍 올리면 원래 시즌과 복각 사이 내내 그가 편성 칸에 남는다.

```json
{
  "events": {
    "spring_2028": {
      "id": "spring_2028",
      "title": "봄밤 야시장 · 복각",
      "opens": "2028-04-01T05:00:00+09:00",
      "closes": "2028-04-15T05:00:00+09:00",
      "art": "event_spring_2027",
      "chars": ["seonu"],
      "rerunOf": "spring_2027",
      "nodes": [
        { "id": "n1", "type": "scene", "ref": "spring_story_1", "requires": [] },
        { "id": "n2", "type": "run", "ref": "spring_alley", "requires": [{ "kind": "sceneSeen", "id": "spring_story_1" }] },
        { "id": "n3", "type": "scene", "ref": "spring_story_2", "requires": [] }
      ],
      "rewards": [
        { "id": "r3", "text": "이야기 끝까지 보기", "requires": [{ "kind": "sceneSeen", "id": "spring_story_2" }], "title": "야시장 단골" }
      ]
    }
  }
}
```

## 14. 시즌 끝내기와 고치기

- **끝낼 때 할 일은 없다.** `closes`가 지나면 게임이 알아서 보상 기간, 종료로 넘긴다. **시즌 파일과 그림은 지우지 않는다.** 지우면 합류한 동료와 본 장면이 게임에서 사라지고, 지난 이벤트에서 다시 볼 수도, 복각할 수도 없다.
- **연 뒤에 고치기**: 같은 파일을 고쳐 다시 올리고 배포한다(같은 파일 안의 id는 중복이 아니다). 글, 기간 연장, 보상 추가는 괜찮다. **id는 바꾸지 않는다**(이벤트, 장면, 플래그, 퀘스트, 보상). 받음 기록과 본 기록이 id로 저장되어, 바꾸면 보상을 또 받거나 진행이 사라진 것처럼 보인다. 알림은 이벤트 id로 한 번이라 다시 뜨지 않는다.

## 15. 내보내는 순서

1. **새 APK 먼저.** 이벤트 화면, 서버 시각 시계, 한정 캐릭터 규칙은 APK에 들어 있다. 최신판은 사용자가 요청할 때만 올린다(05 문서). 폰에서 앱 업데이트를 받을 시간을 둔다.
2. **그다음 시즌 콘텐츠.** 예전 APK도 시즌이 든 배포본을 받는다(모르는 `events`를 무시). 그러나 허브가 없어 시즌을 할 수 없고, 시즌 회상이 잠긴 채 보이거나 한정 캐릭터가 빈 칸으로 보일 수 있다.
3. 시즌 기능 때문에 저장 버전이 바뀌지는 않았다. 예전 저장도 그대로 이어진다.

## 16. 한도

| 항목 | 한도 | 검사 |
|---|---|---|
| 보상 칭호 | 1~12자(UTF-16, 한글·띄어쓰기 1자), 빈칸만 안 됨 | 배포가 멈춤 |
| 보상 재화 | 0 이상 정수 | 배포가 멈춤 |
| 시각 | `+09:00` 오프셋, 실제 날짜, `opens` < `closes` | 배포가 멈춤 |
| 그림 키 | 영문 소문자·숫자, `_`로 잇기. 이벤트 `art`는 이야기 그림(`cg_…`, 배경 키)이 아님 | 배포가 멈춤 |
| 조건 | 기존 다섯 가지 | 배포가 멈춤 |
| 토벌 노드 | 그 토벌에 `completesQuest` | 배포가 멈춤 |
| 보상 기간 | 닫힌 뒤 7일(코드 상수 `EVENT_GRACE_DAYS`) | — |
| 이벤트 제목 | 20자까지 화면에 맞음(빈칸 없어도), 12자 안팎 권장 | 없음 |
| 한 줄 소개 | 24자 이하 권장(넘치면 `…`) | 없음 |
| 줄 제목·보상 글 | 10자·14자 이하 권장(넘치면 끝이 …로 잘림) | 없음 |
| 대사 | 03 지침서 4.3(대사 120자, 이름표 8자, 선택지 30자·3개) | 선택지 수만 |
| 동시에 열린 이벤트 | 제한 없음. 배너는 마감이 빠른 것, 나머지는 "지난 이벤트" 창에 | — |

## 17. 완료 기준

- [ ] 18.2의 검사가 통과하고 기록에 `1 season events`가 찍힌다.
- [ ] 모든 시각에 `+09:00`이 있고, 기간 문구가 의도한 날짜다.
- [ ] 토벌마다 `completesQuest`와 `name`, 이야기 장면마다 `title`이 있다.
- [ ] 노드 `type`이 모두 `scene` 또는 `run`이다.
- [ ] 한정 캐릭터의 합류 플래그를 이벤트에만 있는 장면이 켠다.
- [ ] 한정 캐릭터의 결속 장면은 이벤트 줄 밖에 있고, 합류 플래그를 조건으로 건다.
- [ ] 편집 앱 등장인물 표에 한정 캐릭터가 있고, md의 스크립트 ID가 장면 `script`와 같다.
- [ ] id에 수위 있는 말이 없다(공개 기록).
- [ ] 새 APK가 나가 있고, `opens` 하루 전까지 배포했다.

## 18. 바로 붙여넣을 요청문

### 18.1 Claude에게 — 시즌 파일 만들기

```text
09 지침서대로 시즌 이벤트 파일을 만들어 줘.
- 이벤트 id: (예: summer_2027)
- 제목 / 한 줄 소개:
- 기간(한국 시각): 2027-07-01 05:00 ~ 2027-07-15 05:00
- 이야기 흐름: (장면 몇 편, 토벌, 결속 장면, 순서. 한정 동료의 결속 장면은 이벤트 줄 밖)
- 보상: (무엇을 하면 재화 얼마, 칭호 무엇)
- 한정 캐릭터: (이름, 성격 한 줄, 어느 장면에서 합류) / 없음
- 그림 키: (올릴 예정인 시즌 그림 키, 없으면 비워 둠)
대본은 자리표시로 두고, 편집 앱에 쓸 스크립트 ID 목록과 등장인물 표에 넣을 이름도 알려 줘.
만든 파일은 18.2로 검사해서 통과한 것만 줘.
```

### 18.2 Claude가 하는 검사 (올리기 전)

저장소 밖 임시 폴더에 업로드 폴더 모양을 만들어 실제 배포 스크립트로 돌린다. R2의 `pack.json`(성인 팩)이 시즌 파일과 얽히면 그 사본도 같은 자리에 둔다(성인 대사는 03 지침서 7.3처럼 가린 사본으로).

```sh
mkdir -p "$TMP/season-check/up/seasons"
cp spring_2027.json "$TMP/season-check/up/seasons/"
node tools/content/publish.mjs "$TMP/season-check/up" "$TMP/season-check/out" 1.0.0
# 통과: release 1.0.0: … 1 season files, … 1 season events …  (exit 0)
```

### 18.3 GPT·Gemini — 수위 없는 시즌 대본 초안

```text
게임 시즌 이벤트의 이야기 대본 초안을 md로 써 줘. 출력은 md 코드 블록 하나만.
- 머리말: "# 제목" 다음 줄에 "- 스크립트 ID: `(ID)`", 그다음 "---"
- 본문: [배경: 장소, 시간대] / [등장: 이름] / **이름:** 대사 / 이름 없는 줄은 지문 / 큰따옴표 줄은 주인공 대사
- 선택지: "> **선택지**" 아래 "> 1. 문장", 최대 3개
- 끝: [장면 끝]
- 대사 한 줄 120자 이하, 이름표 8자 이하, 선택지 30자 이하. 말줄임은 …, 고유명은 「」.
- 주인공 이름은 {{user}}. 바로 뒤에 조사를 붙이지 마.
- 등장인물: (이름 목록). 표에 없는 이름은 쓰지 마.
[줄거리]
(여기에 장면 줄거리)
```
