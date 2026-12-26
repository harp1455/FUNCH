# tools/balance — 토벌 밸런스 시뮬레이터

Node 22.18+ 그대로 돈다(빌드·패키지 없음). 게임의 규칙 코드(`src/core`)와 `data/base`, `data/config.json`을 그대로 읽어 시드마다 토벌 하나를 끝까지 돌린다. 공통 부분(코어 불러오기, 플레이어, 증강 고르기, 한 판 돌리기)은 `sim.mjs`에 있고, 두 도구가 같은 것을 쓴다.

## battle-sim.mjs — 플레이 방식별 승률

```sh
node tools/balance/battle-sim.mjs                                   # 모든 토벌, 새 저장, 시드 1-200, 다섯 플레이어
node tools/balance/battle-sim.mjs --run ch1_mujin --level 2 --players auto,tap,good
node tools/balance/battle-sim.mjs --run ch1_mujin --level 2 --augment all   # 증강마다 한 줄
node tools/balance/battle-sim.mjs --run ch1_sauna --levels taeho=3,ijun=3,mujin=1   # 동료마다 레벨
```

| 플래그 | 뜻 |
|---|---|
| `--run a,b` | 토벌 id (기본: 전부) |
| `--party a,b` | 캐릭터 id (기본 `taeho,ijun`, 새 게임의 파티) |
| `--level n` | 파티 레벨 (기본 1) |
| `--levels a=n,b=m` | 동료마다 레벨. 예: `--levels taeho=3,ijun=3,mujin=1`. 여기 없는 동료는 `--level`을 따른다. `--party`가 없으면 여기 적은 동료가 파티가 된다 |
| `--seeds lo-hi` | 시드 범위 (기본 1-200) |
| `--players …` | `basic` 첫 스킬만 · `auto` 게임의 AUTO, 막기 고리를 누르지 않음(PR 47부터 AUTO 중에도 고리가 뜨고, 누르지 않으면 막기 판정 '직접'·'넉넉하게'에서는 놓침) · `tap` AUTO의 선택 + 손으로 막기(30% 완벽, 45% 성공) · `good` AUTO의 선택 + 모아 치는 공격을 전부 '성공'으로 막음(막기 판정 '자동'에서 누르지 않을 때) · `smart` 모든 수를 끝까지 읽음(느림). 기본: 다섯 다, `all`일 때는 `auto,tap,good` |
| `--set k=v[,k=v]` | `data/config.json` 값을 바꿔서 돌림(파일은 안 고침). 예: `--set ultGainAct=30,ultGainHit=8`. 여러 번 써도 된다 |
| `--augment none` | 증강을 하나도 안 받음 |
| `--augment <id>` | 그 증강을 첫 고르기(여는 고르기)에서 받고, 그 뒤로는 안 받음 |
| `--augment all` | 위를 증강마다 돌려 표 한 줄씩(승률, 판당 궁극기). 맨 위 두 줄은 기본 고르기 `(dealt)`와 `(none)` |
| `--opening <id>` / `all` | 첫 고르기만 그 증강, 그 뒤는 기본 고르기 |
| `--verbose` | 전투마다 한 줄 |

기본 고르기: 세트 단계를 채우는 카드, 없으면 첫 카드. 한 줄에 나오는 것: 승률, 이긴 판의 남은 hp 비율, 라운드, 아군 턴, 브레이크, 협공(rallies), 막기(blocks, 판당), 궁극기(ults, 판당; b1/b2/b3는 그 순서 전투 한 번당), 메달, 진 전투.

## ult-sim.mjs — 궁극기 게이지(판정 R9)

```sh
node tools/balance/ult-sim.mjs                       # 파티 크기 1~5별 게이지, ch1_hunt1, AUTO
node tools/balance/ult-sim.mjs --act 30 --hit 8      # 값 바꿔 보기 (--max, --set 도 됨)
node tools/balance/ult-sim.mjs --party taeho,ijun    # 한 파티의 승률과 궁극기
node tools/balance/ult-sim.mjs --sweep               # act/hit 쌍 순위 (--step 5, 몇 분 걸림)
```

`--run`, `--level`, `--levels`, `--seeds`, `--player tap|good`도 받는다. 한 판은 battle-sim과 같은 `sim.mjs`의 `playRun`으로 돈다(여는 고르기, 전투 사이 휴식, 증강 효과 포함). 2026-12-26 전에는 두 토벌 다 여는 고르기가 있어서 0판/NaN만 냈다.

## 기록 (2026-12-26, main abd595b, 시드 1-200, 태호+이준)

`smith`의 hp는 `data/base/enemies.json`에서 360이다(예전 기록의 110은 틀렸다).

| 토벌 | 레벨 | basic | auto | tap | good |
|---|---|---:|---:|---:|---:|
| ch1_hunt1 | 1 | 17% | 100% | 100% | 100% |
| ch1_mujin | 2 | 0% | 85% | 97% | 100% |

ult-sim 기본(ch1_hunt1, AUTO): 다섯 명 파티는 200/200판에 궁극기, 전투당 0.97(R9 목표 ≥ 90% 판); 혼자는 전투당 2.24(R9 "1쯤 이하"보다 많음), 83/200판 승.

## 기록 (2026-12-26 다시 맞춘 뒤, 통합 6, 시드 1-200, 태호+이준)

`ultGainAct` 12, `ultGainHit` 38 등(바뀐 값과 까닭: `docs/superpowers/specs/2026-12-26-battle-teaching-design.md` §6).

| 토벌 | 레벨 | basic | auto | tap | good | 필살기(tap, 한 토벌) |
|---|---|---:|---:|---:|---:|---:|
| ch1_hunt1 | 1 | 15% | 100% | 100% | 100% | 2.19 (0 / 0.89 / 1.30) |
| ch1_mujin | 2 | 0% | 86% | 98% | 98% | 5.22 (0.82 / 1.27 / 3.13) |

ult-sim 기본(ch1_hunt1, AUTO): 다섯 명 파티는 166/200판(83%)에 궁극기, 전투당 0.32; 혼자는 전투당 1.99, 36/200판 승.

## 기록 (2026-12-26, 통합 7, 시드 1-200, 태호+이준+무진)

새 토벌 셋(찜질방, 야구장, 재개발 구역 정리). 목표: `docs/superpowers/specs/2026-12-26-chapter-advance-design.md` §3. 레벨은 그 표대로다. 찜질방과 야구장의 레벨은 앞 토벌을 한 번씩 깨고 오면 닿는 값이다(머슬팩토리와 재개발 구역 뒤 태호와 이준은 150 exp로 레벨 3, 찜질방까지 이기면 270으로 레벨 4, 무진은 찜질방 120으로 레벨 2). 위 두 토벌의 숫자는 그대로다.

| 토벌 | 레벨 | basic | auto | tap | good | 필살기(tap, 한 토벌) |
|---|---|---:|---:|---:|---:|---:|
| ch1_sauna | 태호 3, 이준 3, 무진 1 | 19% | 92% | 100% | 100% | 3.25 (0 / 0.98 / 2.27) |
| ch1_ballpark | 태호 4, 이준 4, 무진 2 | 0% | 82% | 97% | 97% | 5.63 (0 / 1.00 / 4.63) |
| ch1_mujin_rematch | 태호 3, 이준 3, 무진 2 | 100% | 100% | 100% | 100% | 3.14 (0.09 / 1.05 / 2.00) |

불가마는 싸움을 열자마자(불 지피기, 아궁이 열기), 분노에 들어서며 한 번 더 모아 치는 전체 공격을 한다. 구장의 주인은 패턴 끝과 분노 패턴 끝에 숨 들이켜기, 만원의 함성을 한다. 막지 못하면 레벨 1 무진은 아궁이 열기 한 번에 쓰러질 수 있어서, basic과 auto가 지는 판은 거의 다 보스전이다.
