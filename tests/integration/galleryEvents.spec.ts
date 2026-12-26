// Playwright: 회상's 이벤트 장면 (통합 할 일 8, spec docs/superpowers/specs/2026-12-26-hunt-episodes-fixed-sortie-design.md
// §4). A member's tab lists his 결속 cards, then the 이벤트 header row ("본 이벤트 n / m"), then his
// episodes; a seen one replays in Story and comes back with nothing recorded twice, a locked one says
// where it is met and what it waits for. The 이벤트 tab holds the episodes of no one; 전체 lists every
// 결속 card, then every episode, and its "해금" count counts 결속 장면 only. The grid scrolls down to
// the last episode card, and with more members than tabs the 이벤트 tab keeps the place before
// 전체 명단, which still picks a member. The episodes come from a test-only pack (episodePack.ts):
// nothing of it is in data/.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap, type Rect } from './game';
import { EP, EP_TITLE, episodePack } from './episodePack';
import { complete, next } from './play';
import type { Screens } from './screens';

type Gallery = NonNullable<Screens['gallery']>;

const scenes = JSON.parse(readFileSync(resolve('data/base/scenes.json'), 'utf8')) as Record<string, { kind: string; char?: string }>;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { name: string }>;
const theme = JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as { space: number[] };
/** The roster under test: 태호 and 이준 (the two a new game starts with). */
const ROSTER = ['taeho', 'ijun'];
/** The base pack's 결속 장면 of a member, in data order (stage 1 first). */
const bondsOf = (char: string): string[] => Object.entries(scenes).filter(([, s]) => s.kind === 'adult' && s.char === char).map(([id]) => id);
/** docs/ui/ui-direction.md §3.12: the grid starts at y 216 and shows from the cover under the tabs down to y 1040. */
const GRID = { y: 216, top: 216 - theme.space[5], bottom: 1040 };
/** The won test hunt's name (labels.ts runTitle); a place episode follows it and the lost one (both at the test place). */
const HUNT_NAME = '[시험 체육관] 토벌';
/**
 * The where-lines (episodes.ts whereLine): the story event after a win of the won hunt (its `runs`),
 * a place event after a win of either hunt, an attack after either hunt, won or lost.
 */
const WHERE = { story: `${HUNT_NAME} 승리 뒤`, won: `${HUNT_NAME} 외 1곳 승리 뒤`, any: `${HUNT_NAME} 외 1곳 뒤` };
/** What the attack on 태호 waits for besides the hunt: his first 결속 장면 (labels.ts describeCondition). */
const FIRST_BOND = `결속 장면: ${characters.taeho.name} · 1단계 열람`;

/** Where the layout shots that are not evidence go (gitignored). */
const SHOTS = '.scratch/gallery-events';

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
/** A test pack as seedPack takes it (episodePack builds it untyped; it carries its version). */
const asPack = (p: Record<string, unknown>): { version: string } => p as { version: string };
const arrive = (page: Page, scene: 'Gallery' | 'Story'): Promise<Screens> => arriveAt<Screens>(page, scene);

/** A save with 태호 and 이준 on the roster and 태호's place event seen (affection 7 from it, say). */
const seenSave = (): string => seedSave({ roster: ROSTER, party: ['taeho'], seenScenes: [EP.placeTaeho], affection: { taeho: 7 } });

/** Waits until the gallery shows `tab` with its cards dealt in. */
async function onTab(page: Page, tab: string): Promise<Gallery> {
  await tap(page, (await state(page)).gallery!.targets.tabs[tab]);
  await expect.poll(async () => {
    const g = (await state(page)).gallery!;
    return g.filter === tab && g.ready;
  }).toBe(true);
  await page.waitForTimeout(400); // the cards have dealt in
  return (await state(page)).gallery!;
}

/** The card ids of the tab shown, in reading order (row by row, left to right). */
const reading = (g: Gallery): string[] =>
  Object.entries(g.targets.cards).sort(([, a], [, b]) => a.y - b.y || a.x - b.x).map(([id]) => id);

/** True when `inner` lies inside `outer` (half a pixel of slack). */
const inside = (inner: Rect, outer: Rect): boolean =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.w <= outer.x + outer.w + 0.5 && inner.y + inner.h <= outer.y + outer.h + 0.5;

/** The published texts (uiBounds names them by their first 16 characters) that lie inside `r`. */
const textsIn = (s: Screens, r: Rect): string[] =>
  s.bounds!.filter(b => b.name.startsWith('text:') && inside(b.rect, r)).map(b => b.name.slice('text:'.length));

/** The area two rects share (0 when they do not overlap). */
const shared = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** No two published texts or buttons overlap (by more than half a pixel each way). */
function expectNoOverlap(s: Screens): void {
  const items = s.bounds!;
  const inset = (r: Rect): Rect => ({ x: r.x + 0.5, y: r.y + 0.5, w: Math.max(0, r.w - 1), h: Math.max(0, r.h - 1) });
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      expect(shared(inset(items[i].rect), inset(items[j].rect)), `${items[i].name} overlaps ${items[j].name}`).toBe(0);
    }
  }
}

/** The tab's cards: its 결속 cards above the 이벤트 header row, its episodes under it, in order. */
function expectSections(g: Gallery, bonds: string[], episodes: string[]): void {
  expect(reading(g)).toEqual([...bonds, ...episodes]);
  const head = g.targets.eventsHead!;
  expect(head, 'the 이벤트 header row').not.toBeNull();
  for (const id of bonds) expect(g.targets.cards[id].y + g.targets.cards[id].h, id).toBeLessThanOrEqual(head.y);
  for (const id of episodes) expect(g.targets.cards[id].y, id).toBeGreaterThanOrEqual(head.y + head.h);
}

test.beforeAll(() => {
  mkdirSync(EVIDENCE, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
});

test('@galleryEvents a member tab lists his 결속 cards, then his episodes; a seen one replays once, a locked one says where and what it waits for', async ({ page }) => {
  test.setTimeout(60_000);
  await seedPack(page, asPack(episodePack()));
  await seed(page, seenSave());
  const errors = await open(page, 'scene=Gallery');
  await arrive(page, 'Gallery');
  const g = await onTab(page, 'taeho');

  // His 결속 cards, the header row, then EP.story, EP.placeTaeho, EP.attack.
  const mine = [EP.story, EP.placeTaeho, EP.attack];
  expect(g.episodes.filter(e => e.char === 'taeho').map(e => e.id)).toEqual(mine);
  expectSections(g, bondsOf('taeho'), mine);
  const s = await state(page);
  expect(textsIn(s, g.targets.eventsHead!)).toEqual(['이벤트', '본 이벤트', '1', '/ 3']);

  // The seen place event: playable, with its kind on its picture and its title.
  const byId = Object.fromEntries(g.episodes.map(e => [e.id, e]));
  expect(byId[EP.placeTaeho]).toMatchObject({ state: 'seen', type: 'place', title: EP_TITLE.placeTaeho, missing: [] });
  expect(textsIn(s, g.targets.cards[EP.placeTaeho])).toEqual(expect.arrayContaining(['장소 이벤트', EP_TITLE.placeTaeho.slice(0, 16)]));
  // The locked attack: where it is met (after a won or a lost hunt), then his first 결속 장면.
  expect(byId[EP.attack]).toMatchObject({ state: 'locked', type: 'attack', missing: [WHERE.any, FIRST_BOND] });
  expect(textsIn(s, g.targets.cards[EP.attack])).toEqual(expect.arrayContaining(['아직 못 본 이벤트', WHERE.any.slice(0, 16), FIRST_BOND.slice(0, 16)]));
  expect(byId[EP.story]).toMatchObject({ state: 'locked', type: 'story', missing: [WHERE.story] });
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${EVIDENCE}/gallery-events-member.png` });

  // The seen one replays in Story from the gallery and comes back with nothing recorded twice.
  const before = (await state(page)).progress!;
  await tap(page, (await state(page)).gallery!.targets.cards[EP.placeTaeho]);
  let v = (await arrive(page, 'Story')).story!;
  expect(v).toMatchObject({ sceneId: EP.placeTaeho, from: 'Gallery', replay: true });
  v = await complete(page);
  await next(page);
  expect((await next(page)).done).toBe(true);
  const back = await arrive(page, 'Gallery');
  expect(back.progress!.seenScenes.filter(id => id === EP.placeTaeho)).toHaveLength(1);
  expect(back.progress!.seenScenes).toEqual(before.seenScenes);
  expect(back.progress!.affection).toEqual(before.affection);
  expect(back.gallery!.episodes.find(e => e.id === EP.placeTaeho)!.state).toBe('seen');

  // A tap on the locked attack (back on 전체) lists its conditions.
  await page.waitForTimeout(400);
  await tap(page, (await state(page)).gallery!.targets.cards[EP.attack]);
  await expect.poll(async () => (await state(page)).gallery!.modal).toBe('conditions');
  expect(errors).toEqual([]);
});

test('@galleryEvents the 이벤트 tab shows only the episodes of no one, under its header row', async ({ page }) => {
  await seedPack(page, asPack(episodePack()));
  await seed(page, seenSave());
  const errors = await open(page, 'scene=Gallery');
  const first = (await arrive(page, 'Gallery')).gallery!;
  expect(Object.keys(first.targets.tabs)).toEqual(['all', ...ROSTER, 'events']);
  const g = await onTab(page, 'events');

  expect(reading(g)).toEqual([EP.placeAll]);
  expect(g.targets.eventsHead).toMatchObject({ y: GRID.y });
  expectSections(g, [], [EP.placeAll]);
  expect(g.episodes.find(e => e.id === EP.placeAll)).toMatchObject({ char: null, state: 'locked', type: 'place', missing: [WHERE.won] });
  const s = await state(page);
  expect(textsIn(s, g.targets.eventsHead!)).toEqual(['이벤트', '본 이벤트', '0', '/ 1']);
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${EVIDENCE}/gallery-events-tab.png` });
  expect(errors).toEqual([]);
});

test('@galleryEvents 전체 lists every 결속 card, then every episode; its 해금 count counts 결속 장면 only', async ({ page }) => {
  await seedPack(page, asPack(episodePack()));
  await seed(page, seenSave());
  const errors = await open(page, 'scene=Gallery');
  const g = (await arrive(page, 'Gallery')).gallery!;
  await page.waitForTimeout(400);
  expect(g.filter).toBe('all');

  const bonds = ROSTER.flatMap(bondsOf);
  const all = [EP.story, EP.placeTaeho, EP.attack, EP.placeAll];
  expect(g.entries.map(e => e.id)).toEqual(bonds);
  expect(g.episodes.map(e => e.id)).toEqual(all);
  expectSections(g, bonds, all);
  // One episode is seen and no 결속 장면 is: the count says 0 of the 결속 cards.
  expect(g.total).toBe(bonds.length);
  expect(g.unlocked).toBe(0);
  const s = await state(page);
  expect(s.bounds!.map(b => b.name)).toEqual(expect.arrayContaining(['text:해금', `text:/ ${bonds.length}`]));
  expect(textsIn(s, g.targets.eventsHead!)).toEqual(['이벤트', '본 이벤트', '1', `/ ${all.length}`]);
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${EVIDENCE}/gallery-events-all.png` });
  expect(errors).toEqual([]);
});

/** Eight more place events of no one at the test place, so 전체 has more rows than fit. Dummy text only. */
const MORE = Array.from({ length: 8 }, (_, i) => `test_ep_more_${i + 1}`);
/** episodePack() with the MORE episodes. */
function longPack(): Record<string, unknown> {
  const pack = episodePack() as { scenes: Record<string, unknown>; scripts: Record<string, unknown>; scriptTitles: Record<string, string> };
  for (const id of MORE) {
    pack.scenes[id] = { id, kind: 'episode', requires: [], script: id, onComplete: {}, episode: { type: 'place', place: 'test_gym' } };
    pack.scripts[id] = [{ text: `[${id} 첫 줄]` }, { text: `[${id} 끝]`, end: true }];
    pack.scriptTitles[id] = `[${id}]`;
  }
  return pack;
}

test('@galleryEvents 전체 scrolls down to its last episode card, the header row moving with the grid', async ({ page }) => {
  await seedPack(page, asPack(longPack()));
  await seed(page, seenSave());
  const errors = await open(page, 'scene=Gallery');
  let g = (await arrive(page, 'Gallery')).gallery!;
  await page.waitForTimeout(400);
  const last = MORE[MORE.length - 1];
  expect(reading(g).at(-1)).toBe(last);
  // The grid can scroll exactly as far as the last row's bottom edge lies under the band at y 1040.
  const low = g.targets.cards[last];
  expect(low.y + low.h).toBeGreaterThan(GRID.bottom);
  expect(g.scrollMax).toBeCloseTo(low.y + low.h - GRID.bottom, 0);
  const head = g.targets.eventsHead!;

  const mid = await pagePoint(page, { x: 72, y: GRID.top, w: 1776, h: GRID.bottom - GRID.top });
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, 3000);
  await expect.poll(async () => (await state(page)).gallery!.scroll).toBe(g.scrollMax);
  g = (await state(page)).gallery!;
  const shown = g.targets.cards[last];
  expect(shown.y).toBeGreaterThanOrEqual(GRID.top);
  expect(shown.y + shown.h).toBeLessThanOrEqual(GRID.bottom + 0.5);
  expect(g.targets.eventsHead!.y).toBeCloseTo(head.y - g.scroll, 0);
  await page.screenshot({ path: `${SHOTS}/scrolled.png` });

  // The last card takes taps once it shows: locked, it lists its conditions.
  await tap(page, shown);
  await expect.poll(async () => (await state(page)).gallery!.modal).toBe('conditions');
  expect(errors).toEqual([]);
});

/** Six members more than the tabs hold (dummy names; base skills), so the tab row ends with 전체 명단. */
const EXTRA = Array.from({ length: 6 }, (_, n) => `extra_${n}`);
/** episodePack() with the EXTRA members. */
function crowdedPack(): Record<string, unknown> {
  const pack = episodePack() as { characters: Record<string, unknown> };
  for (const [i, id] of EXTRA.entries()) {
    pack.characters[id] = {
      id, name: `대원${i}`, base: { hp: 80, atk: 12, def: 4, spd: 9, crit: 0, reflect: 0 },
      skills: ['ijun_strike'], outfits: [{ id: `${id}_default`, requires: [] }], portrait: `${id}_portrait`,
    };
  }
  return pack;
}

test('@galleryEvents with more members than tabs, 이벤트 keeps the place before 전체 명단, which still picks a member', async ({ page }) => {
  await seedPack(page, asPack(crowdedPack()));
  await seed(page, seedSave({ roster: [...ROSTER, ...EXTRA], party: ['taeho'], seenScenes: [EP.placeTaeho] }));
  const errors = await open(page, 'scene=Gallery');
  let s = await arrive(page, 'Gallery');
  const tabs = s.gallery!.targets.tabs;
  // 전체, the first five members, then 이벤트 in the seventh place; the eighth is 전체 명단.
  expect(Object.keys(tabs)).toEqual(['all', ...ROSTER, ...EXTRA.slice(0, 3), 'events']);
  expect(tabs.events.x).toBeGreaterThan(tabs[EXTRA[2]].x);
  const picker = s.bounds!.find(b => b.name === 'button:roster-picker')!;
  expect(picker, 'the 전체 명단 button').toBeDefined();
  expect(picker.rect.x).toBeGreaterThan(tabs.events.x);
  expectInsideSafe(s);

  const g = await onTab(page, 'events');
  expect(reading(g)).toEqual([EP.placeAll]);
  await page.screenshot({ path: `${SHOTS}/crowded.png` });

  // 전체 명단 picks a member who has no tab of his own.
  await tap(page, picker.rect);
  const field = page.locator('#roster-search');
  await expect(field).toBeVisible();
  await field.fill('대원5');
  await tap(page, { x: 92, y: 194, w: 268, h: 324 });
  await expect(field).toHaveCount(0);
  await expect.poll(async () => (await state(page)).gallery!.filter).toBe(EXTRA[5]);
  s = await state(page);
  expect(s.gallery!.targets.eventsHead).toBeNull();
  expect(errors).toEqual([]);
});
