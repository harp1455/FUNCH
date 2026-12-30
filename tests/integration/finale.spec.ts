// Playwright @chapter (통합 할 일 7, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md
// §2 and §4): the end of chapter 1 played through from the lobby's primary button — 6화 「불가마」, the
// 찜질방 hunt, 7화 「김 서린 휴게실」, 8화 「구장의 주인」, the 야구장 hunt and 9화 「결산」 — and then
// chapter 2, which has no node yet: back in the lobby the chapter-open card shows once and 확인
// closes it; the goal card and the 이야기 tile say 준비 중; the primary replays the last hunt of
// chapter 1; the story list has a tab per chapter, chapter 1's rows page and chapter 2's tab says
// its story is still to come; a reload does not show the card again. Every id, title and count the
// checks expect comes from data/. The hunts are won on AUTO at 2× by a party seeded well above them
// (level 10, every 강화 at its top), 태호 and 이준 as saved; 무진, who has fought, stays out of it
// and stays fresh for the replay the lobby offers at the end.
// Real time (helpers in game.ts, play.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, pagePoint, seed, seedSave, state as stateOf, tap } from './game';
import { leave, playToResult, settle, skipThroughChoices, type HuntDef } from './play';
import type { Screen, Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const runs = read<Record<string, HuntDef & { name?: string; completesQuest?: string; next?: { scene: string }; rewards: { currency: number }; commission?: string }>>('data/base/runs.json');
const scenes = read<Record<string, { kind: string; next?: { run: string } }>>('data/base/scenes.json');
const chapters = read<Record<string, { id: string; title: string; nodes: { id: string; type: string; ref: string }[] }>>('data/base/chapters.json');

/** What the lobby and the story list say for a chapter with no node yet (src/scenes/ChapterList.ts CHAPTER_SOON), and the chapter-open card's line for it (chapterOpenPopup.ts CHAPTER_SOON_LINE). */
const CHAPTER_SOON = '다음 이야기는 준비 중이에요';
const CHAPTER_SOON_LINE = '다음 이야기는 준비 중이에요. 지난 장의 토벌과 결속 장면은 계속 즐길 수 있어요.';

const CH1 = chapters.ch1.nodes;
const [CH1_ID, CH2_ID] = Object.keys(chapters);
/** Chapter 1 up to 무진's join: every story before 「불가마」 seen, every hunt before 찜질방 won. */
const BEFORE = CH1.slice(0, CH1.findIndex(n => n.ref === 'ch1_sauna'));
const SEEN = ['prologue_world', ...BEFORE.filter(n => n.type === 'scene' && scenes[n.ref].kind === 'story').map(n => n.ref)];
const WON = BEFORE.filter(n => n.type === 'run').map(n => runs[n.ref].completesQuest!);
/** The exp of level 10 (config levelExpBase 60, levelExpStep 30), with every 강화 at its top (data/base/upgrades.json): far above the hunts, so AUTO wins them. */
const STRONG = 1560;
const upgrades = read<{ stat: string; maxLevel: number }[]>('data/base/upgrades.json');
const TOP = Object.fromEntries(upgrades.map(u => [u.stat, u.maxLevel]));
const PARTY = ['taeho', 'ijun'];

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** The primary's step on the lobby as it is now, after the lobby is ready. */
async function primary(page: Page): Promise<NonNullable<Screens['lobby']>['buttons']['sortie']> {
  return (await arrive(page, 'Lobby')).lobby!.buttons.sortie;
}

/**
 * From the lobby, where the primary is 이야기 to `scene` (a story whose `next` is a hunt): the story
 * through its choices, the party screen it chains into, 출격, the hunt on AUTO to a win, and the
 * result's 이야기 계속 into the story after it, through its choices; ends where that story leaves.
 */
async function storyAndHunt(page: Page, scene: string): Promise<void> {
  const run = scenes[scene].next!.run;
  expect(await primary(page)).toMatchObject({ label: '이야기', enabled: true, step: { kind: 'scene', ref: scene } });
  await tap(page, (await primary(page)).rect);
  let s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: scene, from: 'Lobby', replay: false });
  await skipThroughChoices(page, scene);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: run });
  await tap(page, s.party!.cta.rect);
  await leave(page, 'Party');
  await playToResult(page, runs[run]);
  await expect.poll(async () => (await state(page)).result?.ready, { timeout: 30_000 }).toBe(true);
  s = await state(page);
  expect(s.result).toMatchObject({ outcome: 'won', story: runs[run].next!.scene, cta: { label: '이야기 계속', enabled: true } });
  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: runs[run].next!.scene, replay: false });
  await skipThroughChoices(page, runs[run].next!.scene);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@chapter the end of chapter 1 plays from the primary through 「결산」, and chapter 2 opens once, 준비 중', async ({ page }) => {
  test.setTimeout(900_000);
  // Arrange: just before 「불가마」; 무진 joined and has fought, so he stays out of the saved party of two.
  await seed(page, seedSave({
    seenScenes: SEEN, questsDone: WON, flags: ['join_mujin'], roster: [...PARTY, 'mujin'], party: PARTY,
    exp: { taeho: STRONG, ijun: STRONG, mujin: STRONG }, upgradeLevels: Object.fromEntries(PARTY.map(id => [id, TOP])),
  }));
  const errors = await open(page, 'scene=Lobby&seed=1');

  // Act: 6화 and 찜질방, 7화; 8화 and 야구장, 9화.
  await storyAndHunt(page, 'ch1_sauna');
  let s = await arrive(page, 'Lobby');
  expect(s.progress!.chapter).toBe(CH1_ID);
  expect(s.lobby!.modal).toBeNull();
  await storyAndHunt(page, 'ch1_ballpark');

  // Assert: back in the lobby, now in chapter 2, its card up once (CHAPTER 02, 제2장 개방, 준비 중).
  s = await arrive(page, 'Lobby');
  expect(s.progress!.chapter).toBe(CH2_ID);
  expect(s.progress!.seenScenes).toContain('ch1_finale');
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapterOpen');
  await settle(page);
  s = await state(page);
  expect(s.lobby!.chapterOpen).toMatchObject({
    chapter: CH2_ID, label: 'CHAPTER 02', title: `${chapters[CH2_ID].title} 개방`, line: CHAPTER_SOON_LINE, ok: { enabled: true },
  });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/lobby-chapter-open.png` });

  // Act: 확인.
  await tap(page, s.lobby!.chapterOpen!.ok.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal ?? null).toBeNull();
  s = await state(page);

  // Assert: the 준비 중 lobby. The primary replays 야구장, chapter 1's last hunt.
  const lastHunt = CH1.filter(n => n.type === 'run' && runs[n.ref].commission === undefined).at(-1)!.ref;
  expect(s.lobby!.chapter).toEqual({ id: CH2_ID, soon: true });
  expect(s.lobby!.nodes).toEqual([]);
  expect(s.lobby!.goalNext).toBe(CHAPTER_SOON);
  expect(s.lobby!.buttons.story.caption).toBe(`${chapters[CH2_ID].title} 준비 중`);
  expect(s.lobby!.buttons.story.caption).not.toContain('·');
  expect(s.lobby!.buttons.sortie).toMatchObject({
    label: '출격', sub: `${runs[lastHunt].name} 다시 토벌`, enabled: true, step: { kind: 'run', ref: lastHunt, replay: true },
  });
  const numbers = (st: Screens): number => st.bounds!.filter(b => b.name === 'text:CHAPTER 02').length;
  expect(numbers(s)).toBe(1); // the goal card's
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/lobby-ch2-soon.png` });

  // Act: 이야기 opens the list on chapter 2.
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  // The panel has slid in (Modal.OPENED): the rects published from then on are where the tabs rest.
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);
  s = await state(page);

  // Assert: a tab per chapter, chapter 2's selected; no rows, no counts, the 준비 중 line in their place,
  // in the middle of the list (centred on the screen); no chapter number over the list's title (the tabs name the chapters).
  let list = s.lobby!.chapterList!;
  const tabsAtRest = list.tabs;
  expect(Object.keys(list.tabs)).toEqual([CH1_ID, CH2_ID]);
  expect(list).toMatchObject({ chapter: CH2_ID, counts: [], empty: CHAPTER_SOON, scroll: { first: 0, total: 0 }, bar: null });
  expect(list.tabs[CH2_ID]).toMatchObject({ selected: true, label: chapters[CH2_ID].title, enabled: true });
  expect(list.tabs[CH1_ID]).toMatchObject({ selected: false, label: chapters[CH1_ID].title, enabled: true });
  expect(s.lobby!.nodeActions).toEqual({});
  // The goal card under the list says it too; the list's line is the later one (the popup draws over the lobby).
  const soonTexts = s.bounds!.filter(b => b.name === `text:${CHAPTER_SOON.slice(0, 16)}`);
  expect(soonTexts).toHaveLength(2);
  const soonRect = soonTexts.at(-1)!.rect;
  expect(Math.abs(soonRect.x + soonRect.w / 2 - 960)).toBeLessThan(2);
  expect(soonRect.y).toBeGreaterThan(list.tabs[CH2_ID].rect.y + list.tabs[CH2_ID].rect.h + 100);
  expect(numbers(s)).toBe(1);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/chapter-list-tabs-ch2.png` });

  // Act: the chapter 1 tab.
  await tap(page, list.tabs[CH1_ID].rect);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.chapter).toBe(CH1_ID);
  s = await state(page);
  list = s.lobby!.chapterList!;

  // Assert: the tabs stand where they were published as the list came to rest (they do not move with a tab).
  expect(list.tabs[CH2_ID].rect).toEqual(tabsAtRest[CH2_ID].rect);
  expect(list.tabs[CH1_ID].rect).toEqual(tabsAtRest[CH1_ID].rect);
  // Every main-path node done, so no next node: the list opens with the first scene or run that can
  // still be played for the first time in view (태호's first 결속 장면, on the last page), its button on.
  const rows = CH1.filter(n => n.type !== 'minigame');
  // The main path: its stories and hunts, less the 전담 의뢰 at the end of the list (통합 14).
  const main = rows.filter(n => (n.type === 'run' && runs[n.ref].commission === undefined) || (n.type === 'scene' && scenes[n.ref].kind === 'story')).length;
  const bond = rows.filter(n => n.type === 'scene' && scenes[n.ref].kind === 'adult').length;
  const firstBond = rows.findIndex(n => n.type === 'scene' && scenes[n.ref].kind === 'adult');
  expect(list.counts).toEqual([`본편 ${main} / ${main}`, `결속 장면 0 / ${bond}`]);
  expect(list.tabs[CH1_ID].selected).toBe(true);
  expect(list.scroll.fit).toBeLessThan(rows.length);
  expect(list.bar).not.toBeNull();
  expect(list).toMatchObject({ empty: null, scroll: { first: firstBond - list.scroll.fit + 1, total: rows.length } });
  expect(s.lobby!.nodeActions[rows[firstBond].id]).toMatchObject({ enabled: true });
  const inView = (first: number): string[] => rows.slice(first, first + list.scroll.fit).map(n => n.id);
  // The row numbers: two-digit texts in the list's left column (where its tabs begin), not the lobby's numbers under it.
  const left = list.tabs[CH1_ID].rect.x;
  const numbered = (st: Screens): string[] => st.bounds!.filter(b => /^text:\d\d$/.test(b.name) && Math.abs(b.rect.x - left) < 2).map(b => b.name);

  // Act: the wheel over the rows pages back to the first.
  const bar = list.bar!;
  const at = await pagePoint(page, { x: 960, y: bar.y + bar.h / 2, w: 1, h: 1 });
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < rows.length; i++) await page.mouse.wheel(0, -120);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.scroll.first).toBe(0);
  await page.waitForTimeout(200);
  s = await state(page);

  // Assert: the first rows, numbered from 01, each in view with its button.
  expect(numbered(s)).toEqual(inView(0).map((_, i) => `text:${String(i + 1).padStart(2, '0')}`));
  expect(Object.keys(s.lobby!.nodeActions).every(id => inView(0).includes(id))).toBe(true);
  expect(s.lobby!.nodeActions[rows[0].id]).toMatchObject({ enabled: true }); // 발령 again
  // The rows end above the panel's foot, and the counts sit under the tabs.
  const [tabRect] = [list.tabs[CH1_ID].rect];
  const countRect = s.bounds!.find(b => b.name === `text:${list.counts[0]}`)!.rect;
  expect(countRect.y).toBeGreaterThanOrEqual(tabRect.y + tabRect.h - 12); // the tab's touch target reaches 12 below its face
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/chapter-list-tabs-ch1.png` });

  // Act: the wheel over the rows pages to the end.
  for (let i = 0; i < rows.length; i++) await page.mouse.wheel(0, 120);
  const last = rows.length - list.scroll.fit;
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.scroll.first).toBe(last);
  await page.waitForTimeout(200);
  s = await state(page);

  // Assert: the last rows, numbered on from the first page, each in view with its button.
  expect(numbered(s)).toEqual(inView(last).map((_, i) => `text:${String(last + i + 1).padStart(2, '0')}`));
  expect(Object.keys(s.lobby!.nodeActions).every(id => inView(last).includes(id))).toBe(true);
  expect(s.lobby!.nodeActions[rows.find(n => n.ref === lastHunt)!.id]).toMatchObject({ enabled: true });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/chapter-list-tabs-ch1-page2.png` });

  // Act: a reload.
  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  s = await arrive(page, 'Lobby');
  await page.waitForTimeout(800);
  s = await state(page);

  // Assert: still chapter 2, no card.
  expect(s.progress!.chapter).toBe(CH2_ID);
  expect(s.lobby!.modal).toBeNull();
  expect(s.lobby!.chapterOpen).toBeNull();
  expect(errors).toEqual([]);
});
