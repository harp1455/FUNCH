// Playwright: the chapter 1 hunts after 재개발 구역 (spec 2026-12-26-chapter-advance §3, §8):
// 찜질방 (ch1_sauna), 야구장 (ch1_ballpark) and 재개발 구역 정리 (ch1_mujin_rematch, the 무진 rematch).
// @run: each opens straight in battle by address (?scene=Battle&run=<id>&battle=<n>&seed=1, the
// run's opening pick taken: src/scenes/runSession.ts sessionFor) with a save at the levels a player
// arrives there with, and shows its first wave and its boss: the run's own stage behind them (the
// place and the texture its backdrop shows), the wave's enemies in order, every enemy's intent
// badge, everything inside the safe area, and a screenshot of each moment the spec names.
// The hunts are not chapter nodes yet; nothing here needs them to be. Real time, polling
// window.game.state (helpers in game.ts and play.ts).
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, expectInsideSafe, open, seed, seedSave, state as stateOf } from './game';
import { battle } from './play';
import type { BattleView, Screens } from './screens';

const runs = JSON.parse(readFileSync(resolve('data/base/runs.json'), 'utf8')) as Record<string, { stage?: string; battles: string[][] }>;
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'levelExpBase' | 'levelExpStep', { value: number }>;

/** The party that goes: 태호, 이준 and 무진, who joined at the end of 재개발 구역. */
const PARTY = ['taeho', 'ijun', 'mujin'];

/** The experience that makes level `n` (core/growth.ts: levelExpBase, then levelExpStep more for each level after). */
const expFor = (n: number): number =>
  Array.from({ length: n - 1 }, (_, i) => config.levelExpBase.value + i * config.levelExpStep.value).reduce((a, b) => a + b, 0);

/** Each hunt, the levels a player arrives with (spec §3), the texture its backdrop shows here, and the shots to keep. */
const HUNTS = [
  { id: 'ch1_sauna', levels: [3, 3, 1], key: 'stage-sauna', shots: { 1: 'battle-sauna-wave', 3: 'battle-sauna-kiln-boss' } },
  { id: 'ch1_ballpark', levels: [4, 4, 2], key: 'stage-ballpark', shots: { 1: 'battle-ballpark-wave', 3: 'battle-ballpark-owner-boss' } },
  // The rematch is fought in 재개발 구역: the bundled picture of that place stands behind it.
  { id: 'ch1_mujin_rematch', levels: [3, 3, 2], key: 'city_run', shots: { 3: 'battle-rematch-giant' } },
] as const;

/**
 * Seeds a save of PARTY at `levels`, opens battle `n` (1-based) of hunt `id` and waits until the
 * first ally's turn waits for the player with no band over the field; returns the state then.
 */
async function openWave(page: Page, id: string, n: number, levels: readonly number[]): Promise<{ s: Screens; errors: string[] }> {
  await seed(page, seedSave({
    seenScenes: ['ch1_intro', 'ch1_mujin', 'ch1_mujin_join'], questsDone: ['q_ch1_hunt1', 'q_ch1_mujin'], flags: ['join_mujin'],
    party: PARTY, roster: [...PARTY, 'doyun', 'giseok'], exp: Object.fromEntries(PARTY.map((c, i) => [c, expFor(levels[i])])),
  }));
  const errors = await open(page, `scene=Battle&run=${id}&battle=${n}&seed=1`);
  await expect.poll(async () => {
    const b = (await stateOf<Screens>(page)).battle;
    return b?.ready === true && b.awaiting && b.band === null && b.fx.live === 0 && b.intents.every(i => i.visible);
  }, { timeout: 30_000 }).toBe(true);
  return { s: await stateOf<Screens>(page), errors };
}

/** Battle `b` is battle `n` of hunt `id`, fought by PARTY on its own stage against that wave's enemies. */
function expectWave(b: BattleView, id: string, n: number, key: string): void {
  const run = runs[id];
  expect(b).toMatchObject({ runId: id, index: n - 1, battles: run.battles.length, result: 'ongoing', stage: { place: run.stage, key } });
  expect(b.units.filter(u => u.side === 'ally').map(u => u.defId)).toEqual(PARTY);
  const enemies = b.units.filter(u => u.side === 'enemy');
  expect(enemies.map(u => u.defId)).toEqual(run.battles[n - 1]);
  // Every enemy shows its next action, on a badge inside the field.
  expect(b.intents.map(i => i.uid)).toEqual(enemies.map(u => u.uid));
  for (const i of b.intents) {
    expect(i.visible, i.uid).toBe(true);
    expect(i.badge.x, i.uid).toBeGreaterThanOrEqual(0);
    expect(i.badge.x + i.badge.w, i.uid).toBeLessThanOrEqual(1920);
    expect(i.badge.y, i.uid).toBeGreaterThanOrEqual(0);
  }
}

for (const hunt of HUNTS) {
  test(`@run ${hunt.id} opens its first wave and its boss on its own stage`, async ({ page }) => {
    const errors: string[] = [];
    const last = runs[hunt.id].battles.length;
    for (const n of [1, last]) {
      const { s, errors: e } = await openWave(page, hunt.id, n, hunt.levels);
      const b = s.battle!;
      expectWave(b, hunt.id, n, hunt.key);
      expectInsideSafe(s);
      const shot = (hunt.shots as Record<number, string>)[n];
      if (shot) await page.screenshot({ path: `${EVIDENCE}/${shot}.png` });
      // The boss battle is the last and has its boss alone.
      if (n === last) expect(b.units.filter(u => u.side === 'enemy')).toHaveLength(1);
      expect((await battle(page)).result).toBe('ongoing');
      errors.push(...e);
    }
    expect(errors).toEqual([]);
  });
}
