# 전투 필살기 컷인 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** 전투에 필살기(게이지 → 컷인 연출 → 강한 일격)를 넣어 전투의 볼거리와 선택을 늘린다.

**Architecture:** 게이지·사용 규칙은 순수 코어(`src/core/battle.ts`, `run.ts`, `content.ts`)에 두고 Vitest로 검증한다. 화면(`src/scenes/BattleScene.ts`와 부품)은 코어 상태를 그리고, 연출 수치는 `data/config.json`·`data/theme.json`에서 읽는다.

**Tech Stack:** Phaser 4.2.1, TypeScript 7.0.2, Vite 8.3.4, Vitest 5.0.5, Playwright 1.64.1 (뼈대 계획과 같음).

**Spec:** `docs/superpowers/specs/2026-12-20-battle-ultimate.md` (상위: `docs/superpowers/specs/2026-12-19-funch-game-design.md`)

## Global Constraints

- Phaser 4 API만 쓴다. 쓰기 전 `docs/engine-reference/web/phaser.md` 확인 (Phaser 3 코드 금지).
- 기준 1920×1080 가로, `Scale.EXPAND`, UI는 월드 (0,0,1920,1080) 안전 영역 안 (`src/ui/layout.ts`).
- 게임 수치는 하드코딩 금지: 모두 `data/` JSON. `data/config.json`은 **한 줄에 하나** `{value,min,max,step}` (`.claude/scripts/one-shot-tune.sh`가 읽는다). 색·글꼴·크기·모션은 `data/theme.json`.
- **성인 콘텐츠는 저장소에 절대 커밋하지 않는다** (저장소 공개). `data/base/`는 더미 문구와 자리표시만.
- 모든 게임 내 무작위는 `src/core/rng.ts`의 시드 RNG만 (`Math.random` 금지).
- 글자 수는 UTF-16 기준. 공개 API에 doc comment.
- UI: "AI틱" 요소 금지(이모지 아이콘, 기본 시스템 폰트, 보라-파랑 그라데이션, 모든 버튼 같은 모양).
- 커밋은 Conventional Commits + 본문에 `Spec: docs/superpowers/specs/2026-12-20-battle-ultimate.md`와 Task 번호.
- UI·화면 변경은 `production/qa/evidence/`에 스크린샷을 남긴다.
- 기존 테스트를 끄거나 약하게 만들지 않는다.

## Review Focus

1. 게이지가 차지 않았는데 필살기가 나가는 길이 없다 (코어 오류 + 화면 비활성화, 일시정지·팝업 중 차단).
2. 필살기가 전투를 멈추게 하지 않는다 (컷인 중 탭 건너뛰기, 2× 배속, AUTO, 전투 종료 직전 사용).
3. 기존 전투 테스트·한 바퀴 테스트(`@loop`)가 그대로 통과한다 (시드 1의 결과가 바뀌면 원인을 밝힌다).

---

### Task 1: 필살기 게이지와 컷인

**Files:** Modify `src/core/types.ts`, `src/core/battle.ts`, `src/core/run.ts`, `src/core/content.ts`, `src/core/tuning.ts`, `src/scenes/BattleScene.ts` (+ 전투 부품), `data/base/characters.json`, `data/base/skills.json`, `data/config.json`, `data/theme.json`, `docs/ui/ui-direction.md` §3.8, `docs/handoff/02-character-art-nai.md`; Test `tests/unit/battle/*`, `tests/unit/run/*`, `tests/unit/content/*`, `tests/integration/run.spec.ts`

- [ ] **Step 1 (코어, 테스트 먼저):** 설계서 §1 규칙을 단위 테스트로: 행동 시 `+ultGainAct`, 피해 시 `+ultGainHit`(0 피해는 없음), 상한, 사용 시 0, 게이지 부족 시 `act` 오류, 일반 스킬 목록에 없는 필살기는 게이지가 찼을 때만 허용, `ultAuto`에서 `autoAct`가 필살기 우선, 토벌 다음 전투로 게이지 이어짐·새 토벌 0, `validatePack`이 없는 `ultimate` 스킬·대상 규칙 위반을 잡음. FAIL → 구현 → PASS → Commit.
- [ ] **Step 2 (데이터):** 기본 팩 5명에게 더미 필살기 5개(수위 없는 임시 이름). config 값(`ultMax` 100, `ultGainAct` 25, `ultGainHit` 10, `ultAuto` 1, 컷인 흔들림 값), theme motion `cutin`.
- [ ] **Step 3 (화면, e2e 먼저):** `@run` 테스트(`?seed=1`): 몇 차례 뒤 게이지가 가득 차 필살기 버튼이 보인다 → 누르고 대상 탭 → 컷인 상태가 `window.game.state`에 보인다 → 탭으로 건너뛰기 → 필살기 피해 이벤트 → 게이지 0. AUTO에서 필살기가 자동으로 나간다. 일시정지 중 필살기 버튼이 막힌다. FAIL → 설계서 §2 구현 → PASS.
- [ ] **Step 4:** §3.8과 이관 지침서 02 갱신, 스크린샷 `t16-ult-*.png`(게이지 가득 찬 카드와 버튼, 컷인 중간, 타격 직후, 2400×1080 한 장) → 전체 검증(`npm run test:unit`, `npx tsc --noEmit`, e2e 전 태그) → Commit.
