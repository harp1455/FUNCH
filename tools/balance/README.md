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
| `--levels a=n,b=m` | 동료마다 레벨. 예: `--levels taeho=3,ijun=3,mujin=1`. 여기 없는 동료는 `--level`을 따른다. `--party`가 없으면 여기 적은 동료가 파티가 된다. `--party`에 없는 동료를 적으면 그 레벨은 쓰이지 않는다고 알린다(stderr) |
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

새 토벌 셋(찜질방, 야구장, 재개발 구역 정리). 목표: `docs/superpowers/specs/2026-12-26-chapter-advance-design.md` §3. 레벨은 그 표대로다. 찜질방과 야구장의 레벨은 앞 토벌을 한 번씩 깨고 오면 닿는 값이다(머슬팩토리와 재개발 구역 뒤 태호와 이준은 150 exp로 레벨 3, 찜질방까지 이기면 270으로 레벨 4, 무진은 찜질방 120으로 레벨 2). 위 두 토벌의 숫자는 그대로다(머슬팩토리 레벨 1, 재개발 구역 레벨 2의 출력이 바이트까지 같다).

로비가 합류한 동료를 출격 편성에 미리 넣으므로 셋이 기본이지만, 무진을 빼거나 무진이 레벨 1에 머문 채 가는 플레이어도 있다. 그래서 둘 파티와 무진 레벨 1 줄도 함께 쟀다. 굵은 줄이 §3의 목표 줄이다.

| 토벌 | 레벨 | basic | auto | tap | good | 필살기(tap, 한 토벌) | 이 줄의 목표 |
|---|---|---:|---:|---:|---:|---:|---|
| **ch1_sauna** | **태호 3, 이준 3, 무진 1** | **8%** | **90%** | **100%** | **100%** | **3.79 (0 / 0.98 / 2.81)** | basic 5~30, auto 85~95, tap·good 97 이상, 필살기 3~4.5 |
| ch1_sauna | 태호 3, 이준 3 (무진 없음) | 0% | 66% | 91% | 96% | 5.08 (0.68 / 0.95 / 3.46) | auto 60 이상, tap·good 90 이상 |
| **ch1_ballpark** | **태호 4, 이준 4, 무진 2** | **0%** | **82%** | **98%** | **98%** | **5.64 (0 / 1.00 / 4.64)** | basic 10 미만, auto 60~85, tap·good 95 이상, 필살기 4~6 |
| ch1_ballpark | 태호 4, 이준 4, 무진 1 | 0% | 74% | 95% | 98% | 6.91 (0.12 / 1.22 / 5.58) | tap·good 93 이상 |
| **ch1_mujin_rematch** | **태호 3, 이준 3, 무진 2** | **100%** | **100%** | **100%** | **100%** | **3.14 (0.09 / 1.05 / 2.00)** | auto 95 이상, tap·good 99 이상 |

```sh
node tools/balance/battle-sim.mjs --run ch1_sauna --levels taeho=3,ijun=3,mujin=1 --players basic,auto,tap,good
node tools/balance/battle-sim.mjs --run ch1_sauna --levels taeho=3,ijun=3 --players basic,auto,tap,good
node tools/balance/battle-sim.mjs --run ch1_ballpark --levels taeho=4,ijun=4,mujin=2 --players basic,auto,tap,good
node tools/balance/battle-sim.mjs --run ch1_ballpark --levels taeho=4,ijun=4,mujin=1 --players basic,auto,tap,good
node tools/balance/battle-sim.mjs --run ch1_mujin_rematch --levels taeho=3,ijun=3,mujin=2 --players basic,auto,tap,good
```

처음 맞춘 값(무진이 있을 때만 맞음)에서 바꾼 것, 새 적과 새 스킬만:

- 불가마: hp 1000 → 1080. 분노 패턴이 보통 패턴과 같았는데(분노는 차례만 처음으로 되돌렸다), 이제 `불 지피기 → 아궁이 열기 → 맥반석 던지기 → 김 뿜기`의 네 차례로 짧아져 아궁이를 더 자주 연다.
- 맥반석 던지기 1.2 → 0.9, 김 뿜기 0.4 → 0.3. 둘 파티는 한 사람이 맞는 몫이 커서 보스전이 길어질수록 무너졌다.
- 아궁이 열기는 3.6 그대로. 막지 못하면 레벨 1 무진(체력 110)은 한 번에 쓰러진다. 3.5로 줄여 다시 돌리면 셋 파티 auto는 95%(200판 중 190판)로 목표 끝에 닿고 둘 파티는 basic/auto/tap/good 0/69/91/97%라 목표 안이지만, 43×3.5≈150이 레벨 1 무진 체력 110보다 커서 무진은 여전히 한 번에 쓰러지므로 줄여서 얻는 것이 없다. 무진이 버티는 2.6 남짓까지 줄이면 셋 파티 auto가 100%가 된다. 막으면('성공' 40% 덜 받음) 레벨 1 무진도 버틴다. 셋 파티 auto가 진 21판은 모두 불가마가 분노한 뒤에 졌다.
- 함성 덩어리: 힘 모으기를 `부풀기`("다음 차례에 터진다")에서 새 스킬 `숨죽이기`("다음 차례에 함성을 터뜨린다")로 바꿔, 의도 글과 뒤따르는 함성이 맞는다. 숫자는 같다.
- 구장의 주인: atk 42 → 41. 무진 레벨 1 줄의 tap이 93%로 목표의 끝에 걸려 있어서다(41에서 95%). 셋 파티 auto는 82% 그대로다.

시드 201-400으로 다시 돌려 본 값(목표는 1-200 기준): 찜질방 셋 10% / 95% / 100% / 100%, 둘 0% / 65% / 94% / 92%, 야구장 무진 2 0% / 79% / 95% / 98%, 무진 1 0% / 78% / 95% / 94%. 무진 1 줄의 필살기 6.9번은 §3의 4~6을 넘지만, 그 목표는 무진 2 줄의 것이다.

## 기록 (2026-12-30, 통합 14 전담 의뢰, 시드 1-200)

새 토벌 셋(전담 의뢰: 옛 구조 현장, 닫힌 체육관, 가문의 숲). 목표: `docs/superpowers/specs/2026-12-30-commissions-design.md` §균형. 의뢰는 그 동료 결속 2단계 뒤에 열려서, 그때쯤이면 무진이 합류해 있고 셋 파티가 기본이다. 목표는 셋이 나가면 AUTO로도 깬다(auto 95 이상), 첫 스킬만 누르면 진다(basic 30 이하). 시뮬레이터에는 강화와 결속 능력치가 없어서 실제 파티보다 약하게 잡힌다. 무진의 의뢰는 무진이 고정이라 태호+이준 둘 파티로는 나갈 수 없다.

| 토벌 | 레벨 | basic | auto | tap | good | 필살기(tap, 한 토벌) |
|---|---|---:|---:|---:|---:|---:|
| **taeho_commission** | **태호 3, 이준 3, 무진 2** | **4%** | **100%** | **100%** | **100%** | **3.12 (0.15 / 2.96)** |
| **ijun_commission** | **태호 3, 이준 3, 무진 2** | **0%** | **100%** | **100%** | **100%** | **3.07 (1.00 / 2.07)** |
| **mujin_commission** | **태호 3, 이준 3, 무진 2** | **0%** | **99%** | **100%** | **100%** | **6.15 (0.23 / 0.88 / 5.04)** |
| taeho_commission | 태호 4, 이준 4, 무진 3 | 14% | 100% | 100% | 100% | 2.85 |
| ijun_commission | 태호 4, 이준 4, 무진 3 | 0% | 100% | 100% | 100% | 3.10 |
| mujin_commission | 태호 4, 이준 4, 무진 3 | 0% | 100% | 100% | 100% | 4.74 |
| taeho_commission | 태호 4, 이준 4 (무진 없음) | 0% | 48% | 84% | 81% | 4.84 |
| ijun_commission | 태호 4, 이준 4 (무진 없음) | 0% | 21% | 78% | 76% | 5.33 |

```sh
node tools/balance/battle-sim.mjs --run taeho_commission,ijun_commission,mujin_commission --levels taeho=3,ijun=3,mujin=2 --players basic,auto,tap,good --seeds 1-200
node tools/balance/battle-sim.mjs --run taeho_commission,ijun_commission,mujin_commission --levels taeho=4,ijun=4,mujin=3 --players basic,auto,tap,good --seeds 1-200
node tools/balance/battle-sim.mjs --run taeho_commission,ijun_commission --levels taeho=4,ijun=4 --players basic,auto,tap,good --seeds 1-200
```
