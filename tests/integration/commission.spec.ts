// Playwright: the 전담 의뢰 (통합 할 일 14, docs/superpowers/specs/2026-12-30-commissions-design.md).
// Each of 태호, 이준 and 무진 has a short hunt of his own (RunDef `commission`) at the end of chapter
// 1's list, shut until his 결속 2단계 is seen. The row sorties with him fixed and the rest of the
// party free; its story before plays on the first 출격 (RunDef `intro`), its first win goes on to the
// story after (RunDef `next`), and that story's end into his 결속 3단계 (SceneDef `next`). It is off
// the main path: the lobby's 출격 never picks it, the 본편 count leaves it out. Every check reads its
// ids and numbers from data/ and the md scripts. The screenshots are for a person to look at: a
// 960x540 page at deviceScaleFactor 2 holds the game's own 1920x1080 frame pixel for pixel.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, pagePoint, seed, seedSave, state as stateOf, tap } from './game';
import { anyReady, complete, next, playToResult, settle, skipThroughChoices, skipToEnd, type HuntDef } from './play';
import type { Rect } from './game';
import type { Screen, Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
type RunDef = HuntDef & { name?: string; completesQuest: string; commission?: string; fixed?: string[]; intro?: { scene: string }; next?: { scene: string } };
const runs = read<Record<string, RunDef>>('data/base/runs.json');
const scenes = read<Record<string, { kind: string; char?: string; next?: { scene: string }; onComplete: { statBonus?: { char: string; mods: Record<string, number> } } }>>('data/base/scenes.json');
const chapters = read<Record<string, { nodes: { id: string; type: string; ref: string }[]; nextRequires: { kind: string; id?: string }[] }>>('data/base/chapters.json');
const characters = read<Record<string, { name: string }>>('data/base/characters.json');
const scripts = read<Record<string, { text: string }[]>>('data/base/scripts.json');

const CH1 = chapters.ch1.nodes;
/** Chapter 1's 전담 의뢰 rows, in list order, each with its run and companion. */
const COMMISSIONS = CH1.filter(n => n.type === 'run' && runs[n.ref].commission !== undefined).map(n => ({ row: n.id, run: n.ref, char: runs[n.ref].commission! }));
const MAIN_HUNTS = CH1.filter(n => n.type === 'run' && runs[n.ref].commission === undefined).map(n => n.ref);
/** Chapter 1's main path done: every story of its list seen, every main hunt won; 무진 joined. */
const STORIES = ['prologue_world', ...CH1.filter(n => n.type === 'scene' && scenes[n.ref].kind === 'story').map(n => n.ref)];
const QUESTS = MAIN_HUNTS.map(id => runs[id].completesQuest);
/**
 * The same, short of the story that moves the save on to chapter 2 (its nextRequires, 「결산」): a save
 * with it seen moves on at its next commit, and the lobby then lists chapter 2.
 */
const CLOSING = chapters.ch1.nextRequires.filter(c => c.kind === 'sceneSeen').map(c => c.id!);
const STAYING = STORIES.filter(id => !CLOSING.includes(id));
const JOINED = { flags: ['join_mujin'], roster: ['taeho', 'ijun', 'mujin'] };
/** The exp of level 10 (config levelExpBase 60, levelExpStep 30): far above the hunts, so AUTO wins them. */
const STRONG = 1560;
const W = 960, H = 540;

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** `char`'s 결속 1·2단계 (seen in the save: the 의뢰 opens on the second). */
const bonds12 = (char: string): string[] => [`${char}_adult_1`, `${char}_adult_2`];

/** Whether text `label` is drawn inside `rect` (a row button's label: the lobby publishes its rect alone). */
const labelled = (s: Screens, rect: Rect, label: string): boolean => s.bounds!.some(b => b.name === `text:${label}`
  && b.rect.x >= rect.x - 1 && b.rect.x + b.rect.w <= rect.x + rect.w + 1 && b.rect.y >= rect.y - 1 && b.rect.y + b.rect.h <= rect.y + rect.h + 1);

/** Waits until the story screen plays `sceneId` and is ready (a chained scene restarts the same screen). */
async function storyOf(page: Page, sceneId: string): Promise<NonNullable<Screens['story']>> {
  await expect.poll(async () => (await state(page)).story?.sceneId, { timeout: 10_000 }).toBe(sceneId);
  return (await arrive(page, 'Story')).story!;
}

/** Opens the chapter list and pages it until row `id` is drawn with its button; returns the lobby then. */
async function listTo(page: Page, id: string): Promise<Screens> {
  let s = await state(page);
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);
  const index = s.lobby!.nodes.findIndex(n => n.id === id);
  await expect.poll(async () => {
    const l = (await state(page)).lobby!;
    if (l.nodeActions[id]) return true;
    const at = await pagePoint(page, { x: 960, y: 560, w: 1, h: 1 });
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, index < l.chapterList!.scroll.first ? -120 : 120);
    return false;
  }, { timeout: 20_000, intervals: [250] }).toBe(true);
  await page.waitForTimeout(200);
  s = await state(page);
  return s;
}

test.use({ deviceScaleFactor: 2 });
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@lobby the 전담 의뢰 rows stand last in the chapter list, shut until each 2단계 is seen; the lobby\'s 출격 never picks one', async ({ page }) => {
  // Arrange: chapter 1's main path done, 무진 joined, 태호's 결속 1·2단계 seen (so his 의뢰 is open), the others' not.
  const [first, ...rest] = COMMISSIONS;
  await seed(page, seedSave({ ...JOINED, seenScenes: [...STORIES, ...bonds12(first.char)], questsDone: QUESTS, party: ['taeho', 'ijun'] }));
  const errors = await open(page, 'scene=Lobby', W, H);
  let s = await arrive(page, 'Lobby');

  // Assert: three 의뢰 rows after every other row, his open, the others shut on their 2단계.
  expect(COMMISSIONS.map(c => [c.row, c.char])).toEqual([['n18', 'taeho'], ['n19', 'ijun'], ['n20', 'mujin']]);
  const nodes = s.lobby!.nodes;
  expect(nodes.slice(-3).map(n => n.id)).toEqual(COMMISSIONS.map(c => c.row));
  for (const c of COMMISSIONS) {
    expect(nodes.find(n => n.id === c.row), c.row).toMatchObject({ type: 'run', ref: c.run, kind: '의뢰', title: `${runs[c.run].name} 의뢰` });
  }
  expect(nodes.find(n => n.id === first.row)).toMatchObject({ state: 'open', missing: [] });
  for (const c of rest) {
    expect(nodes.find(n => n.id === c.row), c.row).toMatchObject({ state: 'locked', missing: [`결속 장면: ${characters[c.char].name} · 2단계 열람`] });
  }
  // The lobby's primary replays the chapter's last main hunt, not the open 의뢰.
  const last = MAIN_HUNTS.at(-1)!;
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '출격', sub: `${runs[last].name} 다시 토벌`, step: { kind: 'run', ref: last, replay: true } });

  // Act: the list, paged to the 의뢰 rows.
  s = await listTo(page, first.row);

  // Assert: the 본편 count leaves the 의뢰 out; the open row says whose it is, its button on; a shut one's off.
  const list = s.lobby!.chapterList!;
  const main = nodes.filter(n => (n.type === 'run' && n.kind !== '의뢰') || (n.type === 'scene' && n.kind === '이야기'));
  expect(list.counts[0]).toBe(`본편 ${main.length} / ${main.length}`);
  expect(s.lobby!.nodeActions[first.row]).toMatchObject({ enabled: true });
  const battles = runs[first.run].battles.length;
  const rowText = `${characters[first.char].name} 전담 · 토벌 ${battles}판 · 판 사이 증강`;
  expect(s.bounds!.some(b => b.name === `text:${rowText.slice(0, 16)}`), rowText).toBe(true);
  // …and paged to the end, the shut rows with their buttons off (or none), all three 의뢰 in view.
  const end = nodes.length - list.scroll.fit;
  await expect.poll(async () => {
    const at = await pagePoint(page, { x: 960, y: 560, w: 1, h: 1 });
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 120);
    return (await state(page)).lobby!.chapterList!.scroll.first;
  }, { timeout: 20_000, intervals: [250] }).toBe(end);
  await page.waitForTimeout(300);
  s = await state(page);
  for (const c of rest) if (s.lobby!.nodeActions[c.row]) expect(s.lobby!.nodeActions[c.row].enabled, c.row).toBe(false);
  expect(s.lobby!.nodeActions[first.row]).toMatchObject({ enabled: true });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/commission-rows.png` });
  expect(errors).toEqual([]);
});

test('@run a 전담 의뢰 sorties with its companion fixed: the story before, the hunt, the story after, and his 3단계 with its bonus', async ({ page }) => {
  test.setTimeout(300_000);
  // Arrange: as above short of 「결산」 (so the save stays in chapter 1), with the party strong enough
  // for AUTO; 이준 and 무진 are the saved party, 태호 not in it.
  const { row, run, char } = COMMISSIONS[0];
  const hunt = runs[run], before = hunt.intro!.scene, after = hunt.next!.scene, bond3 = scenes[after].next!.scene;
  const seen = [...STAYING, ...bonds12(char)];
  const exp = Object.fromEntries(JOINED.roster.map(id => [id, STRONG]));
  await seed(page, seedSave({ ...JOINED, seenScenes: seen, questsDone: QUESTS, party: ['ijun', 'mujin'], exp }));
  const errors = await open(page, 'scene=Lobby&seed=1', W, H);
  let s = await arrive(page, 'Lobby');

  // Act: the row's button.
  s = await listTo(page, row);
  await tap(page, s.lobby!.nodeActions[row].rect);

  // Assert: the party screen for the 의뢰, its companion fixed in the first slot, the saved party after him.
  s = await arrive(page, 'Party');
  expect(hunt.fixed).toEqual([char]);
  expect(s.party).toMatchObject({ mode: 'sortie', runId: run, fixed: [char], hotFixed: null });
  expect(s.party!.slots.filter(Boolean)).toEqual([char, 'ijun', 'mujin']);
  expect(s.party!.cta).toMatchObject({ label: '출격', enabled: true });
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/commission-party.png` });

  // Act: 출격 plays the story before it.
  await tap(page, s.party!.cta.rect);
  let st = await storyOf(page, before);
  expect(st).toMatchObject({ kind: 'story', run, replay: false, standIn: null });
  st = await complete(page);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/commission-story-before.png` });
  await skipThroughChoices(page, before);

  // …then the hunt, won on AUTO: the result goes on to the story after.
  await playToResult(page, hunt);
  s = await state(page);
  expect(s.result).toMatchObject({ outcome: 'won', story: after, cta: { label: '이야기 계속', enabled: true } });
  expect(s.progress!.questsDone).toContain(hunt.completesQuest);
  // the bond scene is not open before the story after is seen (no 새 결속 card for it)
  expect(s.result!.unlocked).toEqual([]);
  await tap(page, s.result!.cta.rect);
  st = await storyOf(page, after);
  expect(st).toMatchObject({ kind: 'story', run: null, replay: false });
  await skipToEnd(page, after);

  // …and at once his 3단계, its dummy script on this build.
  st = await storyOf(page, bond3);
  expect(st).toMatchObject({ kind: 'adult', replay: false, standIn: null });
  expect(scenes[bond3]).toMatchObject({ char, kind: 'adult' });
  st = await complete(page);
  expect(st.text).toBe(scripts[bond3][0].text);
  while (!(await next(page)).done) { /* the dummy lines */ }

  // Assert: the lobby, all three recorded, his 히트 released and his bonus given; the row done.
  s = await arrive(page, 'Lobby');
  expect(s.progress!.seenScenes).toEqual([...seen, before, after, bond3]);
  expect(s.progress!.fatigue[char]).toBe(0);
  const bonus = scenes[bond3].onComplete.statBonus!;
  expect(s.progress!.sceneBonuses).toEqual({ [bonus.char]: bonus.mods });
  expect(s.lobby!.nodes.find(n => n.id === row)!.state).toBe('done');
  expect(errors).toEqual([]);
});

test('@run a 전담 의뢰 won before goes straight to its pick, and its win offers no story again', async ({ page }) => {
  test.setTimeout(240_000);
  // Arrange: 태호's 의뢰 already won and both its stories and his 3단계 seen (in chapter 1, short of 「결산」).
  const { row, run, char } = COMMISSIONS[0];
  const hunt = runs[run];
  const seen = [...STAYING, ...bonds12(char), hunt.intro!.scene, hunt.next!.scene, `${char}_adult_3`];
  const exp = Object.fromEntries(JOINED.roster.map(id => [id, STRONG]));
  await seed(page, seedSave({ ...JOINED, seenScenes: seen, questsDone: [...QUESTS, hunt.completesQuest], party: ['ijun', 'mujin'], exp }));
  const errors = await open(page, 'scene=Lobby&seed=1', W, H);
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === row)!.state).toBe('done');

  // Act: the row again, then 출격.
  s = await listTo(page, row);
  await tap(page, s.lobby!.nodeActions[row].rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: run, fixed: [char] });
  await tap(page, s.party!.cta.rect);

  // Assert: the opening pick, no story; the win ends at the lobby button.
  s = await anyReady(page);
  expect(s.scene).toBe('Augment');
  await playToResult(page, hunt);
  s = await state(page);
  expect(s.result).toMatchObject({ outcome: 'won', story: null });
  expect(s.result!.cta.label).not.toBe('이야기 계속');
  expect(errors).toEqual([]);
});

test('@lobby a 전담 의뢰 won with its story after unseen plays that story from its row, then his 3단계, and the row goes back to 다시 토벌', async ({ page }) => {
  test.setTimeout(180_000);
  // Arrange: 태호's 의뢰 won and its story before seen, the result screen left before 「이야기 계속」
  // (in chapter 1, short of 「결산」). Nothing else leads to the story after, and his 3단계 waits on it.
  const { row, run, char } = COMMISSIONS[0];
  const hunt = runs[run], before = hunt.intro!.scene, after = hunt.next!.scene, bond3 = scenes[after].next!.scene;
  const seen = [...STAYING, ...bonds12(char), before];
  await seed(page, seedSave({ ...JOINED, seenScenes: seen, questsDone: [...QUESTS, hunt.completesQuest], party: ['ijun', 'mujin'] }));
  const errors = await open(page, 'scene=Lobby', W, H);
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === row)!.state).toBe('done');

  // Act: the list, paged to the row.
  s = await listTo(page, row);

  // Assert: its button plays the story after (뒤 이야기), not 다시 토벌.
  const button = s.lobby!.nodeActions[row];
  expect(button).toMatchObject({ enabled: true });
  expect(labelled(s, button.rect, '뒤 이야기'), '뒤 이야기 on the row').toBe(true);
  expect(labelled(s, button.rect, '다시 토벌')).toBe(false);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/commission-row-after.png` });

  // Act: the button; the story after plays, and its end goes on into his 3단계.
  await tap(page, button.rect);
  let st = await storyOf(page, after);
  expect(st).toMatchObject({ kind: 'story', run: null, replay: false });
  await skipToEnd(page, after);
  st = await storyOf(page, bond3);
  expect(st).toMatchObject({ kind: 'adult', replay: false, standIn: null });
  st = await complete(page);
  while (!(await next(page)).done) { /* the dummy lines */ }

  // Assert: back at the lobby, both recorded; the row's button is 다시 토벌 again.
  s = await arrive(page, 'Lobby');
  expect(s.progress!.seenScenes).toEqual([...seen, after, bond3]);
  s = await listTo(page, row);
  expect(labelled(s, s.lobby!.nodeActions[row].rect, '다시 토벌'), '다시 토벌 on the row').toBe(true);
  expect(errors).toEqual([]);
});
