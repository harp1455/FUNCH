# 03 · 장면 대본을 콘텐츠 팩 형식으로 (대본 JSON · 장면 정의 · 성인 팩 · 배포 서버)

- 작성일·조사일: 2026-12-19 (Task 17)
- 기준 코드·데이터: `src/core/types.ts`(`ScriptLine`, `SceneDef`, `Condition`, `ContentPack`), `src/core/content.ts`(`validatePack`, `mergePacks`), `src/core/packCheck.ts`(습격·히트 검사), `src/core/story.ts`(`finishStory`: 처음 볼 때의 히트), `src/core/update.ts`(`Manifest`, 설치 위치), `data/base/*.json`(형식 예), `data/config.json`(`meta.contentBaseUrl`, `meta.appVersion`)
- 글자 수 규칙: `docs/ui/ui-direction.md` §4.4 (방향 문서는 사용자 검토 대기 중. 바뀌면 4.3의 한도를 다시 확인한다)
- 이 문서의 예시는 모두 수위가 없다. 성인 장면 자리에는 `[성인 장면 대사]` 같은 자리표시만 쓴다.

---

## 1. 목적

글로 쓴 장면 대본을 게임이 읽는 형식으로 바꾸는 방법이다.

1. 대본 한 편은 `ScriptLine[]` JSON(줄의 배열)이다. → 4절
2. 장면 정의(`SceneDef`)는 그 대본을 해금 조건, 완료 보상과 묶는다. → 5절
3. 성인 장면은 저장소에 넣지 않는다. 성인 팩(`pack.json`)으로 묶어 배포 서버에 올리고, 앱이 받아서 기본 팩 위에 덮는다. → 6–8절

사용자가 직접 쓰거나, 3.1의 평문 표기로 쓴 뒤 다른 AI로 변환한다(9절).

## 2. 어떤 AI에 맡기면 좋은지

| 일 | 맡길 곳 |
|---|---|
| 수위 없는 스토리 대본 변환 | GPT 또는 Gemini(9.1 요청문). Claude에게 바로 줘도 된다. 저장소의 `data/base/`에 넣는 것까지 Claude가 한다 |
| 성인 장면 대본 변환 | **사용자가 직접**(5·6절 틀에 붙여 쓰기)을 권한다. Gemini 정책은 노골적인 성적 묘사를 금지하고 [P1], ChatGPT의 성인 모드는 2026-03에 무기한 보류됐다 [P2]. 그래서 변환 요청이 거절될 수 있다. 거절되면 9.2의 자리표시 방법을 쓴다 |
| goto 번호 확인 | 변환한 AI에게 9.3으로 표를 받아 확인한다. AI는 줄 번호를 잘못 세기 쉽다 |
| 성인 팩 구조 검사 | 대사를 가린 사본으로 Claude에게 맡긴다(7.3) |

## 3. 입력

- 평문 대본(3.1 표기법)
- 쓸 수 있는 id 목록. 지금 기본 팩에 있는 것:
  - 캐릭터 `kai` `ren` `doyun` `haru` `jin`
  - 퀘스트 `q_ch1_hunt1`
  - 장면 `ch1_intro` `kai_adult_1` `kai_adult_2`
  - 그림 키: 배경 `bg_<장소>`, CG `cg_<장면id>_<번호>`, 스탠딩 `<pose>_<expr>`(`02-character-art-nai.md` 4절)
- 글자 수 한도(4.3)

### 3.1 평문 대본 표기법

사람이 쓰기 쉽고 AI가 그대로 변환할 수 있게 정한 표기다.

```text
#대본 ch1_spar
[배경 bg_forge_night]
해가 진 뒤의 단련장. 불은 하나만 켜져 있다.
[등장 kai default_smile 왼쪽]
카이: 왔구나. 오늘은 늦었네.
[등장 kai default_neutral 왼쪽]
카이: 한 판 더 할래, 아니면 쉬었다 갈래?
[선택]
- 한 판 더 하자. → @더 | 플래그 ch1_spar_more | 호감도 kai +2
- 오늘은 쉬자. → @쉼
@더
[등장 kai default_smile 왼쪽]
카이: 좋아. 이번엔 안 봐준다.
[등장 없음]
[CG cg_ch1_spar_01]
두 사람은 늦게까지 땀을 흘렸다.
[끝]
@쉼
[등장 kai default_neutral 왼쪽]
카이: 그래, 내일 보자.
[등장 없음]
단련장의 불이 꺼졌다.
[끝]
```

| 표기 | 뜻 |
|---|---|
| `#대본 키` | 대본 이름(`scripts`의 키). 영문 소문자·숫자·`_` |
| `이름: 대사` | 화자 있는 줄(`speaker` + `text`). 주인공(플레이어)이 말하면 이름 자리에 `{{user}}`를 쓴다 |
| 콜론 없는 줄 | 지문(`speaker` 없음) |
| `[배경 키]`, `[CG 키]` | 다음 줄에 `bg` / `cg`를 단다 |
| `[CG 닫기]` | 다음 줄에 `"cg": ""`를 단다. CG가 걷히고 배경으로 돌아간다 |
| `[등장 char pose 위치, ...]` | 다음 `[등장]`까지 모든 줄에 `portrait`를 단다. 위치는 왼쪽 / 가운데 / 오른쪽. 여러 명은 쉼표로 |
| `[등장 없음]` | 이후 줄에 `portrait`를 달지 않는다. CG 앞에는 꼭 쓴다(CG 장면은 스탠딩 없이 그림 전체, ui-direction §3.11) |
| `[선택]` + `- 글 → @라벨 \| 플래그 a, b \| 호감도 char ±n` | **바로 앞 줄**에 `choice`를 단다. 최대 3개 |
| `@라벨` | 다음 줄이 점프 도착점이다. 변환할 때 줄 번호로 바뀐다 |
| `[끝]` | 바로 앞 줄에 `"end": true`를 단다 |
| `{{user}}`, `{{title}}` | 글 안 어디서나: 플레이어가 지은 주인공 이름, 호칭(`data/config.json`의 `meta.playerTitle`, 지금 "담당관"). 아래 4.1 |

## 4. 대본 한 편 = `ScriptLine[]`

### 4.1 필드

| 필드 | 형식 | 필수 | 뜻 |
|---|---|---|---|
| `text` | 문자열 | **필수** | 대사나 지문 한 페이지(대사창 1회) |
| `speaker` | 문자열 | 선택 | 이름표에 뜨는 **표시 이름**(예: `"카이"`). 캐릭터 id가 아니다. 없으면 지문이다 |
| `bg` | 그림 키 | 선택 | 이 줄에서 배경을 바꾼다. 확장자를 뺀 파일 이름이거나, 장소를 적은 말(`숙소 공용실, 밤 11시`)이다. 말이면 게임이 `data/backdrops.json`으로 그림을 고른다. 바뀌는 줄에만 적는다(기본 팩 `ch1_intro`와 같은 방식). 다음에 `bg`가 오는 줄까지 유지된다. `""`이면 배경을 지운다. 떠 있는 CG도 닫는다(장소가 바뀌었으므로) — 같은 줄에 `cg`가 있으면 그 CG가 뜬다 |
| `cg` | 그림 키 | 선택 | 이 줄에서 CG를 띄운다. **`""`(빈 문자열)이면 CG를 닫고** 배경으로 돌아간다. 닫거나 새 `bg`가 올 때까지 유지된다. CG가 떠 있는 동안 스탠딩은 보이지 않는다 |
| `portrait` | 배열 | 선택 | **이 줄에서 무대에 오르거나 표정을 바꾸는 인물**이다(2026-12-21부터). 한 번 오른 인물은 배경이 바뀌거나 `exit`로 내릴 때까지 무대에 남으므로 매 줄 적지 않아도 된다(예전처럼 매 줄 적어도 같은 결과). 항목은 `char`(캐릭터 id, 필수), `pose`(스탠딩 파일명의 `<pose>_<expr>`, 예: `"default_smile"` → `kai_default_smile.png`, 선택. 없으면 무대에 있는 동안 마지막에 준 `pose`가 이어진다), `pos`(예전 표기, 이제 무시: 자리는 게임이 정한다 — 1명 가운데, 2명 왼쪽·오른쪽, 3명 왼쪽·가운데·오른쪽, 나온 순서). 말하는 인물 말고는 어둡게 보인다. 최대 3명(넷째가 오르면 가장 오래 말하지 않은 인물이 내려감). |
| `exit` | 배열 | 선택 | 이 줄에서 무대에서 내리는 캐릭터 id 목록. `"*"`는 전원. |
| `choice` | 배열 | 선택 | 선택지. 최대 3개(ui-direction §3.11). 항목은 `text`(필수), `goto`(이 대본 안의 줄 번호, 0부터, 필수), `set`(켤 플래그 목록, 선택), `affection`(`{ "char": id, "delta": 숫자 }`, 선택) |
| `end` | `true` | 선택 | 이 줄을 보고 장면을 끝낸다. 마지막 줄은 없어도 끝난다 |
| `music` | 소리 이름 | 선택 | 이 줄부터 트는 음악(md `[음악: 이름]`). `""`이면 음악을 끈다(`[음악: 끄기]`). 다음 `music`이 있는 줄까지 이어지고, 실제로 읽은 줄 순서를 따른다(`bg`처럼). 읽은 줄에 하나도 없으면 이야기 화면의 곡(`data/sounds.json` `story`). 소리 이름(영문 소문자·숫자를 `_`로 이음)이 아니면 무시한다 (통합 할 일 13) |
| `sfx` | 소리 이름 배열 | 선택 | 이 줄이 나올 때 한 번씩 내는 효과음(md `[효과음: 이름]`). 건너뛰는 동안과 건너뛰기가 멈춘 줄에서는 나지 않는다 |
| `screen` | `"shake"`·`"flash"` 배열 | 선택 | 이 줄이 나올 때 화면을 흔들거나(`[화면: 흔들림]`, 메뉴의 「화면 흔들림」이 꺼져 있으면 흔들지 않음) 하얗게 번쩍인다(`[화면: 번쩍]`). 건너뛸 때는 없다 |

`music`·`sfx`·`screen`은 틀린 값이어도 팩을 버리지 않고 그 값만 무시한다(`src/core/story.ts`의 `musicAt`, `lineSfx`, `lineScreen`). 예전 APK는 세 칸을 모른 채 무시하고, 대본 지문(`scriptHash`)은 새 APK에서 이 세 칸을 빼고 계산한다.

`bg`·`cg` 유지와 CG 닫기는 스토리 화면(Task 13, `src/core/story.ts`의 `stageAt`)이 이 표대로 처리한다. 유지는 **실제로 읽은 줄 순서**를 따른다. 선택하지 않은 갈래에 적힌 `bg`·`cg`는 화면에 영향을 주지 않는다. 그림 키는 같은 이름의 그림(텍스처)이 로드되어 있으면 그 그림으로, 아니면 임시 그림으로 그려진다(성인 장면의 `cg`는 키 이름을 적은 판, 이야기 장면의 `cg`는 띄우지 않고 배경과 스탠딩을 그대로 보여 준다, `bg`는 그려 둔 장소)(`src/ui/art.ts`). 스탠딩 키는 `<char>_<pose>`이고, `pose`가 없으면 `<char>_default_neutral`이다.

**주인공 이름**(R24): 주인공은 플레이어가 이름을 짓는 빈 인물이다. 대본에는 이름 대신 `{{user}}`를, 호칭 대신 `{{title}}`을 쓰면 화면에 보일 때 바뀐다. `text`, `speaker`, 선택지 `text` 어디에나 쓸 수 있다. 이름을 아직 짓지 않았으면 `{{user}}`도 호칭으로 보인다. 주인공이 말하는 줄은 `"speaker": "{{user}}"`이고, 이름표에 이름과 함께 호칭이 작게 붙는다. **바로 뒤에 조사를 붙이지 않는다**(이름의 받침에 따라 은/는, 이/가가 바뀐다): `"왔구나, {{user}}."`, `"{{title}} 일지"`처럼 쉼표·마침표·띄어쓰기 뒤에서 끊는다. 글자 수(4.3)는 이름이 들어갈 자리를 최대 이름 길이(`playerNameMax`, 8자)로 잡고 센다.

### 4.2 예: 3.1 대본을 변환한 결과

줄 번호(0부터)는 설명용이다. JSON에는 쓰지 않는다. 0 배경 / 1 카이 / 2 선택 / 3 갈래 A / 4 갈래 A 끝 / 5 갈래 B / 6 갈래 B 끝.

```json
[
  { "text": "해가 진 뒤의 단련장. 불은 하나만 켜져 있다.", "bg": "bg_forge_night" },
  { "speaker": "카이", "text": "왔구나. 오늘은 늦었네.", "portrait": [ { "char": "kai", "pose": "default_smile", "pos": "left" } ] },
  {
    "speaker": "카이",
    "text": "한 판 더 할래, 아니면 쉬었다 갈래?",
    "portrait": [ { "char": "kai", "pose": "default_neutral", "pos": "left" } ],
    "choice": [
      { "text": "한 판 더 하자.", "goto": 3, "set": ["ch1_spar_more"], "affection": { "char": "kai", "delta": 2 } },
      { "text": "오늘은 쉬자.", "goto": 5 }
    ]
  },
  { "speaker": "카이", "text": "좋아. 이번엔 안 봐준다.", "portrait": [ { "char": "kai", "pose": "default_smile", "pos": "left" } ] },
  { "text": "두 사람은 늦게까지 땀을 흘렸다.", "cg": "cg_ch1_spar_01", "end": true },
  { "speaker": "카이", "text": "그래, 내일 보자.", "portrait": [ { "char": "kai", "pose": "default_neutral", "pos": "left" } ] },
  { "text": "단련장의 불이 꺼졌다.", "end": true }
]
```

### 4.3 지킬 것

- **줄 번호는 배열 순서이고 0부터 센다.** 중간에 줄을 끼우면 뒤 번호가 밀리므로 모든 `goto`를 다시 확인한다.
- 선택지가 있는 줄에는 `end`를 넣지 않는다. 선택이 먼저 처리된다.
- **일반 줄에는 `goto`가 없다.** 그래서 갈래가 다시 합쳐지는 구조는 만들 수 없다. 두 가지 방법이 있다.
  - 갈래마다 `end`로 끝낸다(4.2 예).
  - 효과만 다르게 하고 두 선택지를 같은 줄로 보낸다(기본 팩 `ch1_intro`는 두 선택지 모두 `goto: 3`).
  - 합쳐지는 구조가 꼭 필요하면 Claude에게 형식 확장을 요청한다.
- 선택지의 `set`·`affection`은 진행하면서 모아 두었다가 진행 상태에 반영한다.
- **글자 수**는 UTF-16, 즉 JavaScript `string.length`로 센다. 한글, 영문, 띄어쓰기, 문장부호는 1자, 이모지는 2자다. 이모지는 쓰지 않는다.

| 위치 | 최대 | 권장 | 넘으면 |
|---|---|---|---|
| `text` (대사 한 페이지) | **120** | 80 이하 | 문장 경계에서 줄을 나눈다(같은 `speaker`·`portrait`) |
| `speaker` (이름표) | 8 | 4 이하 | 줄인다 |
| `choice[].text` (선택지) | 30 | 20 이하 | 줄인다 |

- 지금 검사기는 글자 수를 보지 않는다. 직접 지킨다.
- 문장부호: 말줄임은 `…`(한 글자), 대시는 `—`, 작품 안의 고유명은 「」, 인용은 “”. 곧은 따옴표 `"`는 JSON에서 `\"`로 써야 하니 피한다.
- 문장 안에 줄바꿈 문자를 넣지 않는다. 대사창이 어절 단위로 자동 줄바꿈한다.

## 5. 장면 정의 = `SceneDef`

장면 정의는 `scenes`에 들어간다. 대본을 해금 조건, 완료 보상과 묶는다.

| 필드 | 필수 | 뜻 |
|---|---|---|
| `id` | 필수 | 장면 id. **`scenes`의 키와 같게** 쓴다 |
| `kind` | 필수 | `"story"`(이야기), `"adult"`(결속 장면) 또는 `"episode"`(토벌 뒤 이벤트 장면, `episode.type`이 `story`·`place`·`attack`) |
| `char` | 선택 | 주인공 캐릭터 id. 갤러리 캐릭터 필터에 쓴다. 결속 장면과 습격 이벤트(`episode.type` `"attack"`)는 처음 끝까지 보면 이 동료의 히트가 0이 된다(아래 "처음 끝까지 보면 히트가 풀리는 장면"). 습격 이벤트는 꼭 적는다 |
| `episode` | 선택 (`kind` `"episode"`에만) | `{ "type": "story"·"place"·"attack", "runs"?: [토벌 id], "place"?: 장소 이름, "cast"?: [함께 출격해야 하는 동료] }`. 어느 토벌 뒤에 뜨는지 정한다(`runs`의 토벌, 또는 `stage`가 `place`인 토벌). 없으면 토벌 뒤에는 뜨지 않고 회상에만 있다. 습격은 `char`가 있어야 한다. 이벤트는 `onComplete.statBonus`를 줄 수 없고 장 노드가 될 수 없다 |
| `stage` | 선택 | 성인 장면 단계(1 = 짧고 가벼운, 2 = 더 길고 강한, 3 = 그 동료 전담 의뢰 뒤, 통합 14; 사양서 §8, `docs/superpowers/specs/2026-12-30-commissions-design.md`) |
| `requires` | 필수 | 해금 조건 목록. **모두** 충족해야 열린다. 없으면 `[]` |
| `script` | 필수 | `scripts`의 대본 키 |
| `onComplete` | 필수 | 처음 끝까지 봤을 때 **한 번만** 붙는 보상. 갤러리에서 다시 봐도 또 붙지 않는다. 없으면 `{}`. 항목: `statBonus`(`{ "char", "mods": { "atk": 3 } }`, 영구 능력치), `setFlags`(켤 플래그 목록), `affection`(`{ "char", "delta" }`), `heat`(동료의 히트를 올리거나 내림, 아래 "히트 바꾸기") |

**조건 종류 (`Condition`)**

| `kind` | 형식 | 충족 조건 | 검사기가 확인하는 것 |
|---|---|---|---|
| `quest` | `{ "kind": "quest", "id": "q_ch1_hunt1" }` | 그 퀘스트 완료 | 어떤 토벌(`runs`)의 `completesQuest`에 그 id가 있어야 한다 |
| `stat` | `{ "kind": "stat", "char": "kai", "stat": "atk", "gte": 25 }` | 캐릭터의 실제 능력치(업그레이드·장면 보너스 포함)가 `gte` 이상 | 캐릭터가 있어야 한다. `stat`은 `hp` `atk` `def` `spd` `crit` `reflect` 중 하나. `gte`는 숫자 |
| `affection` | `{ "kind": "affection", "char": "kai", "gte": 10 }` | 호감도가 `gte` 이상 | 캐릭터가 있어야 한다. `gte`는 숫자 |
| `flag` | `{ "kind": "flag", "id": "ch1_spar_more" }` | 그 플래그가 켜짐 | 어딘가(장면의 `onComplete.setFlags` 또는 선택지의 `set`)에서 켜는 플래그여야 한다 |
| `sceneSeen` | `{ "kind": "sceneSeen", "id": "ch1_intro" }` | 그 장면을 봤음 | 그 장면이 있어야 한다 |
| `level` | `{ "kind": "level", "char": "taeho", "gte": 10 }` | 캐릭터의 레벨(토벌 경험치, 기본 레벨 곡선)이 `gte` 이상 | 캐릭터가 있어야 한다. `gte`는 숫자. **APK 기본 데이터 전용** |
| `clear` | `{ "kind": "clear", "run": "ch1_hunt1", "gte": 3 }` | 그 토벌을 `gte`번 이상 이김(재대결은 따로 센다) | 토벌이 있어야 한다. `gte`는 숫자. **APK 기본 데이터 전용** |
| `medal` | `{ "kind": "medal", "run": "ch1_hunt1", "gte": 3 }` | 그 토벌에서 한 번이라도 딴 메달이 `gte`개 이상 | 토벌이 있어야 한다. `gte`는 숫자. **APK 기본 데이터 전용** |

이 여덟 가지 말고 다른 `kind`는 오류다(영영 풀리지 않는 자물쇠가 되기 때문이다). `level`, `clear`, `medal`은 통합 할 일 15(2026-12-30)에 더했다. 그 전 APK는 이 셋을 모르므로 R2에 올리는 팩(대본·시즌 파일)에 쓰면 그 APK가 팩 전체를 거절한다. 새 APK가 다 퍼질 때까지 APK에 들어가는 `data/base/`에만 쓴다.

예: 4.2 대본을 쓰는 장면

```json
{
  "ch1_spar": {
    "id": "ch1_spar",
    "kind": "story",
    "char": "kai",
    "requires": [ { "kind": "sceneSeen", "id": "ch1_intro" } ],
    "script": "ch1_spar",
    "onComplete": { "affection": { "char": "kai", "delta": 1 }, "setFlags": ["ch1_spar_done"] }
  }
}
```

**히트 바꾸기 (`onComplete.heat`)**

히트는 케어 방의 동료 게이지다(0~과열 한도 `data/config.json`의 `overheatAt`, 저장 칸 이름은 옛 이름 `fatigue`). 전투의 열기와는 다른 것이다. 세계관 규칙은 `design/world-rules.md`에 있다.

- 두 가지로 적을 수 있다. 바꿀 동료가 하나면 객체 하나, 여럿이면 목록으로 적는다. 예전 형식(객체 하나)도 그대로 읽는다.

```json
"onComplete": { "heat": { "char": "taeho", "delta": 100 } }
```

```json
"onComplete": { "heat": [ { "char": "taeho", "delta": 100 }, { "char": "ijun", "delta": -100 } ] }
```

- `delta`는 정수다. 양수는 히트를 올리고(과열 한도에 닿으면 과열이 된다), 음수는 내린다(다른 점화자가 풀어 준 것).
- 장면을 **처음 끝까지 봤을 때 한 번만** 적힌 순서대로 하나씩 더한다. 하나 더할 때마다 0과 과열 한도 사이에서 멈춘다. 그래서 과열 한도가 100일 때 50에서 `+90`, `-30`을 차례로 더하면 100에서 한 번 멈춘 뒤 70이 된다.
- 다시 보기(회상, 과열 진정의 다시 보기·빨리 보기), 대체 장면(콘텐츠를 받아야 열리는 장면), 중간에 나가기는 히트를 바꾸지 않는다.
- 결속 장면과 동료 한 명의 이벤트 장면이 끝난 뒤 뜨는 보상 판은 실제로 바뀐 만큼만 동료마다 한 줄씩 보여 준다(예: `백이준 히트 −34`, 빼기는 케어 버튼처럼 빼기 기호 `−`로 적는다). 편성 화면에서 강화로 장면이 열릴 때 뜨는 「새 결속 장면」 창은 같은 것을 한 줄에 이어 보여 준다. 둘 다 그 장면이 풀어 주는 동료의 히트가 0보다 크면 `강태호 히트 0` 같은 해소 줄도 붙인다. 이미 0인 동료를 내리거나 과열인 동료를 올리면 아무것도 바뀌지 않으므로 줄이 없다. 이야기 장면에는 보상 판이 없다.
- 예: 「첫 과열」(`ch1_firstheat`)은 위의 목록을 쓴다. 태호가 이준을 화면 밖에서 풀어 주므로 이준은 0이 되고, 태호는 자기 열을 풀지 못한 채 과열로 남는다. 이어지는 「강태호 · 1단계」를 처음 끝까지 보면 태호의 히트가 0이 된다.

**처음 끝까지 보면 히트가 풀리는 장면**

- 결속 장면(`kind` `"adult"`)과 습격 이벤트(`kind` `"episode"`, `episode.type` `"attack"`)를 **처음 끝까지 보면** 그 장면 `char`의 히트가 0이 된다. 어느 화면에서 열든 같다. 습격 이벤트는 변이체에게 덮쳐져 쌓인 히트를 그 이벤트 안에서 풀어 주기 때문이다. 풀어 주는 쪽이 다른 동료여도 그 동료의 히트는 바꾸지 않는다.
- 이 해소가 먼저이고, 그다음 `onComplete.heat`를 더한다.
- 그래서 이런 장면은 자기 `char`의 히트를 `onComplete.heat`로 **올리면 안 된다**(검사 오류, 7.1). 음수는 괜찮지만 이미 0이라 바뀌는 것이 없다. 다른 동료의 히트는 올려도 내려도 된다.
- 장소 이벤트, 이야기 이벤트, 이야기 장면은 `onComplete.heat`로 적은 것만 바뀐다.

장면을 장(chapter)의 흐름에 넣으려면 `chapters.<id>.nodes`에 `{ "id": "n21", "type": "scene", "ref": "ch1_spar", "requires": [] }`를 추가한다(노드 `id`는 그 장에서 겹치지 않게). 로비의 장 목록은 줄이 넘치면 끌어서 넘겨 본다(`ch1`은 19줄, 끝의 셋이 전담 의뢰; 의뢰 줄은 그 동료가 합류한 뒤에만 보인다). 새 노드는 이야기 노드 뒤, 결속 장면 노드 앞에 붙인다(앞에 끼우면 뒤의 '몇 화' 번호가 바뀐다). 검사(7절)는 노드 수를 보지 않는다. 수위 없는 장면이면 Claude에게 맡겨도 된다.

## 6. 성인 팩 = `pack.json`

### 6.1 합치는 규칙 (`mergePacks`)

- 앱은 **기본 팩(`data/base`) → 성인 팩** 순서로 합친다.
- `characters` `skills` `enemies` `augments` `runs` `scenes` `chapters` `scripts` `scriptTitles` `scriptTeasers` `events`는 **같은 id면 뒤 팩의 것이 통째로 이긴다.** 필드 일부만 덮는 것이 아니다. 장면 하나를 덮으려면 그 장면의 모든 필드를 다시 적는다.
- `upgrades`는 `stat`이 같으면 바꾼다. `id`·`version`은 마지막 팩의 값을 쓴다.
- **`pack.json`에는 모든 칸을 적는다. 비어 있어도 지우지 않는다.** 특히 `"upgrades": []`가 빠지면 합치기에서 오류가 난다. `scriptTitles`, `scriptTeasers`, `events`만은 없어도 된다.
- `scriptTitles`(선택)는 대본 키별 장면 제목이다(`{ "ch1_intro": "발령" }`). 직접 적지 않아도 된다: 배포 때 올린 md 대본의 제목 줄(「」 안 글, 다음 대본은 `## 제목`)이 그 대본의 제목으로 들어간다. 게임은 장에 있는 이야기 장면을 `제1장 1화 「발령」`처럼, 장에 없는 장면은 장면의 `title`이 없을 때 이 제목으로 보여 준다. 예전 APK는 이 칸을 모른 채 무시한다.
- `scriptTeasers`(선택)는 대본 키별 한 줄 예고다(`{ "taeho_adult_1": "새벽 훈련실, 태호가 오늘은 문을 잠그지 않았다." }`). 이것도 직접 적지 않아도 된다: 배포 때 올린 md 대본 머리말의 `- 예고: …` 줄이 그 파일 첫 대본의 예고로 들어간다(비었거나 `✎`가 남은 줄은 넣지 않는다). 회상은 잠긴 결속 장면 카드에 흐린 그림과 함께 이 예고를 두 줄까지 보여 준다(설정 "잠긴 장면 예고"를 숨기기로 하면 안 보인다). 글이 아닌 값은 그 카드에 예고가 없는 것과 같고, 팩 검사에서 팩을 막지 않는다. 예전 APK는 이 칸을 모른 채 무시한다.

### 6.2 가장 작은 성인 팩 예

기본 팩의 `kai_adult_1` 장면이 저장소 밖의 새 대본(`kai_adult_1_full`)을 쓰도록 바꾼다. `requires`와 `onComplete`는 기본 팩 값을 그대로 옮겨 적었다(6.1: 통째로 바뀌므로).

```json
{
  "id": "adult",
  "version": "1.0.0",
  "characters": {},
  "skills": {},
  "enemies": {},
  "augments": {},
  "runs": {},
  "scenes": {
    "kai_adult_1": {
      "id": "kai_adult_1",
      "kind": "adult",
      "char": "kai",
      "stage": 1,
      "requires": [
        { "kind": "quest", "id": "q_ch1_hunt1" },
        { "kind": "affection", "char": "kai", "gte": 10 }
      ],
      "script": "kai_adult_1_full",
      "onComplete": { "statBonus": { "char": "kai", "mods": { "atk": 3 } } }
    }
  },
  "chapters": {},
  "upgrades": [],
  "scripts": {
    "kai_adult_1_full": [
      { "text": "[성인 장면 지문]", "cg": "cg_kai_adult_1_01" },
      { "speaker": "카이", "text": "[성인 장면 대사]" },
      { "speaker": "카이", "text": "[성인 장면 대사]", "cg": "cg_kai_adult_1_02" },
      { "text": "[성인 장면 끝]", "end": true }
    ]
  }
}
```

- 더 간단한 방법도 있다. 대본 키를 그대로 두고 `scripts.kai_adult_1`만 넣으면 기본 팩의 더미 대본이 통째로 바뀐다. 이때 `scenes`는 `{}`로 둔다.
- **결속 장면마다 대본을 팩에 넣는다.** 받은 팩이 대본을 주지 않는 결속 장면은 저장소의 더미 대본뿐이라, 게임이 "콘텐츠를 받으면 열립니다"로 잠그고 기록하지 않는다(회상, 챕터 목록, 이벤트 화면, 과열 진정 모두). 팩을 아직 받지 않았거나 시작할 때 못 읽은 기기도 같다. 받은 팩이 대본을 주는 장면이 그 팩 없이 켜졌을 때 저장소 사본과 다르면 "받은 콘텐츠를 읽으면 열립니다"로 잠긴다(`src/core/standIn.ts`). 서버가 없는 개발·웹 빌드는 모든 장면을 그대로 튼다.
- `id`는 manifest의 `packId`와, `version`은 manifest의 `version`과 같게 맞춘다.

### 6.3 시즌 이벤트 (`events`)

팩에는 선택 칸 `events`(시즌 이벤트, id별)가 더 있다. 없어도 되고, 위의 "모든 칸을 적는다"에 들지 않는다. 예전 APK는 이 칸을 무시한다.

- 시즌은 보통 `pack.json`에 직접 쓰지 않고, 시즌 하나를 파일 하나(`funch/upload/seasons/<id>.json`)로 올린다. 배포 작업이 `pack.json`에 더한다. 이미 있는 id를 또 쓰면 배포가 멈춘다.
- 형식, 규칙, 완전한 예, 배포 오류 문장은 [09 지침서](09-season-events.md)에 있다.
- 이벤트는 아래 7절의 `validatePack`이 아니라 따로 검사한다(09 지침서 9절). 앱은 잘못된 이벤트 하나만 빼고 팩은 그대로 쓴다. 배포 작업은 잘못된 이벤트가 하나라도 있으면 멈춘다.

## 7. 검사 규칙 (`validatePack`) — 쉬운 말로

앱은 **기본 팩과 성인 팩을 합친 결과**를 검사한다(앱 시작 시 연결은 Task 12). 그래서 성인 팩은 기본 팩의 캐릭터와 퀘스트를 그대로 가리킬 수 있다.

### 7.1 검사하는 것 (어기면 오류)

| 어디 | 규칙 |
|---|---|
| 모든 항목(대본 빼고) | `id`는 그 항목의 키와 같은 글이어야 한다(`"scenes": {"kai_adult_1": {"id": "kai_adult_1", ...}}`). 장면·캐릭터 `id`는 저장에 그대로 들어간다 |
| 캐릭터 | `base`의 6개 능력치가 모두 숫자(`hp`는 0보다 크고 나머지는 0 이상. `"100"`처럼 따옴표 친 글자는 안 됨). `skills`의 스킬이 있어야 한다. 복장 `id`는 글이고, 복장 `requires`의 조건이 5절 조건 규칙에 맞아야 한다 `learns`(레벨이나 강화로 배우는 스킬 `{ "skill", "level" 또는 "trained" }`)의 스킬이 있어야 하고 이미 가진 스킬이면 안 된다. 시작 스킬과 합쳐 4개까지. `traits`(특성)는 목록이고, 항목마다 `id`·`name`·`text`가 비어 있지 않은 글이어야 한다(빠지면 편성 화면이 열리지 않는다). `perks`는 아래 증강과 같은 규칙, `resist`는 속성 이름에 줄어드는 비율 |
| 스킬 | `kind`에 맞는 `target`만: `damage`는 `enemy`·`allEnemies`, `heal`·`guard`는 `ally`·`self`. `power`는 0 이상 숫자, `cooldown`은 0 이상 정수 선택 필드: `type`은 `strike`·`rush`·`grip`, `element`는 `fire`·`metal`·`claw`, `heat`는 정수(양수는 모으고 음수는 쓴다), `breaks`·`hits`·`counter`·`drain`은 0 이상 숫자 |
| 적 | `base`는 캐릭터와 같은 규칙. `pattern`이 비어 있지 않고, 그 스킬이 있어야 한다 선택 필드: `weak`은 공격 유형 목록, `posture`는 0 이상 정수, `rage.at`은 0과 1 사이, `rage.pattern`은 비어 있지 않고 그 스킬이 있어야 한다 |
| 토벌 | `battles`가 1판 이상, 판마다 적이 1~3마리이고(화면에 나란히 설 수 있는 수) 그 적이 있어야 한다. `augmentChoices`는 0~3 정수(0이면 증강 고르기를 건너뜀). `rewards.exp`·`rewards.currency`는 0 이상 숫자. `completesQuest`는 글. `next.scene`(이긴 뒤 결과 화면의 「이야기 계속」이 여는 장면, 처음 한 번)은 있는 장면이어야 하고, `intro.scene`(파티 화면의 출격이 토벌보다 먼저 한 번 트는 장면, 끝나면 토벌이 시작되고 나가면 파티 화면으로 돌아감)은 있는 이야기(`story`) 장면이어야 하고, 그 장면의 `onComplete.heat`는 히트를 올리면 안 된다(끝나자마자 출격하므로, 동료가 과열되면 토벌이 시작되지 않거나 그 동료가 말없이 빠진다). `fixed`(고정 출격 동료)는 아래 장(chapter) 줄과 같은 규칙이다. `commission`(그 동료의 전담 의뢰, 통합 할 일 14: 본편 밖이라 로비 주 버튼(그 다시 토벌 포함)·본편 칸 수에 들지 않고, 장 목록 줄 종류는 「의뢰」, 제목은 "<토벌 이름> 의뢰")은 있는 캐릭터 id이고 그 토벌의 `fixed`에 들어 있어야 한다. 이 필드를 모르는 옛 APK는 의뢰를 보통 토벌로 보므로, 의뢰는 APK 기본 데이터(`data/base/`)에만 둔다. 선택 필드 `stage`(장소 그림 `gym`·`redevelopment`·`dorm`·`sauna`·`ballpark`, 그림이 없는 `old_ring`은 체육관으로 그림), `openingPick`(첫 판 전에 증강 고르기), `par`(속전속결 메달의 라운드 수)는 검사하지 않는다. 모르는 장소는 재개발 구역으로 보인다 |
| 강화(upgrades) | `stat`은 6개 능력치(`hp` `atk` `def` `spd` `crit` `reflect`) 중 하나. `perLevel`은 숫자, `costBase`·`costGrowth`는 0 이상 숫자, `maxLevel`은 0 이상 정수 |
| 증강 | `mods`는 6개 능력치 이름에 숫자 값. `mods`와 `perks`를 합쳐 3개까지(카드의 효과 줄 수). `tags`는 글 목록, `rarity`는 `common`·`rare`·`epic` `perks`(규칙 변화)는 `src/core/perks.ts`의 `PERK_KEYS`에 있는 이름에 숫자 값 |
| 장면 | `script`의 대본이 `scripts`에 있어야 한다. `char`, `onComplete.statBonus.char`, `onComplete.affection.char`의 캐릭터가 있어야 한다. `onComplete.statBonus.mods`는 6개 능력치 이름에 숫자 값, `onComplete.affection.delta`는 숫자(`"2"`처럼 따옴표 친 글자는 안 됨: 저장에 들어가 다음 실행에서 저장을 못 읽게 된다). `onComplete.setFlags`는 글 목록(`[1]`처럼 숫자면 같은 이유로 안 됨). `onComplete.heat`는 객체 하나 또는 목록이고, 항목마다 캐릭터가 있어야 하고 `delta`는 정수(목록이면 오류 자리에 번호가 붙는다: `onComplete.heat[1].delta`). 결속 장면과 습격 이벤트는 처음 볼 때 자기 `char`의 히트를 풀어 주므로, `onComplete.heat`의 어느 항목도 그 `char`에 양수를 더하면 안 된다. `requires`가 조건 규칙에 맞아야 한다. `episode`는 `kind` `"episode"`인 장면만 가질 수 있고 객체여야 한다. `episode.type`은 `story`·`place`·`attack` 중 하나, `runs`는 있는 토벌 목록, `place`는 비어 있지 않은 글, `cast`는 있는 캐릭터 목록이고 같은 동료가 두 번 나오면 안 된다. 습격(`attack`)은 `char`가 있어야 한다. 이벤트 장면은 `onComplete.statBonus`를 줄 수 없다(능력치는 결속 장면만 올린다) |
| 장(chapter) | 노드 `ref`: `scene`은 장면, `run`은 토벌, `interact`는 캐릭터가 있어야 한다(`minigame`은 검사하지 않음). 그 밖의 `type`은 안 된다. 이벤트 장면(`kind` `"episode"`)은 노드가 될 수 없다(토벌 뒤와 회상에서만 본다). 노드 `requires`와 `nextRequires`가 조건 규칙에 맞아야 한다. `fixed`(고정 출격 동료)는 있는 캐릭터 목록이고 3명까지, 같은 동료가 두 번 나오면 안 된다 |
| 대본 | 1줄 이상. 줄마다 `text`는 글, `speaker`·`direction`은 글, `bg`·`cg`는 글 또는 `null`, `end`는 true/false, `portrait`는 자리(`left` `center` `right`)가 있는 캐릭터 목록. 한 줄의 선택지는 3개까지, 선택지마다 `text`는 글, `set`은 깃발 목록, `affection`은 캐릭터와 숫자 `delta`. 선택지 `goto`와 줄 `goto`가 정수이고 0 이상, 대본 줄 수 미만이어야 한다. 선택지 `affection.char`의 캐릭터가 있어야 한다. 0번 줄에서 닿는 모든 줄이 끝에 닿을 수 있어야 한다(빠져나갈 길 없는 반복은 오류) |

오류 문장은 이런 모양이다:

```text
scenes.kai_adult_1.script: unknown script 'kai_adult_1_ful'
scripts.kai_adult_1_full.choice.goto: out of range 9
scripts.kai_adult_1_full: line 4 never reaches an end
scenes.kai_adult_1.onComplete.statBonus.mods: 'atk' is not a number
scenes.ch1_firstheat.onComplete.heat[1].delta: not a whole number
scenes.kai_adult_1.onComplete.heat[0]: its first view releases 'kai', so it adds him no 히트
```

내려받은 새 팩이 이 검사를 통과하지 못하면 업데이트는 `invalid`로 끝나고, 지금 쓰던 팩과 파일이 그대로 남는다.

### 7.2 검사하지 않는 것 (직접 확인)

- 글자 수(4.3)
- 그림 파일이 실제로 있는지
- JSON 문법. 깨진 `pack.json`은 앱이 통째로 무시하고 기본 팩만으로 실행된다

### 7.3 Claude에게 구조 검사 받기 (대사를 가린 사본으로)

수위 있는 글은 Claude에게 보내지 않는다. 대신 **대사를 가린 사본**을 만들어 보낸다. Claude가 기본 팩과 합쳐 `validatePack`을 돌려 준다.

1. `pack.json`을 복사한다(원본은 그대로 둔다).
2. VS Code 등에서 복사본을 열고, 찾기/바꾸기에서 정규식을 켠다.
   - 찾기: `"text"\s*:\s*"(?:[^"\\]|\\.)*"`
   - 바꾸기: `"text": "[성인 장면 대사]"`
   - 모두 바꾸기. 선택지 글도 같이 가려진다.
3. 남은 글에 수위 있는 내용이 없는지 눈으로 확인한 뒤 Claude에게 보낸다.

## 8. 배포 서버에 올리기

> **지금은 06 문서의 방식을 쓴다.** 배포 서버는 Cloudflare R2이고, 사용자는 `pack.json`, 그림, 소리를 버킷의 `funch/upload/`에 올리기만 한다. `manifest.json`과 sha256은 배포 작업이 만든다(`.github/workflows/content.yml`). 아래 8.1–8.5는 배포 작업이 지키는 규칙이자, 다른 서버에 손으로 올릴 때의 방법이다.

### 8.1 서버 구조

```text
<contentBaseUrl>/manifest.json
<contentBaseUrl>/pack.json
<contentBaseUrl>/cg/cg_kai_adult_1_01.png
<contentBaseUrl>/cg/cg_kai_adult_1_02.png
```

- `contentBaseUrl`은 APK 빌드의 서버 주소(비밀값 `R2_PUBLIC_URL`)에 `meta.contentPath`(`funch/live`)를 붙인 것이다. `data/config.json`의 `meta.contentBaseUrl`을 채우면 그 주소가 먼저다(시험 서버용). 둘 다 없으면 업데이트가 꺼진다. 예를 들어 `https://example.com/funch/adult`이면 앱은 `https://example.com/funch/adult/manifest.json`을 받고, 파일은 `https://example.com/funch/adult/<path>`에서 받는다. 끝의 `/`는 무시한다.
- **URL에 비밀번호나 토큰을 넣지 않는다.** 앱 안에 들어가 누구나 볼 수 있다.
- 서버는 HTTPS 정적 파일 서버면 된다. 성인 콘텐츠를 허용하는 호스팅인지 약관을 확인한다. 안드로이드 앱은 앱 안의 통신 기능으로 받아 CORS가 필요 없다. 웹 판에서 받으려면 서버가 CORS 헤더를 보내야 한다(06 문서 5절).
- 앱 안에서는 파일 내용이 `packs/<packId>/files/<sha256>`에 한 번씩만 저장되고, `packs/<packId>/manifest.json`(설치 목록)이 지금 쓰는 버전과 파일마다의 자리(`at`)를 적는다. 새 버전은 `packs/<packId>/next.json`(받아 둔 목록)으로 기다리다가 다음 시작 때 설치 목록이 된다. 예전 빌드가 `packs/<packId>/<version>/<path>`에 설치한 파일은 옮기지 않고 그 자리에서 읽는다(06 문서 5절).

### 8.2 `manifest.json` 필드

| 필드 | 규칙 | 예 |
|---|---|---|
| `packId` | 영문, 숫자, `_`, `-`만 | `"adult"` (`pack.json`의 `id`와 같게) |
| `version` | `숫자.숫자.숫자` (`v`나 `-beta` 같은 것을 붙이지 않는다) | `"1.0.0"` |
| `minAppVersion` | `숫자.숫자.숫자`. 이 팩을 읽을 수 있는 가장 낮은 앱 버전 | `"0.1.0"` (지금 앱은 `config.json`의 `meta.appVersion` = 0.1.0) |
| `files[]` | 서버에 올린 파일 전부. `manifest.json` 자신은 뺀다. **`pack.json`은 꼭 들어 있어야 한다** | 아래 |
| `files[].path` | 경로 규칙(아래) | `"cg/cg_kai_adult_1_01.png"` |
| `files[].sha256` | **64자리 소문자** 16진수 | 8.4로 계산 |
| `files[].size` | 바이트 수(0 이상 정수) | 8.4로 계산 |

**경로 규칙** (앱이 검사한다. 하나라도 어기면 서버 manifest 전체를 무시한다)
- 상대 경로이고 구분은 `/`다. 역슬래시(`\`)는 쓰지 않는다.
- 맨 앞에 `/`를 쓰지 않는다. `..`나 `.`인 칸이 없어야 한다. 빈 칸(`//`, 끝의 `/`)도 없어야 한다.
- `manifest.json`이라는 경로는 쓸 수 없다.
- 같은 경로가 두 번 나오면 안 된다.
- 권장: 영문 소문자, 숫자, `_`, `-`, `.`만 쓴다. 한글과 띄어쓰기는 쓰지 않는다.

### 8.3 앱이 업데이트하는 방식 → 올리는 순서

1. 앱 시작 시 `manifest.json`을 받는다.
2. `minAppVersion`이 앱 버전보다 높으면 "앱 업데이트 필요"로 멈춘다.
3. 설치된 팩과 `packId`가 같고 `version`이 같거나 낮으면 아무것도 하지 않는다.
4. 더 높으면 sha256이 바뀐 파일만 받고, 나머지는 기기에 있는 것을 다시 쓴다.
5. 파일마다 크기와 sha256을 확인한다. **하나라도 틀리면 새 버전을 버리고 기존 팩으로 그대로 실행한다.**

그래서 올릴 때는:

- **파일을 하나라도 바꾸면 `version`을 올린다.** 같은 버전 번호를 다시 쓰지 않는다.
- **파일을 먼저 올리고 `manifest.json`은 마지막에 올린다.**
- FTP는 바이너리 모드로 올린다. 텍스트 모드는 줄바꿈을 바꿔 해시가 틀어진다.
- 앱은 `pack.json`과 `art/<sha 12자리>/<그림 키>.webp|png` 경로의 그림을 쓴다. 그림은 그 키의 텍스처가 되어, 앱에 든 같은 키의 그림보다 먼저 쓰인다(`src/core/distribution.ts` `packArt`).
- 소리는 `sound/<sha 12자리>/<소리 이름>.mp3|m4a|ogg` 경로다(`packSound`). 한 파일은 8 MiB까지이고, 화면마다 트는 음악의 이름은 `data/sounds.json`에 있다(06 문서 3절). 이 경로를 모르는 예전 APK는 받아서 보관만 한다.
- 다른 경로의 파일은 받아서 검사하고 보관만 한다.

### 8.4 sha256과 크기 구하기

**Windows (PowerShell)** — `Get-FileHash`는 **대문자**를 내놓으므로 반드시 `.ToLower()`로 소문자로 바꾼다.

```powershell
(Get-FileHash -Algorithm SHA256 .\pack.json).Hash.ToLower()
(Get-Item .\pack.json).Length
```

폴더 전체(팩 폴더에서 실행하면 `files` 줄이 한 줄씩 나온다):

```powershell
$root = (Get-Location).Path
Get-ChildItem -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
  if ($rel -ne 'manifest.json') {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $_.FullName).Hash.ToLower()
    '{ "path": "' + $rel + '", "sha256": "' + $hash + '", "size": ' + $_.Length + ' },'
  }
}
```

**macOS / Linux**

```sh
shasum -a 256 pack.json     # 앞의 64자가 해시(이미 소문자). Linux는 sha256sum pack.json 도 된다
wc -c < pack.json           # 크기(바이트)
```

폴더 전체:

```sh
find . -type f ! -name '.*' ! -path './manifest.json' | sed 's|^\./||' | sort | while read -r f; do
  h=$(shasum -a 256 "$f" | cut -d' ' -f1)
  s=$(wc -c < "$f" | tr -d ' ')
  printf '{ "path": "%s", "sha256": "%s", "size": %s },\n' "$f" "$h" "$s"
done
```

나온 줄을 `files` 배열에 붙여넣고, **마지막 줄 끝의 쉼표는 지운다.**

### 8.5 `manifest.json` 예

6.2의 `pack.json`만 올리는 경우다. 해시와 크기는 6.2 예시를 LF 줄바꿈, 끝 줄바꿈 1개로 저장한 파일 기준이다. **직접 만든 파일은 반드시 8.4로 다시 계산한다.** 저장 방식(CRLF, BOM)만 달라져도 값이 바뀐다.

```json
{
  "packId": "adult",
  "version": "1.0.0",
  "minAppVersion": "0.1.0",
  "files": [
    { "path": "pack.json", "sha256": "f0a551f502abdb2559240c6e729a9a10bde16b1d0f1a3fb3817356360958ff23", "size": 881 }
  ]
}
```

그림을 넣으면 `files`에 한 줄씩 더한다. 예: `{ "path": "cg/cg_kai_adult_1_01.png", "sha256": "…", "size": … }`

## 9. 바로 붙여넣을 요청문

### 9.1 GPT·Gemini — 평문 대본을 JSON으로 (수위 없는 대본)

```text
게임 대본을 JSON으로 바꿔 줘. 출력은 JSON 코드 블록 하나만, 설명은 쓰지 마.

[형식] 대본 한 편은 줄 객체의 배열이다. 줄 객체의 필드:
- "text": 문자열, 필수. 대사나 지문 한 페이지
- "speaker": 문자열, 화자가 있을 때만. 표시 이름 그대로(예: "카이")
- "bg": 배경 키, "cg": CG 키 — 적힌 줄에만. [CG 닫기]는 다음 줄에 "cg": ""
- {{user}}, {{title}}은 글자 그대로 둔다(바꾸지 마). 주인공이 말하는 줄은 "speaker": "{{user}}"
- "portrait": [ { "char": 캐릭터 id, "pose": 포즈_표정, "pos": "left" | "center" | "right" } ] — 등장 상태를 매 줄 반복. [등장 없음] 뒤에는 넣지 않는다
- "choice": [ { "text": 글, "goto": 도착 줄 번호, "set": [플래그], "affection": { "char": id, "delta": 숫자 } } ] — [선택]의 바로 앞 줄에 단다. set과 affection은 적혀 있을 때만
- "end": true — [끝]의 바로 앞 줄에
줄 번호는 배열 순서로 0부터 센다. @라벨은 그 다음 줄의 번호로 바꾼다.

[표기]
- "이름: 대사" = 화자 있는 줄, 콜론 없는 줄 = 지문
- [배경 키], [CG 키] = 다음 줄에 bg / cg, [CG 닫기] = 다음 줄에 "cg": ""
- [등장 char pose 위치, ...] = 위치는 왼쪽→left, 가운데→center, 오른쪽→right
- [선택] 아래 "- 글 → @라벨 | 플래그 a, b | 호감도 char ±n"
- @라벨, [끝], #대본 키(출력하지 않음)

[글 규칙] 글자 수는 UTF-16 기준(한글·띄어쓰기·문장부호 1자).
- text는 120자 이하(권장 80자 이하). 넘으면 문장 경계에서 같은 화자·같은 portrait의 연속 줄로 나눈다. 나눈 만큼 뒤 줄 번호와 goto를 다시 계산한다.
- speaker 8자 이하, 선택지 text 30자 이하.
- 말줄임은 …(한 글자), 대시는 —, 인용은 “”. 곧은 따옴표 "는 쓰지 마.
- 글의 내용은 한 글자도 바꾸지 마. 나누기만 해.
- 표기에 없는 키나 id를 지어내지 마.

[대본]
(여기에 3.1 표기법으로 쓴 대본을 붙여넣기)
```

### 9.2 성인 대본 — 자리표시로 변환하기

AI가 성인 대본 변환을 거절하면 이렇게 한다.

1. 대본 사본을 만들고, 수위 있는 대사와 지문을 **번호 붙은 자리표시**로 바꾼다. 예: `카이: [성인 장면 대사 001]`, `[성인 장면 지문 002]`
2. 그 사본을 9.1 요청문으로 변환한다. 구조(화자, CG, 선택지, goto)만 변환된다.
3. 받은 JSON에서 자리표시를 원래 글로 바꾼다. 번호가 겹치지 않으니 찾기/바꾸기로 하나씩 바꾸면 된다. 이 작업은 저장소 밖 작업 폴더에서 한다.
4. 글이 120자를 넘는 줄은 직접 나눈다(4.3).

### 9.3 goto 확인 요청 (9.1 바로 다음에)

```text
방금 만든 JSON에서 choice가 있는 줄마다, 선택지 글과 goto 번호, 그 번호 줄의 text 앞 15자를 표로 보여 줘. 줄 번호는 0부터.
```

표의 도착 줄이 대본의 `@라벨` 다음 줄과 같은지 확인한다.

---

## 출처 (2026-12-19 확인)

- [P1] Gemini 앱 정책 가이드라인 — https://gemini.google/policy-guidelines/
- [P2] TechSpot, "ChatGPT isn't getting spicier: OpenAI puts adult mode on indefinite hold"(2026-03-30) — https://www.techspot.com/news/111873-chatgpt-isnt-getting-spicier-openai-puts-adult-mode.html
