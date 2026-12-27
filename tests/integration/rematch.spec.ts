// Playwright @lobby @rematch (통합 할 일 7, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md
// §6, critique 30): once 무진's quest is done and he has joined, 재개발 구역 played again from the
// lobby side goes out as its rematch (RunDef `rematch`, core/rematch.ts huntRunId): the story list's
// 다시 토벌 on its row and the lobby's replay open the party screen for 재개발 구역 정리, and the goal
// card shows that run's boss while it is the card's hunt. Before the quest the first fight is
// still 폭주한 무진. Every id comes from data/. Real time (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { settle } from './play';
import type { Screen, Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
type Run = { name?: string; completesQuest?: string; rematch?: string; battles: string[][] };
const runs = read<Record<string, Run>>('data/base/runs.json');
const scenes = read<Record<string, Record<string, unknown>>>('data/base/scenes.json');
const chapters = read<Record<string, { nodes: { id: string; type: string; ref: string }[] }>>('data/base/chapters.json');

/** 재개발 구역 (무진's hunt), its quest, its rematch and their bosses (each run's last battle's last foe). */
const FIRST = 'ch1_mujin';
const QUEST = runs[FIRST].completesQuest!;
const AGAIN = runs[FIRST].rematch!;
const bossOf = (id: string): string => runs[id].battles.at(-1)!.at(-1)!;
/** 재개발 구역's row in chapter 1's list. */
const ROW = chapters.ch1.nodes.find(n => n.type === 'run' && n.ref === FIRST)!.id;
const PARTY = ['taeho', 'ijun'];
/** Up to 무진's story (4화), and on through his joining (5화). */
const PAST_MUJIN_STORY = ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin'];
const PAST_JOIN = [...PAST_MUJIN_STORY, 'ch1_mujin_join'];
/** A save with 무진 joined: his quest done, his flag set, on the roster. */
const joined = (over: Record<string, unknown> = {}): string => seedSave({
  seenScenes: PAST_JOIN, questsDone: ['q_ch1_hunt1', QUEST], flags: ['join_mujin'], roster: [...PARTY, 'mujin'], party: PARTY, ...over,
});

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@lobby @rematch before 무진\'s quest 재개발 구역 is still the fight with 폭주한 무진', async ({ page }) => {
  // Arrange: his story seen, his hunt next.
  expect(AGAIN).toBe('ch1_mujin_rematch');
  await seed(page, seedSave({ seenScenes: PAST_MUJIN_STORY, questsDone: ['q_ch1_hunt1'], party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');

  // Assert
  expect(s.lobby!.buttons.sortie.step).toEqual({ kind: 'run', ref: FIRST, replay: false, runId: FIRST });
  expect(s.lobby!.goalBoss).toBe(bossOf(FIRST));

  // Act / Assert
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: FIRST });
  expect(errors).toEqual([]);
});

test('@lobby @rematch with 무진 joined, the story list\'s 다시 토벌 on 재개발 구역 opens the party screen for its rematch', async ({ page }) => {
  // Arrange
  await seed(page, joined());
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  const row = s.lobby!.nodes.find(n => n.id === ROW)!;
  // The row keeps its own title and is done.
  expect(row).toMatchObject({ ref: FIRST, state: 'done' });
  expect(row.title).toContain(runs[FIRST].name!);
  expect(row.title).not.toContain(runs[AGAIN].name!);

  // Act: the list, paged until the row is in view.
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);
  const index = s.lobby!.nodes.findIndex(n => n.id === ROW);
  await expect.poll(async () => {
    const l = (await state(page)).lobby!;
    if (l.nodeActions[ROW]) return true;
    const at = await pagePoint(page, { x: 960, y: 560, w: 1, h: 1 });
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, index < l.chapterList!.scroll.first ? -100 : 100);
    return false;
  }).toBe(true);
  s = await state(page);
  expect(s.lobby!.nodeActions[ROW].enabled).toBe(true);
  await tap(page, s.lobby!.nodeActions[ROW].rect);

  // Assert
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: AGAIN });
  expect(errors).toEqual([]);
});

test('@lobby @rematch with nothing else open, the lobby\'s replay of 재개발 구역 goes out as its rematch, whose boss the goal card shows', async ({ page }) => {
  // Arrange: an installed pack holds 6화 back (it waits on the last hunt's quest, which this save
  // has not got; a condition the pack can name, or the merge would not validate), so 재개발 구역 is
  // the chapter's last hunt won and nothing on the main path is open: the primary replays it.
  const sauna = chapters.ch1.nodes.find(n => n.type === 'scene' && (scenes[n.ref] as { next?: { run?: string } }).next?.run === 'ch1_sauna')!.ref;
  const pack: { version: string } & Record<string, unknown> = {
    id: 'test_rematch', version: '0.1.9',
    characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [], scripts: {},
    scenes: { [sauna]: { ...scenes[sauna], requires: [{ kind: 'quest', id: runs.ch1_ballpark.completesQuest! }] } },
  };
  await seedPack(page, pack);
  await seed(page, joined());
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');

  // Assert: the replay names the rematch; the card shows its boss, not 폭주한 무진.
  expect(s.lobby!.buttons.sortie).toMatchObject({
    label: '출격', sub: `${runs[AGAIN].name} 다시 토벌`, enabled: true, step: { kind: 'run', ref: FIRST, replay: true, runId: AGAIN },
  });
  expect(s.lobby!.goalBoss).toBe(bossOf(AGAIN));
  expect(bossOf(AGAIN)).not.toBe(bossOf(FIRST));
  await settle(page);
  s = await state(page);
  expectInsideSafe(s);
  expect(s.lobby!.goalNextRect.x + s.lobby!.goalNextRect.w).toBeLessThanOrEqual(s.lobby!.goalBossLeft!);
  await page.screenshot({ path: `${EVIDENCE}/lobby-rematch.png` });

  // Act / Assert
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: AGAIN });
  expect(errors).toEqual([]);
});
