# 통합 할 일 15 (1): 토벌 기록, 메달 표시, 이긴 동료 호감도, 새 조건

2026-12-30, main ba61ceb 기준. 근거: 통합 할 일표 15("클리어 수·최소 라운드·메달 저장과 표시, 레벨·클리어·메달 조건, 소탕, 함께 이긴 동료 호감도, 레벨 6 뒤 특성"), 정하실 것 15(추천 "둘 다 예", 결정 칸 비어 있음 → 추천대로), 검토 문서 "FUNCH 통합 할 일 9~15번 검토"의 추천안("이기면 호감도 +1(메달을 다 따면 +2) … 메달은 ◆가 아닌 새 표시"), 비평 41(기호 하나에 뜻 하나)·75(메달 기록).

15번은 셋으로 나눠 올린다. 이 문서는 (1) 기록·메달 표시·호감도·새 조건이다. (2) 소탕, (3) 레벨 6 뒤 특성과 강화 줄은 따로 설계한다.

세계관([`design/world-rules.md`](../../../design/world-rules.md)): 담당관과 점화자는 함께 염을 걷어 내며 가까워진다. 담당관이 지휘해 함께 이긴 토벌은 동료와의 거리를 조금 좁힌다(케어 한 번 +4, 과열 진정 +6보다 작게).

## 1. 정한 것

1. **토벌 기록.** 토벌마다(실제로 나간 토벌의 id, 재개발 구역의 재대결은 그 자신의 id) 저장의 `hunts[runId]`에 세 칸을 더한다. 모두 선택 칸이고 `PROGRESS_VERSION`은 그대로다.
   - `clears`: 이긴 횟수.
   - `best`: 이긴 토벌 가운데 가장 적은 라운드(전투마다의 라운드를 모두 더한 값, 속전속결과 같은 셈). 라운드를 센 적이 없는 토벌(옛 빌드가 저장한 토벌을 이어 이긴 경우)은 바꾸지 않는다.
   - `medals`: 한 번이라도 딴 메달 id(`safe`, `swift`, `rally`)의 목록, 메달 순서대로.
   - 이긴 토벌은 기록이 없어도 새로 만든다(지금은 진 적이 있을 때만 `lost: 0`으로 고쳤다). 싸우고 진 토벌(전투 안에서 포기한 것도)은 지금처럼 `lost`만 세고, 전투 전에 포기한 토벌은 기록을 바꾸지 않는다.
   - 읽을 때는 너그럽게: 칸의 타입이 틀리면 없는 것으로 본다. 저장 검사(`isHunt`)는 지금처럼 `lost`만 엄격히 보고 새 칸은 검사하지 않는다(새 칸이 틀려도 저장 전체를 버리지 않는다).
2. **이긴 동료 호감도.** 이긴 토벌의 파티 동료 모두(쓰러진 동료도) 호감도 +1, 그 토벌에서 그 토벌의 메달을 모두 땄으면 +2. `data/config.json` `winAffection`(1), `winAffectionMedals`(2). 진 토벌은 없다.
3. **메달 표시.** 메달은 새 기호 별(★, `drawStar`)로 그린다. 결과 화면의 메달 판과 토벌 진행 화면의 메달 목표 두 곳만 바뀌고, ◆는 케어 기회·세트·장 진행·증강 줄에 그대로 남는다. 별은 메달에만 쓴다.
4. **결과 화면.**
   - 메달 판: 이번에 처음 딴 메달에는 판 왼쪽 위에 NEW 표.
   - 성장 판 머리 오른쪽(지금 "전투 전 포기 · 보상 없음"이 서는 자리): 이긴 토벌은 "클리어 n회 · 최고 n라운드". 이번에 최고 기록을 줄였으면 금색 "최고 기록 · n라운드"로 바뀐다(첫 클리어는 최고 기록이 아니라 그냥 첫 기록).
   - 동료 줄: 히트 줄 왼쪽에 "호감도 +1"(또는 +2).
5. **이야기 목록(장 목록).** 토벌 줄의 완료 상태가 "완료 · 클리어 n회 · 최고 n라운드"가 되고, 그 오른쪽에 그 토벌의 메달이 작은 별로(딴 적 있는 메달은 채운 별, 아직은 빈 별) 선다. 기록은 그 줄이 지금 내보내는 토벌(`huntRunId`, 재대결이 열렸으면 재대결)의 것이다.
6. **새 조건 세 가지.** 결속 장면, 장 노드, 합류, 이벤트 등 조건이 쓰이는 모든 곳에서 쓸 수 있다.
   - `{ kind: 'level', char, gte }`: 그 동료 레벨이 gte 이상. 글 "강태호 레벨 10 이상", 진행 막대 있음.
   - `{ kind: 'clear', run, gte }`: 그 토벌을 gte번 이상 이김. 글 "머슬팩토리 3번 클리어", 진행 막대 있음.
   - `{ kind: 'medal', run, gte }`: 그 토벌에서 딴 적 있는 메달이 gte개 이상. 글 "머슬팩토리 메달 3개", 진행 막대 있음.
   - 팩 검사: 동료와 토벌이 팩에 있어야 하고 gte는 수. **APK 기본 데이터에만 쓴다.** R2 팩(대본·시즌 파일)에 쓰면 이 종류를 모르는 옛 APK가 R2 팩 전체를 버린다. 이번 PR은 기본 데이터에도 아직 쓰지 않는다(쓰는 장면이 생길 때 그 PR에서).

## 2. 하지 않는 것

- 소탕과 특성: 15번의 (2)·(3).
- 처음 딴 메달의 추가 재화(비평 75): 할 일표 15가 옮겨 오지 않았다.
- 시즌 이벤트 허브의 토벌 줄 기록 표시: 시즌은 아직 틀만 있다.
- 짝별 승리 기록(제안서 "기다리는 것"): 15번 글에 없다.

## 3. 빈틈

- 재개발 구역은 첫 승리 뒤 재대결(`ch1_mujin_rematch`)로 나간다. 첫 싸움의 기록은 `ch1_mujin`에 남고, 목록 줄은 그 뒤 재대결의 기록을 보인다(재대결을 아직 이기지 않았으면 "완료"만).
- 속전속결이 없는 토벌(par 없음)은 메달이 둘이고, "모두 땄다"도 둘이다. 목록의 별도 둘.
- 레벨 조건은 설정에 따라 바뀌지 않는 기본 레벨 곡선으로 잰다(지금 레벨 표시와 같다).
- 옛 빌드는 새 칸을 모르고 지나간다: 옛 빌드에서 이기면 `clears`는 그대로 남고(다음 새 빌드 승리부터 다시 센다), 옛 빌드는 새 칸을 지우지 않는다(`{...record, lost: 0}`).

## 4. 시험

- 단위: 이긴 토벌의 기록(첫 승리, 횟수, 최고 라운드 줄이기·그대로, 메달 합치기, 라운드 없는 토벌), 진 토벌·포기, 틀린 타입 너그럽게 읽기와 저장 검사 통과, 호감도 +1/+2와 설정 0, 세 조건의 판정·글·진행·팩 검사.
- 화면(`tests/integration/huntRecords.spec.ts`): 이긴 결과의 기록 줄·NEW 표·호감도, 두 번째 승리의 최고 기록, 장 목록의 기록과 별, 진행 화면 메달 목표. 증거 화면 `production/qa/evidence/hunt-records-*.png`.

## 만든 것

- 저장: `src/core/progress.ts` `HuntRecord`에 `clears`, `best`, `medals`. 읽기는 `src/core/records.ts` `huntRecord`(틀린 타입은 없는 것, 같은 메달 두 번은 한 번), 글은 `recordText`("클리어 3회 · 최고 9라운드"). `src/core/save.ts` `isHunt`는 그대로 `lost`만 본다.
- 정산: `src/core/run.ts` `finishRun`이 이긴 토벌의 기록(`lost` 0, `clears` +1, 더 적은 라운드, `grade.ts` `mergeMedals`로 메달 합치기)과 파티 호감도(`winAffection` 1, 모든 메달 `winAffectionMedals` 2)를 더한다. 메달 순서와 토벌의 메달은 `grade.ts` `MEDAL_ORDER`, `medalIds`.
- 조건: `src/core/types.ts` `Condition`에 `level`, `clear`, `medal`. 판정 `conditions.ts`, 글과 진행 막대 `labels.ts` `describeCondition`(토벌 이름은 `runName`), 팩 검사 `packCheck.ts`(토벌은 `Object.hasOwn`), 시즌 한정 동료 판정 `eventViews.ts`(시즌 토벌의 클리어·메달은 시즌 것).
- 표시: `src/ui/marks.ts` `drawStar`. 결과 화면 `ResultScene`의 메달 판(별, 처음 딴 메달에 NEW), 성장 판 머리의 기록 줄, 동료 줄의 "호감도 +1"; 토벌 진행 화면 `RunScene`의 메달 목표 별; 이야기 목록 `ChapterList`(`recordFor`, 로비가 `huntRunId`로 줌)의 "완료 · 기록"과 메달 별.
- `src/core/tuning.ts`의 `data/config.json` 가져오기에 `with { type: 'json' }`을 붙였다: `conditions.ts`가 레벨 계산(`growth.ts` → `tuning.ts`)을 쓰게 되면서, 그것을 가져오는 화면 시험(`careLead.spec.ts`)이 Node에서 읽히도록.
- 시험: `tests/unit/run/huntRecords.test.ts`, `tests/unit/progress/recordConditions.test.ts`, `tests/unit/save/huntRecord.test.ts`·`run.test.ts`·`events/eventViews.test.ts`에 더함. 화면은 `tests/integration/huntRecords.spec.ts`(증거 `hunt-records-first.png`, `hunt-records-best.png`, `hunt-records-goals.png`, `hunt-records-list.png`), 이긴 토벌의 호감도를 세던 `loop`·`bridges`·`run` 화면 시험은 결과 화면이 알려 주는 만큼 더해 센다.
- 문서: `design/game-structure.md`(조건 여덟 가지, 메달 별, 토벌 기록, 이긴 동료 호감도), `design/world-rules.md` §4, `docs/ui/ui-direction.md` §3.7·§3.10·이야기 목록, `docs/handoff/03`·`09`(새 조건은 APK 기본 데이터 전용).
