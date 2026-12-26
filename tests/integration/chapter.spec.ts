// Playwright @lobby (통합 할 일 7, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md §1):
// the lobby's primary button follows the next step (core/chapter.ts nextStep) — 출격 to the next
// hunt (whose intro story the party screen plays first), 이야기 to the next story, 출격 to the last
// hunt won again once the chapter's main path is done, off with 전원 과열 while every member is
// overheated — and the chapter list counts the main path apart from the 결속 장면, with no minigame
// row. Every id, title and count the checks expect comes from data/. Real time (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedSave, state as stateOf, tap } from './game';
import { settle } from './play';
import type { Screen, Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const config = read<Record<'overheatAt', { value: number }>>('data/config.json');
const runs = read<Record<string, { name?: string; completesQuest?: string; intro?: { scene: string } }>>('data/base/runs.json');
const scenes = read<Record<string, { kind: 'story' | 'adult' }>>('data/base/scenes.json');
const chapters = read<Record<string, { nodes: { id: string; type: string; ref: string }[] }>>('data/base/chapters.json');

const CH1 = chapters.ch1.nodes;
const PARTY = ['taeho', 'ijun'];
/** A new game just after 발령. */
const PAST_INTRO = ['prologue_world', 'ch1_intro'];
/** The first hunt and its intro, and the stories up to its closing one, 「첫 과열」. */
const FIRST_HUNT = 'ch1_hunt1';
const PAST_FIRSTHEAT = [...PAST_INTRO, runs[FIRST_HUNT].intro!.scene, 'ch1_firstheat'];
/** Every story scene of chapter 1, and every quest its hunts complete; the last hunt of the chapter. */
const STORIES = ['prologue_world', ...CH1.filter(n => n.type === 'scene' && scenes[n.ref].kind === 'story').map(n => n.ref)];
const QUESTS = CH1.filter(n => n.type === 'run').map(n => runs[n.ref].completesQuest!);
const LAST_HUNT = CH1.filter(n => n.type === 'run').at(-1)!.ref;

/** How far in from its right edge the primary button draws its two chevrons (src/ui/Button.ts draw()). */
const CHEVRONS = 64;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** The main path as the lobby lists it: its stories and hunts. */
const mainOf = (nodes: NonNullable<Screens['lobby']>['nodes']) => nodes.filter(n => n.type === 'run' || (n.type === 'scene' && n.kind === '이야기'));

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@lobby just after 발령 the primary is 출격 to the first hunt, which leads to its party screen', async ({ page }) => {
  // Arrange: 「첫 출동」, the hunt's intro, is open too; the party screen's 출격 plays it, so the button points at the hunt.
  await seed(page, seedSave({ seenScenes: PAST_INTRO, party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.ref === runs[FIRST_HUNT].intro!.scene)!.state).toBe('open');

  // Assert
  expect(s.lobby!.buttons.sortie).toMatchObject({
    label: '출격', sub: `${runs[FIRST_HUNT].name} 토벌`, enabled: true, step: { kind: 'run', ref: FIRST_HUNT, replay: false },
  });
  expect(s.lobby!.goalNext).toBe(`다음 — ${runs[FIRST_HUNT].name} 토벌`);
  expectInsideSafe(s);

  // Act: the tap goes to the party screen for that hunt.
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: FIRST_HUNT });
  expect(errors).toEqual([]);
});

test('@lobby after the first hunt and 「첫 과열」 the primary is 이야기 to 무진\'s story, and the tap plays it', async ({ page }) => {
  // Arrange
  await seed(page, seedSave({ seenScenes: PAST_FIRSTHEAT, questsDone: [runs[FIRST_HUNT].completesQuest!], party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  const story = s.lobby!.nodes.find(n => n.type === 'scene' && n.ref === 'ch1_mujin')!;
  const main = mainOf(s.lobby!.nodes);

  // Assert: the story's title on the button; the 이야기 tile counts the main path only.
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '이야기', sub: story.title, enabled: true, step: { kind: 'scene', ref: 'ch1_mujin', replay: false } });
  expect(s.lobby!.goalNext).toBe(`다음 — ${story.title}`);
  expect(s.lobby!.buttons.story.caption).toBe(`제1장 · ${main.filter(n => n.state === 'done').length} / ${main.length}`);
  // The scene title fits the button: its note ends clear of the two chevrons at its right end.
  const btn = s.lobby!.buttons.sortie.rect, note = s.lobby!.buttons.sortie.subRect!;
  expect(note.w).toBeGreaterThan(0);
  expect(note.x + note.w).toBeLessThanOrEqual(btn.x + btn.w - CHEVRONS);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/lobby-next-story.png` });

  // Act
  await tap(page, s.lobby!.buttons.sortie.rect);

  // Assert: the story screen plays 무진's story, from the lobby.
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: 'ch1_mujin', from: 'Lobby', replay: false });
  expect(errors).toEqual([]);
});

test('@lobby with every story of chapter 1 seen and its hunts won the primary is 출격 to the last hunt again', async ({ page }) => {
  // Arrange: no 결속 장면 seen; they never become the button's step.
  await seed(page, seedSave({ seenScenes: STORIES, questsDone: QUESTS, party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(mainOf(s.lobby!.nodes).every(n => n.state === 'done')).toBe(true);

  // Assert
  const name = runs[LAST_HUNT].name;
  expect(s.lobby!.buttons.sortie).toMatchObject({
    label: '출격', sub: name ? `${name} 다시 토벌` : '다시 토벌', enabled: true, step: { kind: 'run', ref: LAST_HUNT, replay: true },
  });
  expect(s.lobby!.goalNext).toBe('이 장의 이야기를 모두 마쳤습니다');
  const main = mainOf(s.lobby!.nodes);
  expect(s.lobby!.buttons.story.caption).toBe(`제1장 · ${main.length} / ${main.length}`);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/lobby-replay.png` });

  // Act / Assert: the party screen for that hunt.
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: LAST_HUNT });
  expect(errors).toEqual([]);
});

test('@lobby with everyone overheated the primary to a hunt is off with 전원 과열, and a tap does nothing', async ({ page }) => {
  // Arrange: 무진's story seen, so his hunt is next; both members overheated.
  const hot = Object.fromEntries(PARTY.map(id => [id, config.overheatAt.value]));
  await seed(page, seedSave({ seenScenes: [...PAST_FIRSTHEAT, 'ch1_mujin'], questsDone: [runs[FIRST_HUNT].completesQuest!], party: PARTY, fatigue: hot }));
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');

  // Assert
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '출격', sub: '전원 과열', enabled: false, step: { kind: 'run', ref: 'ch1_mujin', replay: false } });

  // Act: a tap on it.
  await tap(page, s.lobby!.buttons.sortie.rect);
  await page.waitForTimeout(600);

  // Assert: still the lobby.
  expect((await state(page)).scene).toBe('Lobby');
  expect(errors).toEqual([]);
});

test('@lobby the chapter list counts the main path and the 결속 장면 apart under its title, with no minigame row', async ({ page }) => {
  // Arrange: past 「첫 과열」 with 태호's first 결속 장면 seen.
  await seed(page, seedSave({ seenScenes: [...PAST_FIRSTHEAT, 'taeho_adult_1'], questsDone: [runs[FIRST_HUNT].completesQuest!], party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  const nodes = s.lobby!.nodes, main = mainOf(nodes), bond = nodes.filter(n => n.type === 'scene' && n.kind === '결속 장면');
  expect(nodes.some(n => n.type === 'minigame')).toBe(false);
  expect(nodes.map(n => n.id)).toEqual(CH1.filter(n => n.type !== 'minigame').map(n => n.id));

  // Act
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  await page.waitForTimeout(600); // the panel has slid in
  s = await state(page);

  // Assert: two counts, each its own caption on one line, above the first row.
  const counts = [`본편 ${main.filter(n => n.state === 'done').length} / ${main.length}`, `결속 장면 ${bond.filter(n => n.state === 'done').length} / ${bond.length}`];
  expect(s.lobby!.chapterList).toEqual({ counts });
  const [mainRect, bondRect] = counts.map(c => s.bounds!.find(b => b.name === `text:${c}`)!.rect);
  expect(mainRect, counts[0]).toBeDefined();
  expect(bondRect, counts[1]).toBeDefined();
  expect(Math.abs(mainRect.y - bondRect.y)).toBeLessThan(2);
  expect(bondRect.x).toBeGreaterThan(mainRect.x + mainRect.w);
  const first = s.bounds!.find(b => b.name === 'text:01')!.rect;
  expect(mainRect.y + mainRect.h).toBeLessThanOrEqual(first.y);
  // One row a node, no more: no minigame row.
  expect(s.bounds!.filter(b => /^text:\d\d$/.test(b.name)).map(b => b.name)).toEqual(nodes.map((_, i) => `text:${String(i + 1).padStart(2, '0')}`));
  expect(Object.keys(s.lobby!.nodeActions).every(id => nodes.some(n => n.id === id))).toBe(true);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/chapter-list-counts.png` });
  expect(errors).toEqual([]);
});
