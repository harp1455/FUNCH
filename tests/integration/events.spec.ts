// Playwright: the season events on screen (spec 2026-12-23-season-events §2.5, D4-D7, D10)
// in the single-file build. The season fixture (tests/unit/fixtures/season/pack.json, plain words)
// is installed as a downloaded content pack (seedPack), and the event clock is pinned with the test
// seam window.__funchNow (src/env.d.ts), so every phase is reached without waiting for a date.
// Covers the lobby's 이벤트 plate, banner and dots, the event hub (tabs, rows, CTA, the list of
// past events, the empty state), the way back from a story and a hunt started there, claiming,
// the new-event notice, and the season's marks on the other screens: the title chip on the
// player plate and the title picker (D7), the limited character among those still to come on
// the party screen (D8), and the gallery's season scenes (D9).
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, hold, open, seed, seedPack, seedSave, state as stateOf, tap, type Rect, type SaveOverrides } from './game';
import { playToResult } from './play';
import type { Screens } from './screens';

const arrive = (page: Page, scene: 'Lobby' | 'Event' | 'Story' | 'Party' | 'Run' | 'Result' | 'Gallery'): Promise<Screens> => arriveAt<Screens>(page, scene);
const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);

/** The season fixture as the unit tests load it: one event "winter", 2027-01-01 05:00 to 2027-01-15 05:00 KST, reward days to 01-22 05:00. */
type SeasonPack = { version: string; events: Record<string, { title: string }>; runs: Record<string, { battles: string[][] }> };
const fixture = JSON.parse(readFileSync(resolve('tests/unit/fixtures/season/pack.json'), 'utf8')) as SeasonPack;
/**
 * The fixture over the base pack: its hunt meets only its own enemy (the fixture's second one is
 * not in the base pack, and a pack that names an unknown enemy is not installed).
 */
const season: SeasonPack = {
  ...fixture,
  runs: Object.fromEntries(Object.entries(fixture.runs).map(([id, r]) => [id, { ...r, battles: r.battles.map(b => b.map(() => 'snowman')) }])),
};
/** The season with a twenty-character event title (UTF-16 length), for the fit checks. */
const LONG_TITLE = '겨울 지부 송년회와 눈길 토벌 대작전';
const longSeason: SeasonPack = { ...season, events: { winter: { ...season.events.winter, title: LONG_TITLE } } };
/** The event's picture: a shipped city picture under the event's art key (the fixture ships none). */
const seasonArt = { 'event_winter.webp': { data: readFileSync(resolve('assets/ui/city_lounge.webp')) } };
/** The hunt as play.ts plays it to its result. */
const HUNT = { battles: season.runs.winter_hunt.battles, augmentChoices: 2 };

/** Times on the event clock, KST. */
const AT = {
  before: Date.parse('2026-12-20T12:00:00+09:00'),
  open: Date.parse('2027-01-03T12:00:00+09:00'),
  grace: Date.parse('2027-01-17T12:00:00+09:00'),
  closed: Date.parse('2027-02-01T12:00:00+09:00'),
} as const;

/** The opening story (config openingScene) seen, so the title would go on to the lobby and the notice may show. */
const PAST_OPENING = ['prologue_world'];
/** Where the notice keeps the events it announced (src/platform/eventsSeen.ts), apart from the save. */
const SEEN_KEY = 'funch.events.seen';

type Start = {
  scene?: 'Lobby' | 'Event' | 'Title' | 'Party' | 'Gallery';
  w?: number;
  h?: number;
  /** The save beyond the opening seen. */
  save?: SaveOverrides;
  /** Whether the notice has announced the pack's events already on this device (default: yes, so it stays out of the way). */
  announced?: boolean;
  pack?: SeasonPack;
  /** The pictures installed with the pack (default: the event's art, seasonArt). */
  art?: Record<string, { data: Buffer }>;
};

/** Installs the season, a save and (unless `announced` is false) the announced list of its events, pins the clock at `t` and opens `scene`. */
async function start(page: Page, t: number, opts: Start = {}): Promise<string[]> {
  const pack = opts.pack ?? season;
  await seedPack(page, pack, opts.art ?? seasonArt);
  const save = opts.save ?? {};
  await seed(page, seedSave({ ...save, seenScenes: [...PAST_OPENING, ...(save.seenScenes ?? [])] }));
  if (opts.announced !== false) await page.evaluate(([k, ids]) => localStorage.setItem(k, JSON.stringify(ids)), [SEEN_KEY, Object.keys(pack.events)] as const);
  await page.addInitScript((at) => { window.__funchNow = () => at; }, t);
  return open(page, `scene=${opts.scene ?? 'Lobby'}`, opts.w, opts.h);
}

/**
 * Moves the event clock to `t` and tells the game the app came back to the front, the way a browser
 * tab does ('visibilitychange') or the Android app does ('resume'); the screens work the events out
 * again at once. `null`: no word at all, so only a screen's own timer (config eventRefreshMs) sees it.
 */
async function moveClock(page: Page, t: number, how: 'visibilitychange' | 'resume' | null = 'visibilitychange'): Promise<void> {
  await page.evaluate(({ at, how }) => {
    window.__funchNow = () => at;
    if (how) document.dispatchEvent(new Event(how));
  }, { at: t, how });
}

/** Taps the dialogue until the story that is up (or, given, story `sceneId`) has ended and the game has gone on from it. */
async function finishStory(page: Page, sceneId?: string): Promise<void> {
  await expect.poll(async () => {
    const s = await state(page);
    if (s.scene !== 'Story' || (sceneId !== undefined && s.story?.sceneId !== sceneId)) return true;
    if (s.story?.ready) await tap(page, s.story.targets.dialogue);
    return false;
  }, { timeout: 20_000, intervals: [300] }).toBe(true);
}

/** A copy of the season with `edit` applied to its scenes and runs (for the ways a story or a hunt goes on). */
function seasonWith(edit: (p: { scenes: Record<string, { requires: unknown[]; next?: { scene: string } | { run: string } }>; runs: Record<string, { next?: { scene: string } }> }) => void): SeasonPack {
  const copy = JSON.parse(JSON.stringify(season)) as SeasonPack;
  edit(copy as unknown as Parameters<typeof edit>[0]);
  return copy;
}

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Every rect is at least the theme's touchMin (88 px) each way. */
function expectTouchable(rects: Rect[]): void {
  for (const r of rects) {
    expect(r.w).toBeGreaterThanOrEqual(88);
    expect(r.h).toBeGreaterThanOrEqual(88);
  }
}

for (const [w, h] of [[1920, 1080], [2400, 1080], [1920, 1440]] as const) {
  test(`@events the lobby banner stands under the player plate clear of every control (${w}x${h})`, async ({ page }) => {
    // Arrange
    const errors = await start(page, AT.open, { w, h });

    // Act
    const s = await arrive(page, 'Lobby');

    // Assert
    const l = s.lobby!, banner = l.events.banner!;
    expect(banner).toMatchObject({ eventId: 'winter', phase: 'open', title: '겨울 지부 송년회', left: 'D-11', dot: true });
    for (const b of [...Object.values(l.buttons), l.events.entry]) expect(overlaps(banner.rect, b.rect)).toBe(false);
    for (const z of l.talkTargets) expect(overlaps(banner.rect, z)).toBe(false);
    expect(overlaps(banner.rect, l.wallet)).toBe(false);
    expectInsideSafe(s);
    if (w === 1920 && h === 1080) expectTouchable([l.events.entry.rect, banner.rect]);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${EVIDENCE}/events-lobby-banner-${w}x${h}.png` });
    expect(errors).toEqual([]);
  });
}

test('@events the banner and the dots show only while the event is open or in its reward days', async ({ page }) => {
  // Arrange: the event is still coming.
  const errors = await start(page, AT.before);
  let l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.events.banner).toBeNull();
  expect(l.events.entry).toMatchObject({ enabled: true, dot: false });
  expect(l.talkTargets).toHaveLength(1);

  // Act + Assert: it opens (a story waits to be played, so both dots).
  await moveClock(page, AT.open);
  await expect.poll(async () => (await state(page)).lobby!.events.banner?.phase ?? null).toBe('open');
  l = (await state(page)).lobby!;
  expect(l.events.entry.dot).toBe(true);
  expect(l.events.banner!.dot).toBe(true);
  expect(l.talkTargets).toHaveLength(2);

  // Its reward days with nothing to claim: the banner stays, without a dot.
  await moveClock(page, AT.grace);
  await expect.poll(async () => (await state(page)).lobby!.events.banner?.phase ?? null).toBe('grace');
  l = (await state(page)).lobby!;
  expect(l.events.banner!.left).toBe('마감 D-4');
  expect(l.events.banner!.dot).toBe(false);
  expect(l.events.entry.dot).toBe(false);

  // Over: no banner, no dot, the 이벤트 plate stays.
  await moveClock(page, AT.closed);
  await expect.poll(async () => (await state(page)).lobby!.events.banner).toBeNull();
  l = (await state(page)).lobby!;
  expect(l.events.entry).toMatchObject({ enabled: true, dot: false });
  expect(l.talkTargets).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('@events in its reward days a reward to claim puts the dot on the banner and the plate', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.grace, { save: { seenScenes: ['winter_story_1'] } });

  // Act
  const l = (await arrive(page, 'Lobby')).lobby!;

  // Assert
  expect(l.events.banner).toMatchObject({ phase: 'grace', dot: true });
  expect(l.events.entry.dot).toBe(true);
  expect(errors).toEqual([]);
});

test('@events the hub opens from the banner and from the 이벤트 plate, and its back plate returns to the lobby', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open);
  let l = (await arrive(page, 'Lobby')).lobby!;

  // Act: the plate.
  await tap(page, l.events.entry.rect);
  let e = (await arrive(page, 'Event')).event!;

  // Assert
  expect(e).toMatchObject({ eventId: 'winter', phase: 'open', title: '겨울 지부 송년회', period: '1월 1일 05:00 ~ 1월 15일 05:00', left: 'D-11', tab: 'story', empty: false, art: 'art' });
  expect(e.nodes.map(n => [n.id, n.state, n.limited])).toEqual([['n1', 'open', true], ['n2', 'locked', true], ['n3', 'locked', true], ['n4', 'locked', true]]);
  expect(e.nodes[0]).toMatchObject({ line: '아직 보지 않았어요', playable: true, button: { label: '보기', enabled: true, lit: true } });
  expect(e.nodes[1]).toMatchObject({ line: '이야기: 송년회 준비 열람', playable: false, button: null });
  expect(e.cta).toMatchObject({ label: '다음 — 송년회 준비', kind: 'play', enabled: true });
  expect(e.tabs.story).toMatchObject({ label: '이야기 0/4', dot: true });
  expect(e.tabs.rewards).toMatchObject({ label: '보상 0/3', dot: false });
  expectTouchable([e.targets.back, e.targets.past.rect, e.tabs.story.rect, e.tabs.rewards.rect, e.cta!.rect, e.nodes[0].button!.rect]);
  expectInsideSafe(await state(page));

  // Act: back, then the banner.
  await tap(page, e.targets.back);
  l = (await arrive(page, 'Lobby')).lobby!;
  await tap(page, l.events.banner!.rect);
  e = (await arrive(page, 'Event')).event!;
  expect(e.eventId).toBe('winter');
  await page.screenshot({ path: `${EVIDENCE}/events-hub-story.png` });

  // The 보상 tab: every reward waits on its condition, 모두 받기 is off.
  await tap(page, e.tabs.rewards.rect);
  await expect.poll(async () => (await state(page)).event!.tab).toBe('rewards');
  e = (await state(page)).event!;
  expect(e.rewards.map(r => [r.id, r.state, r.gives, r.button?.label])).toEqual([
    ['r1', 'locked', '+100', '잠김'], ['r2', 'locked', '+200 · 칭호 「눈길 개척자」', '잠김'], ['r3', 'locked', '칭호 「송년회 손님」', '잠김'],
  ]);
  // Each locked reward says what it waits on, on a line of its own; none is lit.
  expect(e.rewards[0].line).toBe('이야기: 송년회 준비 열람');
  expect(e.rewards.every(r => r.line !== null && r.button?.lit === false)).toBe(true);
  expect(e.claimAll).toMatchObject({ enabled: false });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-rewards.png` });
  expect(errors).toEqual([]);
});

/** The season with its hunt row also waiting on 민호's affection (progress outside the event's own rows). */
function seasonGatedHunt(): SeasonPack {
  const pack = JSON.parse(JSON.stringify(season)) as SeasonPack & { events: Record<string, { nodes: { requires: unknown[] }[] }> };
  pack.events.winter.nodes[1].requires.push({ kind: 'affection', char: 'minho', gte: 30 });
  return pack;
}

test('@events an open event whose rows left wait on outside progress says they open on their conditions, not all done', async ({ page }) => {
  // Arrange: the first story seen and its reward claimed; the hunt waits on 민호's affection, the rest on the hunt.
  const errors = await start(page, AT.open, { scene: 'Event', pack: seasonGatedHunt(), save: { seenScenes: ['winter_story_1'], eventClaims: ['winter:r1'] } });

  // Act
  const e = (await arrive(page, 'Event')).event!;

  // Assert
  expect(e.nodes.map(n => n.state)).toEqual(['done', 'locked', 'locked', 'locked']);
  expect(e.nodes[1]).toMatchObject({ line: '민호 호감도 30 이상 (현재 0)', button: null });
  expect(e.rewards.map(r => r.state)).toEqual(['claimed', 'locked', 'locked']);
  expect(e.cta).toMatchObject({ kind: 'none', label: '조건을 채우면 열려요', enabled: false });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-locked.png` });
  expect(errors).toEqual([]);
});

/** The season with the regular 도윤 named before the season's 민호 in the event's characters. */
function seasonFacing(): SeasonPack {
  const pack = JSON.parse(JSON.stringify(season)) as SeasonPack & { events: Record<string, { chars?: string[] }> };
  pack.events.winter.chars = ['doyun', 'minho'];
  return pack;
}

test('@events with no art of its own the hub shows the limited character\'s standing, not a regular one listed ahead of him', async ({ page }) => {
  // Arrange: no picture of the event's own; both characters have a standing (shipped pictures stand in).
  const standings = {
    'doyun_default_neutral.webp': { data: readFileSync(resolve('assets/ui/city_gym.webp')) },
    'minho_default_neutral.webp': { data: readFileSync(resolve('assets/ui/city_bay.webp')) },
  };
  const errors = await start(page, AT.open, { scene: 'Event', pack: seasonFacing(), art: standings });

  // Act
  const e = (await arrive(page, 'Event')).event!;

  // Assert
  expect(e).toMatchObject({ eventId: 'winter', art: 'char', artChar: 'minho' });
  expect(errors).toEqual([]);
});

test('@events with no picture at all the hub draws the limited character as its stand-in', async ({ page }) => {
  // Arrange: neither the event's art nor any standing is installed.
  const errors = await start(page, AT.open, { scene: 'Event', pack: seasonFacing(), art: {} });

  // Act
  const e = (await arrive(page, 'Event')).event!;

  // Assert
  expect(e).toMatchObject({ eventId: 'winter', art: 'none', artChar: 'minho' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-no-art.png` });
  expect(errors).toEqual([]);
});

test('@events a story played from the hub comes back to the hub, and what it opened is open there', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open, { scene: 'Event' });
  let e = (await arrive(page, 'Event')).event!;

  // Act
  await tap(page, e.nodes[0].button!.rect);
  const s = (await arrive(page, 'Story')).story!;
  expect(s).toMatchObject({ sceneId: 'winter_story_1', from: 'Event' });
  await finishStory(page);
  e = (await arrive(page, 'Event')).event!;

  // Assert
  expect(e.eventId).toBe('winter');
  expect(e.nodes.map(n => n.state)).toEqual(['done', 'open', 'locked', 'locked']);
  expect(e.nodes[0]).toMatchObject({ limited: false, line: '완료', button: { label: '다시 보기' } });
  expect(e.cta).toMatchObject({ label: '다음 — 눈길 토벌', kind: 'play' });
  expect(e.tabs.rewards).toMatchObject({ label: '보상 0/3', dot: true });
  expect((await state(page)).progress!.seenScenes).toContain('winter_story_1');
  expect(errors).toEqual([]);
});

test('@events a hunt started from the hub goes through the party screen and its result back to the hub', async ({ page }) => {
  test.setTimeout(240_000);
  // Arrange: the first story seen, so the hunt is open.
  const errors = await start(page, AT.open, { scene: 'Event', save: { seenScenes: ['winter_story_1'] } });
  let e = (await arrive(page, 'Event')).event!;
  expect(e.nodes[1]).toMatchObject({ id: 'n2', state: 'open', button: { label: '출격' } });

  // Act: the party screen's back plate first comes back here.
  await tap(page, e.nodes[1].button!.rect);
  let p = (await arrive(page, 'Party')).party!;
  expect(p).toMatchObject({ mode: 'sortie', runId: 'winter_hunt' });
  await tap(page, p.targets.back);
  e = (await arrive(page, 'Event')).event!;
  expect(e.eventId).toBe('winter');

  // Then the CTA (다음 — 눈길 토벌), 출격, the hunt to its result.
  expect(e.cta).toMatchObject({ label: '다음 — 눈길 토벌', kind: 'play' });
  await tap(page, e.cta!.rect);
  p = (await arrive(page, 'Party')).party!;
  await tap(page, p.cta.rect);
  await playToResult(page, HUNT);
  const r = (await arrive(page, 'Result')).result!;
  expect(r.outcome).toBe('won');
  expect(r.cta.label).toBe('이벤트로');
  await tap(page, r.cta.rect);
  e = (await arrive(page, 'Event')).event!;

  // Assert: the hunt is done, the next story is open, its reward waits.
  expect(e.eventId).toBe('winter');
  expect(e.nodes.map(n => n.state)).toEqual(['done', 'done', 'open', 'locked']);
  expect(e.rewards.find(x => x.id === 'r2')!.state).toBe('ready');
  expect((await state(page)).progress!.questsDone).toContain('q_winter_hunt');
  expect(errors).toEqual([]);
});

test('@events a hunt given up from the hub, and tried again, ends on a result that goes back to the hub', async ({ page }) => {
  test.setTimeout(60_000);
  // Arrange
  const errors = await start(page, AT.open, { scene: 'Event', save: { seenScenes: ['winter_story_1'] } });
  const e = (await arrive(page, 'Event')).event!;
  await tap(page, e.nodes[1].button!.rect);
  const p = (await arrive(page, 'Party')).party!;
  await tap(page, p.cta.rect);

  // Act: 토벌 포기 on the run hub, 다시 토벌 from its result, and 토벌 포기 again.
  let run = (await arrive(page, 'Run')).run!;
  await hold(page, run.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 10_000 }).toBe('Result'));
  let r = (await arrive(page, 'Result')).result!;
  expect(r.cta.label).toBe('이벤트로');
  expect(r.retry).toMatchObject({ to: 'Run', enabled: true });
  await tap(page, r.retry.rect);
  run = (await arrive(page, 'Run')).run!;
  expect(run.runId).toBe('winter_hunt');
  await hold(page, run.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 10_000 }).toBe('Result'));
  r = (await arrive(page, 'Result')).result!;
  expect(r.cta.label).toBe('이벤트로');
  await tap(page, r.cta.rect);

  // Assert
  expect((await arrive(page, 'Event')).event!.eventId).toBe('winter');
  expect(errors).toEqual([]);
});

test('@events claiming adds the currency and the title with a toast, 모두 받기 takes the rest, and claimed stays claimed', async ({ page }) => {
  test.setTimeout(60_000);
  // Arrange: everything the rewards ask for is done.
  const errors = await start(page, AT.open, { scene: 'Event', save: { seenScenes: ['winter_story_1', 'winter_story_2'], questsDone: ['q_winter_hunt'], flags: ['join_minho', 'winter_done'] } });
  let e = (await arrive(page, 'Event')).event!;
  expect(e.tabs.rewards.dot).toBe(true);
  await tap(page, e.tabs.rewards.rect);
  await expect.poll(async () => (await state(page)).event!.tab).toBe('rewards');
  e = (await state(page)).event!;
  expect(e.rewards.map(r => r.button)).toMatchObject([{ label: '받기', enabled: true, lit: true }, { label: '받기', enabled: true, lit: true }, { label: '받기', enabled: true, lit: true }]);
  expect(e.claimAll).toMatchObject({ enabled: true });
  expect(e.cta).toMatchObject({ kind: 'play' });

  // Act: one reward.
  await tap(page, e.rewards[0].button!.rect);

  // Assert
  await expect.poll(async () => (await state(page)).event!.toast).toEqual(['+100']);
  e = (await state(page)).event!;
  expect(e.rewards[0]).toMatchObject({ state: 'claimed', line: null, button: { label: '받음', enabled: false, lit: false } });
  expect((await state(page)).progress!.currency).toBe(100);
  // The toast stands in the right column over the CTA, clear of the info block.
  expect(overlaps(e.toastRect!, e.info!)).toBe(false);
  expect(overlaps(e.toastRect!, e.cta!.rect)).toBe(false);
  expectInsideSafe(await state(page));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-claimed-toast.png` });

  // Act: the rest at once.
  await tap(page, e.claimAll!.rect);

  // Assert: the first title goes on the name plate by itself (none was shown), and the toast says so.
  await expect.poll(async () => (await state(page)).event!.toast).toEqual(['+200', '칭호 「눈길 개척자」를 얻어 이름판에 달았어요', '칭호 「송년회 손님」을 얻었어요']);
  e = (await state(page)).event!;
  expect(e.rewards.map(r => r.state)).toEqual(['claimed', 'claimed', 'claimed']);
  expect(e.claimAll).toBeNull();
  expect(e.tabs.rewards).toMatchObject({ label: '보상 3/3', dot: false });
  expect((await state(page)).progress!.currency).toBe(300);

  // Act: the game opened again.
  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  e = (await arrive(page, 'Event')).event!;

  // Assert: saved, so nothing can be claimed twice.
  expect(e.rewards.map(r => r.state)).toEqual(['claimed', 'claimed', 'claimed']);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('funch.save') ?? 'null') as { currency: number; titles?: string[]; title?: string; eventClaims?: string[] });
  expect(saved.currency).toBe(300);
  expect(saved.titles).toEqual(['눈길 개척자', '송년회 손님']);
  expect(saved.title).toBe('눈길 개척자');
  expect(saved.eventClaims).toEqual(['winter:r1', 'winter:r2', 'winter:r3']);

  // The lobby's plate shows the title the toast named.
  await tap(page, e.targets.back);
  const l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.player).toMatchObject({ title: '눈길 개척자', chip: '눈길 개척자' });
  expect(errors).toEqual([]);
});

test('@events with no event on, the hub says so and offers the past events; a closed one replays only what was seen', async ({ page }) => {
  test.setTimeout(60_000);
  // Arrange: the event is over; its first story was seen and its first reward claimed.
  const errors = await start(page, AT.closed, { scene: 'Event', save: { seenScenes: ['winter_story_1'], currency: 100 } });

  // Act
  let e = (await arrive(page, 'Event')).event!;

  // Assert: the empty state.
  expect(e).toMatchObject({ empty: true, emptyText: '진행 중인 이벤트가 없어요', eventId: null, coming: null });
  expect(e.cta).toMatchObject({ label: '지난 이벤트', enabled: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-empty.png` });

  // Act: the list of past events.
  await tap(page, e.cta!.rect);
  await expect.poll(async () => (await state(page)).event!.list?.rows.length ?? 0).toBe(1);
  e = (await state(page)).event!;
  expect(e.modal).toBe('list');
  expect(e.list!.rows[0]).toMatchObject({ id: 'winter', title: '겨울 지부 송년회', phase: 'closed', sub: '1월 1일 05:00 ~ 1월 15일 05:00 · 이야기 1/4', open: { label: '보기', enabled: true } });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-past-list.png` });
  await tap(page, e.list!.rows[0].open!.rect);
  await expect.poll(async () => (await state(page)).event?.eventId ?? null).toBe('winter');
  e = (await arrive(page, 'Event')).event!;

  // Assert: only the seen story replays, each other row says why not; the rewards are over.
  expect(e.phase).toBe('closed');
  expect(e.nodes.map(n => [n.state, n.button?.label ?? null])).toEqual([['open', '다시 보기'], ['locked', null], ['locked', null], ['locked', null]]);
  expect(e.nodes.map(n => n.line)).toEqual(['완료', '기간이 끝나 출격할 수 없어요', '기간이 끝나 볼 수 없어요', '기간이 끝나 볼 수 없어요']);
  expect(e.cta).toMatchObject({ label: '기간이 끝났어요', enabled: false });
  // The event behind the list is not offered in it again, and there is no other: 지난 이벤트 is off.
  expect(e.targets.past.enabled).toBe(false);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-closed.png` });
  await tap(page, e.tabs.rewards.rect);
  await expect.poll(async () => (await state(page)).event!.tab).toBe('rewards');
  e = (await state(page)).event!;
  expect(e.rewards.map(r => [r.state, r.button?.label, r.line])).toEqual([['expired', '기간 종료', null], ['expired', '기간 종료', null], ['expired', '기간 종료', null]]);
  expect(e.rewards.every(r => r.button?.enabled === false)).toBe(true);
  expect(e.claimAll).toBeNull();

  // The replay comes back to this event's hub.
  await tap(page, e.tabs.story.rect);
  await expect.poll(async () => (await state(page)).event!.tab).toBe('story');
  await tap(page, (await state(page)).event!.nodes[0].button!.rect);
  expect((await arrive(page, 'Story')).story!).toMatchObject({ sceneId: 'winter_story_1', from: 'Event' });
  await finishStory(page);
  e = (await arrive(page, 'Event')).event!;
  expect(e).toMatchObject({ eventId: 'winter', phase: 'closed' });
  expect(errors).toEqual([]);
});

test('@events before an event opens the hub is empty and shows the coming one, with no past events yet', async ({ page }) => {
  // Arrange + Act
  const errors = await start(page, AT.before, { scene: 'Event' });
  const e = (await arrive(page, 'Event')).event!;

  // Assert
  expect(e).toMatchObject({ empty: true, coming: { id: 'winter', title: '겨울 지부 송년회', left: '시작 D-11' } });
  // Nothing to offer: no CTA, and 지난 이벤트 at the top is off.
  expect(e.cta).toBeNull();
  expect(e.targets.past.enabled).toBe(false);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-empty-before.png` });
  expect(errors).toEqual([]);
});

test('@events the hub turns to the reward days in place when the event closes while it is up', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open, { scene: 'Event', save: { seenScenes: ['winter_story_1'] } });
  expect((await arrive(page, 'Event')).event!).toMatchObject({ phase: 'open', left: 'D-11' });

  // Act: the app comes back to the front after the event closed.
  await moveClock(page, AT.grace);
  await expect.poll(async () => (await state(page)).event?.phase ?? null).toBe('grace');
  const e = (await arrive(page, 'Event')).event!;

  // Assert
  expect(e).toMatchObject({ eventId: 'winter', phase: 'grace', left: '마감 D-4' });
  expect(e.nodes.map(n => n.state)).toEqual(['open', 'locked', 'locked', 'locked']);
  expect(e.rewards.map(r => r.state)).toEqual(['ready', 'locked', 'locked']);
  expect(e.cta).toMatchObject({ label: '보상 받기', kind: 'rewards', enabled: true });
  expect(errors).toEqual([]);
});

test('@events in the reward days 보상 받기 shows the 보상 tab, and on it takes every reward ready', async ({ page }) => {
  // Arrange: the event closed with its first reward ready (the first story seen), the hub on 이야기.
  const errors = await start(page, AT.grace, { scene: 'Event', save: { seenScenes: ['winter_story_1'] } });
  let e = (await arrive(page, 'Event')).event!;
  expect(e).toMatchObject({ phase: 'grace', tab: 'story' });
  expect(e.cta).toMatchObject({ label: '보상 받기', kind: 'rewards', enabled: true });

  // Act: 보상 받기 on 이야기.
  await tap(page, e.cta!.rect);

  // Assert: the 보상 tab, nothing claimed yet.
  await expect.poll(async () => (await state(page)).event!.tab).toBe('rewards');
  e = (await state(page)).event!;
  expect(e.rewards.map(r => r.state)).toEqual(['ready', 'locked', 'locked']);

  // Act: 보상 받기 again, on the 보상 tab.
  await tap(page, e.cta!.rect);

  // Assert: the ready reward is taken, as 모두 받기 would.
  await expect.poll(async () => (await state(page)).event!.rewards.map(r => r.state)).toEqual(['claimed', 'locked', 'locked']);
  expect((await state(page)).progress!.currency).toBe(100);
  expect(errors).toEqual([]);
});

/** The season with a second event `id` (a copy of the first under another title and period), for what one event's phase does to the hub of another. */
function seasonAnd(id: string, title: string, opens: string, closes: string): SeasonPack {
  const pack = JSON.parse(JSON.stringify(season)) as SeasonPack;
  pack.events[id] = { ...JSON.parse(JSON.stringify(season.events.winter)), id, title, opens, closes };
  return pack;
}

test('@events the coming card of the empty hub counts down in place, to 곧 시작 under a day', async ({ page }) => {
  // Arrange: eleven days before the event; the hub stays up.
  const errors = await start(page, AT.before, { scene: 'Event' });
  expect((await arrive(page, 'Event')).event!.coming).toMatchObject({ id: 'winter', left: '시작 D-11' });

  // Act: the app comes back to the front 17 hours before the event opens.
  await moveClock(page, Date.parse('2026-12-31T12:00:00+09:00'));

  // Assert: the card says so on the screen, and the hub is still the empty one.
  await expect.poll(async () => (await state(page)).event?.coming?.left ?? null).toBe('곧 시작');
  expect((await state(page)).event!).toMatchObject({ empty: true, eventId: null });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-empty-soon.png` });
  expect(errors).toEqual([]);
});

test('@events 지난 이벤트 turns on in place when another event opens while the hub is up', async ({ page }) => {
  // Arrange: winter is open; spring opens on 1월 10일 and closes after winter.
  const pack = seasonAnd('spring', '봄맞이 대청소', '2027-01-10T05:00:00+09:00', '2027-01-24T05:00:00+09:00');
  const errors = await start(page, AT.open, { scene: 'Event', pack });
  let e = (await arrive(page, 'Event')).event!;
  expect(e).toMatchObject({ eventId: 'winter', phase: 'open' });
  expect(e.targets.past.enabled).toBe(false);

  // Act: spring opens while winter is still the event shown.
  await moveClock(page, Date.parse('2027-01-11T12:00:00+09:00'));

  // Assert: the plate turns on and its list offers spring.
  await expect.poll(async () => (await state(page)).event?.targets.past.enabled ?? null).toBe(true);
  e = (await state(page)).event!;
  expect(e).toMatchObject({ eventId: 'winter', phase: 'open' });
  await tap(page, e.targets.past.rect);
  await expect.poll(async () => (await state(page)).event!.list?.rows.map(r => [r.id, r.phase]) ?? []).toEqual([['spring', 'open']]);
  expect(errors).toEqual([]);
});

test('@events the event list that is up follows another event into its reward days', async ({ page }) => {
  // Arrange: winter and autumn are both open; the hub is opened on winter from the lobby's banner
  // (winter closes first), and its list shows autumn.
  const pack = seasonAnd('autumn', '가을 운동회', '2027-01-02T05:00:00+09:00', '2027-01-30T05:00:00+09:00');
  const errors = await start(page, AT.open, { pack });
  await tap(page, (await arrive(page, 'Lobby')).lobby!.events.banner!.rect);
  let e = (await arrive(page, 'Event')).event!;
  expect(e.eventId).toBe('winter');
  await tap(page, e.targets.past.rect);
  await expect.poll(async () => (await state(page)).event!.list?.rows.map(r => [r.id, r.phase]) ?? []).toEqual([['autumn', 'open']]);

  // Act: both close while the list is up; autumn is in its reward days, winter's are over.
  await moveClock(page, Date.parse('2027-01-31T12:00:00+09:00'));

  // Assert: the hub still shows winter, now over, and the list's row has turned.
  await expect.poll(async () => (await state(page)).event!.list?.rows.map(r => [r.id, r.phase]) ?? []).toEqual([['autumn', 'grace']]);
  e = (await state(page)).event!;
  expect(e).toMatchObject({ eventId: 'winter', phase: 'closed', modal: 'list' });
  expect(errors).toEqual([]);
});

test('@events the new-event notice shows once on a device', async ({ page }) => {
  test.setTimeout(60_000);
  // Arrange: nothing announced on this device yet.
  const errors = await start(page, AT.open, { announced: false });

  // Act
  await arrive(page, 'Lobby');
  await expect.poll(async () => (await state(page)).lobby!.modal).toBe('notice');
  await page.waitForTimeout(500);
  const n = (await state(page)).lobby!.notice!;

  // Assert
  expect(n).toMatchObject({ eventId: 'winter', title: '겨울 지부 송년회', period: '1월 1일 05:00 ~ 1월 15일 05:00', left: 'D-11' });
  expectTouchable([n.go.rect, n.close.rect]);
  expect(await page.evaluate(k => localStorage.getItem(k), SEEN_KEY)).toBe('["winter"]');
  await page.screenshot({ path: `${EVIDENCE}/events-notice.png` });

  // Act: 닫기, then the lobby again and the game opened again.
  await tap(page, n.close.rect);
  await expect.poll(async () => (await state(page)).lobby!.modal).toBeNull();
  await tap(page, (await state(page)).lobby!.events.entry.rect);
  await tap(page, (await arrive(page, 'Event')).event!.targets.back);
  await arrive(page, 'Lobby');
  await page.waitForTimeout(1200);
  expect((await state(page)).lobby!.notice).toBeNull();
  await page.reload();
  await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
  await arrive(page, 'Lobby');
  await page.waitForTimeout(1200);

  // Assert: not again.
  expect((await state(page)).lobby!.notice).toBeNull();
  expect(errors).toEqual([]);
});

test('@events 보러 가기 on the notice opens the hub for that event', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open, { announced: false });
  await arrive(page, 'Lobby');
  await expect.poll(async () => (await state(page)).lobby!.notice?.eventId ?? null).toBe('winter');
  await page.waitForTimeout(500);

  // Act
  await tap(page, (await state(page)).lobby!.notice!.go.rect);

  // Assert
  expect((await arrive(page, 'Event')).event!.eventId).toBe('winter');
  expect(errors).toEqual([]);
});

test('@events the notice waits while the opening story is still due', async ({ page }) => {
  // Arrange: a save that has not seen the opening, opened straight on the lobby.
  await seedPack(page, season, seasonArt);
  await seed(page, seedSave());
  await page.addInitScript((at) => { window.__funchNow = () => at; }, AT.open);
  const errors = await open(page, 'scene=Lobby');

  // Act
  await arrive(page, 'Lobby');
  await page.waitForTimeout(1500);

  // Assert
  expect((await state(page)).lobby!.notice).toBeNull();
  expect(await page.evaluate(k => localStorage.getItem(k), SEEN_KEY)).toBeNull();
  expect(errors).toEqual([]);
});

test('@events a twenty-character title fits the banner, the hub and the notice', async ({ page }) => {
  // Arrange
  expect(LONG_TITLE.length).toBe(20);
  const errors = await start(page, AT.open, { pack: longSeason, announced: false, w: 2400, h: 1080 });

  // Act
  const l = (await arrive(page, 'Lobby')).lobby!;
  await expect.poll(async () => (await state(page)).lobby!.notice?.title ?? null).toBe(LONG_TITLE);

  // Assert
  expect(l.events.banner!.title.replace('\n', ' ')).toBe(LONG_TITLE);
  await tap(page, (await state(page)).lobby!.notice!.go.rect);
  const e = (await arrive(page, 'Event')).event!;
  expect(e.title).toBe(LONG_TITLE);
  expectInsideSafe(await state(page));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-2400x1080.png` });
  expect(errors).toEqual([]);
});

test('@events a story started before the event closed ends normally and comes back to the hub in its reward days', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open, { scene: 'Event' });
  await tap(page, (await arrive(page, 'Event')).event!.nodes[0].button!.rect);
  await arrive(page, 'Story');

  // Act: the event closes while the story is up.
  await moveClock(page, AT.grace);
  await finishStory(page);
  const e = (await arrive(page, 'Event')).event!;

  // Assert: seen, and its reward can be claimed in the reward days.
  expect(e).toMatchObject({ eventId: 'winter', phase: 'grace' });
  expect((await state(page)).progress!.seenScenes).toContain('winter_story_1');
  expect(e.rewards[0].state).toBe('ready');
  expect(errors).toEqual([]);
});

test('@events a story that leads on to a hunt keeps the way back to the hub', async ({ page }) => {
  // Arrange: the first story leads straight on to the hunt.
  const chained: SeasonPack = JSON.parse(JSON.stringify(season)) as SeasonPack;
  (chained as unknown as { scenes: Record<string, { next?: { run: string } }> }).scenes.winter_story_1.next = { run: 'winter_hunt' };
  const errors = await start(page, AT.open, { scene: 'Event', pack: chained });
  await tap(page, (await arrive(page, 'Event')).event!.nodes[0].button!.rect);
  await arrive(page, 'Story');

  // Act
  await finishStory(page);
  const p = (await arrive(page, 'Party')).party!;
  expect(p).toMatchObject({ mode: 'sortie', runId: 'winter_hunt' });
  await tap(page, p.targets.back);

  // Assert
  expect((await arrive(page, 'Event')).event!.eventId).toBe('winter');
  expect(errors).toEqual([]);
});

test('@events a story that leads on to another story keeps the way back to the hub', async ({ page }) => {
  test.setTimeout(60_000);
  // Arrange: the first story leads straight on to the second, which asks for nothing.
  const chained = seasonWith((p) => { p.scenes.winter_story_1.next = { scene: 'winter_story_2' }; p.scenes.winter_story_2.requires = []; });
  const errors = await start(page, AT.open, { scene: 'Event', pack: chained });
  await tap(page, (await arrive(page, 'Event')).event!.nodes[0].button!.rect);
  expect((await arrive(page, 'Story')).story!).toMatchObject({ sceneId: 'winter_story_1', from: 'Event' });

  // Act: the first story ends and the second comes up.
  await finishStory(page, 'winter_story_1');
  await expect.poll(async () => (await state(page)).story?.sceneId ?? null).toBe('winter_story_2');
  const second = (await arrive(page, 'Story')).story!;
  await finishStory(page);

  // Assert: the second story still knew the way back, and both were seen.
  expect(second.from).toBe('Event');
  expect((await arrive(page, 'Event')).event!.eventId).toBe('winter');
  expect((await state(page)).progress!.seenScenes).toEqual(expect.arrayContaining(['winter_story_1', 'winter_story_2']));
  expect(errors).toEqual([]);
});

test('@events a hunt that goes on to a story ends that story back on the hub', async ({ page }) => {
  test.setTimeout(240_000);
  // Arrange: winning the hunt goes on to the second story.
  const onward = seasonWith((p) => { p.runs.winter_hunt.next = { scene: 'winter_story_2' }; });
  const errors = await start(page, AT.open, { scene: 'Event', pack: onward, save: { seenScenes: ['winter_story_1'] } });
  await tap(page, (await arrive(page, 'Event')).event!.nodes[1].button!.rect);
  await tap(page, (await arrive(page, 'Party')).party!.cta.rect);
  await playToResult(page, HUNT);

  // Act: 이야기 계속 on the result.
  const r = (await arrive(page, 'Result')).result!;
  expect(r).toMatchObject({ outcome: 'won', story: 'winter_story_2', cta: { label: '이야기 계속' } });
  await tap(page, r.cta.rect);
  const s = (await arrive(page, 'Story')).story!;
  await finishStory(page);

  // Assert
  expect(s).toMatchObject({ sceneId: 'winter_story_2', from: 'Event' });
  const e = (await arrive(page, 'Event')).event!;
  expect(e.eventId).toBe('winter');
  expect(e.nodes.map(n => n.state)).toEqual(['done', 'done', 'done', 'open']);
  expect(errors).toEqual([]);
});

test('@events a hunt won after its event closed shows done on the hub, and cannot be started again', async ({ page }) => {
  test.setTimeout(240_000);
  // Arrange: the hunt is started from the hub while the event is open.
  const errors = await start(page, AT.open, { scene: 'Event', save: { seenScenes: ['winter_story_1'] } });
  await tap(page, (await arrive(page, 'Event')).event!.nodes[1].button!.rect);
  await tap(page, (await arrive(page, 'Party')).party!.cta.rect);
  await arrive(page, 'Run');

  // Act: the event closes during the hunt, and the hunt is won.
  await moveClock(page, AT.grace);
  await playToResult(page, HUNT);
  const r = (await arrive(page, 'Result')).result!;

  // Assert: the hunt ended normally, but 다시 토벌 is off and says why.
  expect(r.outcome).toBe('won');
  expect(r.cta.label).toBe('이벤트로');
  expect(r.retry).toMatchObject({ to: null, enabled: false, note: '이벤트 기간이 끝나 다시 토벌할 수 없어요' });
  expect((await state(page)).progress!.questsDone).toContain('q_winter_hunt');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${EVIDENCE}/events-result-hunt-after-close.png` });

  // Act: back to the hub, in its reward days.
  await tap(page, r.cta.rect);
  const e = (await arrive(page, 'Event')).event!;

  // Assert: the hunt just won stays done (no lock, no 출격), counted; its reward can be claimed.
  expect(e.phase).toBe('grace');
  expect(e.nodes[1]).toMatchObject({ id: 'n2', state: 'done', line: '완료', playable: false, button: null });
  expect(e.tabs.story.label).toBe('이야기 2/4');
  expect(e.rewards.find(x => x.id === 'r2')!.state).toBe('ready');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-grace-hunt-done.png` });
  expect(errors).toEqual([]);
});

test('@events a party screen opened before the event closed does not start its hunt after', async ({ page }) => {
  // Arrange: the party screen for the event's hunt, opened while the event is open.
  const errors = await start(page, AT.open, { scene: 'Event', save: { seenScenes: ['winter_story_1'] } });
  await tap(page, (await arrive(page, 'Event')).event!.nodes[1].button!.rect);
  const p = (await arrive(page, 'Party')).party!;
  expect(p.cta).toMatchObject({ label: '출격', enabled: true });

  // Act: the event closes, then 출격.
  await moveClock(page, AT.closed);
  await tap(page, p.cta.rect);

  // Assert: still on the party screen, 출격 turned off.
  await expect.poll(async () => (await state(page)).party?.cta.label ?? null).toBe('기간 종료');
  const s = await state(page);
  expect(s.scene).toBe('Party');
  expect(s.party!.cta.enabled).toBe(false);
  expect(errors).toEqual([]);
});

/** A record of the event's hunt holding every medal, so its party screen offers 소탕 (core/sweep.ts canSweep). */
const SWEEPABLE = { seenScenes: ['winter_story_1'], hunts: { winter_hunt: { clears: 1, best: 6, medals: ['safe', 'swift', 'rally'] } } };

/** From the hub, the party screen of the event's hunt, at rest. */
async function huntParty(page: Page): Promise<NonNullable<Screens['party']>> {
  await tap(page, (await arrive(page, 'Event')).event!.nodes[1].button!.rect);
  await expect.poll(async () => (await state(page)).party?.ready ?? false).toBe(true);
  return (await state(page)).party!;
}

/** Opens the 소탕 popup from `p` and gives its 소탕 button. */
async function sweepConfirm(page: Page, p: NonNullable<Screens['party']>): Promise<NonNullable<NonNullable<Screens['party']>['confirm']>> {
  expect(p.sweep).toMatchObject({ enabled: true, open: true });
  await tap(page, p.sweep!.rect);
  await expect.poll(async () => (await state(page)).party?.modal ?? null).toBe('sweep');
  await page.waitForTimeout(400);
  return (await state(page)).party!.confirm!;
}

test('@events 출격 tapped after the event closed turns 소탕 off with it', async ({ page }) => {
  // Arrange: the party screen of a hunt that can be swept, opened while the event is open.
  const errors = await start(page, AT.open, { scene: 'Event', save: SWEEPABLE });
  const p = await huntParty(page);
  expect(p.sweep).toMatchObject({ enabled: true, open: true });

  // Act: the event closes, then 출격.
  await moveClock(page, AT.closed);
  await tap(page, p.cta.rect);

  // Assert: 출격 reads 기간 종료, and both buttons are off.
  await expect.poll(async () => (await state(page)).party?.cta.label ?? null).toBe('기간 종료');
  const s = await state(page);
  expect(s.scene).toBe('Party');
  expect(s.party!.cta.enabled).toBe(false);
  expect(s.party!.sweep!.enabled).toBe(false);
  expect(errors).toEqual([]);
});

test('@events a 소탕 confirmed after the event closed does not sweep', async ({ page }) => {
  // Arrange: the 소탕 popup of the event's hunt, opened while the event is open.
  const errors = await start(page, AT.open, { scene: 'Event', save: SWEEPABLE });
  const confirm = await sweepConfirm(page, await huntParty(page));

  // Act: the event closes, then 소탕.
  await moveClock(page, AT.closed);
  await tap(page, confirm.rect);

  // Assert: the popup closes on the party screen, 출격 and 소탕 are off, and nothing was settled.
  await expect.poll(async () => (await state(page)).party?.cta.label ?? null).toBe('기간 종료');
  await expect.poll(async () => (await state(page)).party?.modal ?? null).toBe(null);
  await page.waitForTimeout(600);
  const s = await state(page);
  expect(s.scene).toBe('Party');
  expect(s.party!.cta.enabled).toBe(false);
  expect(s.party!.sweep!.enabled).toBe(false);
  const save = await page.evaluate(() => JSON.parse(localStorage.getItem('funch.save') ?? '{}') as { hunts?: Record<string, { clears: number }> });
  expect(save.hunts?.winter_hunt?.clears).toBe(1);
  expect(errors).toEqual([]);
});

test('@events 다시 소탕 after the event closed stays 다시 소탕, off, and says why', async ({ page }) => {
  // Arrange: a 소탕 of the event's hunt while the event is open.
  const errors = await start(page, AT.open, { scene: 'Event', save: SWEEPABLE });
  await tap(page, (await sweepConfirm(page, await huntParty(page))).rect);
  await arrive(page, 'Result');
  await expect.poll(async () => (await state(page)).result?.ready ?? false, { timeout: 30_000 }).toBe(true);
  const r = (await state(page)).result!;
  expect(r).toMatchObject({ sweep: true, retry: { label: '다시 소탕', to: 'Run' } });

  // Act: the event closes while the result is up, then 다시 소탕.
  await moveClock(page, AT.grace);
  await tap(page, r.retry.rect);

  // Assert: still the result; the button keeps its 다시 소탕, turns off, and its note says 소탕.
  await expect.poll(async () => (await state(page)).result?.retry.enabled ?? null).toBe(false);
  const s = await state(page);
  expect(s.scene).toBe('Result');
  expect(s.result!.retry).toMatchObject({ label: '다시 소탕', to: null, note: '이벤트 기간이 끝나 다시 소탕할 수 없어요' });
  expect(errors).toEqual([]);
});

test('@events the hub turns to the reward days on its own timer, with no word from the app', async ({ page }) => {
  test.setTimeout(150_000);
  // Arrange
  const errors = await start(page, AT.open, { scene: 'Event', save: { seenScenes: ['winter_story_1'] } });
  expect((await arrive(page, 'Event')).event!).toMatchObject({ phase: 'open', left: 'D-11' });

  // Act: the time passes the close while the hub stays up; nothing tells the game.
  await moveClock(page, AT.grace, null);

  // Assert: within one refresh (config eventRefreshMs, 60 s) the hub has turned.
  await expect.poll(async () => (await state(page)).event?.phase ?? null, { timeout: 90_000, intervals: [1000] }).toBe('grace');
  expect((await state(page)).event!.left).toBe('마감 D-4');
  expect(errors).toEqual([]);
});

test('@events the lobby takes its banner down when the app resumes after the season', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open);
  expect((await arrive(page, 'Lobby')).lobby!.events.banner?.phase).toBe('open');

  // Act: the Android app comes back to the front ('resume') after the reward days.
  await moveClock(page, AT.closed, 'resume');

  // Assert
  await expect.poll(async () => (await state(page)).lobby!.events.banner).toBeNull();
  expect((await state(page)).lobby!.events.entry.dot).toBe(false);
  expect(errors).toEqual([]);
});

test('@events in its reward days the hub does not offer its own event among the past ones', async ({ page }) => {
  // Arrange + Act: the hub opened from the lobby in the reward days.
  const errors = await start(page, AT.grace, { scene: 'Event' });
  const e = (await arrive(page, 'Event')).event!;

  // Assert: the only other event would be this one, so 지난 이벤트 is off.
  expect(e).toMatchObject({ eventId: 'winter', phase: 'grace' });
  expect(e.targets.past.enabled).toBe(false);
  expect(errors).toEqual([]);
});

test('@events a twenty-character title with no space breaks onto two lines on the banner and fits the hub', async ({ page }) => {
  // Arrange: one long word, as a title written without spaces would be.
  const word = '겨울지부송년회와눈길토벌대작전한마당잔치';
  expect(word.length).toBe(20);
  const errors = await start(page, AT.open, { pack: { ...season, events: { winter: { ...season.events.winter, title: word } } } });

  // Act
  const l = (await arrive(page, 'Lobby')).lobby!;

  // Assert: two lines, every character kept, nothing cut.
  expect(l.events.banner!.title).toContain('\n');
  expect(l.events.banner!.title.replace('\n', '')).toBe(word);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${EVIDENCE}/events-lobby-banner-nospace.png` });
  await tap(page, l.events.banner!.rect);
  const e = (await arrive(page, 'Event')).event!;
  expect(e.title).toBe(word);
  expectInsideSafe(await state(page));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${EVIDENCE}/events-hub-nospace.png` });
  expect(errors).toEqual([]);
});

test('@events the notice waits while the content note is up', async ({ page }) => {
  // Arrange: a content note on screen from the start (as after a content release was applied).
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const note = document.createElement('div');
      note.id = 'content-note';
      document.body.appendChild(note);
    });
  });
  const errors = await start(page, AT.open, { announced: false });
  await arrive(page, 'Lobby');
  await page.waitForTimeout(1500);
  expect((await state(page)).lobby!.notice).toBeNull();

  // Act: the note goes.
  await page.evaluate(() => document.getElementById('content-note')?.remove());

  // Assert
  await expect.poll(async () => (await state(page)).lobby!.notice?.eventId ?? null).toBe('winter');
  expect(errors).toEqual([]);
});

// --- the season's marks on the other screens (D7-D9) ----------------------------------------------

/** What the save holds now (localStorage on the web). */
async function savedProgress(page: Page): Promise<{ titles?: string[]; title?: string }> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('funch.save') ?? 'null') as { titles?: string[]; title?: string });
}

/** Two titles earned, the first shown. */
const TITLED: SaveOverrides = { titles: ['눈길 개척자', '송년회 손님'], title: '눈길 개척자', eventClaims: ['winter:r2', 'winter:r3'] };

for (const [w, h] of [[1920, 1080], [2400, 1080], [1920, 1440]] as const) {
  test(`@events the player plate shows the chosen title in a chip clear of every control (${w}x${h})`, async ({ page }) => {
    // Arrange
    const errors = await start(page, AT.open, { w, h, save: TITLED });

    // Act
    const l = (await arrive(page, 'Lobby')).lobby!;

    // Assert
    const p = l.player!;
    expect(p).toMatchObject({ title: '눈길 개척자', chip: '눈길 개척자' });
    expect(p.chipRect!.x).toBeGreaterThan(p.rect.x);
    expect(p.chipRect!.x + p.chipRect!.w).toBeLessThanOrEqual(p.rect.x + p.rect.w);
    for (const b of [...Object.values(l.buttons), l.events.entry]) expect(overlaps(p.rect, b.rect)).toBe(false);
    for (const z of l.talkTargets) expect(overlaps(p.rect, z)).toBe(false);
    expect(overlaps(p.rect, l.events.banner!.rect)).toBe(false);
    expect(overlaps(p.rect, l.wallet)).toBe(false);
    expectTouchable([p.rect]);
    expectInsideSafe(await state(page));
    if (h === 1080) {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${EVIDENCE}/events-lobby-title-chip${w === 1920 ? '' : `-${w}x${h}`}.png` });
    }
    expect(errors).toEqual([]);
  });
}

for (const [w, h] of [[1920, 1080], [2400, 1080]] as const) {
  test(`@events the title picker changes the shown title, and the choice stays after the game opens again (${w}x${h})`, async ({ page }) => {
    test.setTimeout(60_000);
    // Arrange
    const errors = await start(page, AT.open, { w, h, save: TITLED });
    let l = (await arrive(page, 'Lobby')).lobby!;

    // Act: a tap on the plate opens the picker.
    await tap(page, l.player!.rect);
    await expect.poll(async () => (await state(page)).lobby!.modal).toBe('title');
    await page.waitForTimeout(400);
    let tp = (await state(page)).lobby!.titlePicker!;

    // Assert: none, then the earned titles in order, the shown one current and picked; nothing to apply yet.
    expect(tp.rows.map(r => [r.text, r.from, r.current, r.picked])).toEqual([
      ['칭호 없음', null, false, false], ['눈길 개척자', '겨울 지부 송년회', true, true], ['송년회 손님', '겨울 지부 송년회', false, false],
    ]);
    expect(tp.preview).toBe('눈길 개척자');
    expect(tp.apply.enabled).toBe(false);
    expectTouchable([...tp.rows.map(r => r.rect), tp.apply.rect]);
    expectInsideSafe(await state(page));

    // Act: pick the other title.
    await tap(page, tp.rows[2].rect);
    await expect.poll(async () => (await state(page)).lobby!.titlePicker!.preview).toBe('송년회 손님');
    tp = (await state(page)).lobby!.titlePicker!;
    expect(tp.rows.map(r => r.picked)).toEqual([false, false, true]);
    expect(tp.apply.enabled).toBe(true);
    expect(l.player!.title).toBe('눈길 개척자');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${EVIDENCE}/events-title-picker${w === 1920 ? '' : `-${w}x${h}`}.png` });

    // Act: 적용.
    await tap(page, tp.apply.rect);

    // Assert: the plate shows it, the save holds it, and it is still there after the game opens again.
    await expect.poll(async () => (await state(page)).lobby!.modal).toBeNull();
    l = (await state(page)).lobby!;
    expect(l.player).toMatchObject({ title: '송년회 손님', chip: '송년회 손님' });
    await expect.poll(async () => (await savedProgress(page)).title).toBe('송년회 손님');
    await page.reload();
    await expect.poll(() => page.evaluate(() => typeof window.game?.step)).toBe('function');
    l = (await arrive(page, 'Lobby')).lobby!;
    expect(l.player).toMatchObject({ title: '송년회 손님', chip: '송년회 손님' });
    expect(errors).toEqual([]);
  });
}

test('@events with more titles than fit, the picker opens on the one shown and keeps every row clear of its scroll bar', async ({ page }) => {
  // Arrange: six titles earned (the last four from older seasons), the last one shown.
  const titles = ['눈길 개척자', '송년회 손님', '첫눈 손님', '눈사람 장인', '겨울 산책자', '지부 단골'];
  const errors = await start(page, AT.open, { save: { titles, title: '지부 단골' } });
  await tap(page, (await arrive(page, 'Lobby')).lobby!.player!.rect);
  await expect.poll(async () => (await state(page)).lobby!.titlePicker?.total ?? 0).toBe(7);
  await page.waitForTimeout(400);

  // Act
  const tp = (await state(page)).lobby!.titlePicker!;

  // Assert: paged (4 of 7 in view) down to the shown title, which is in view and picked.
  expect(tp.rows).toHaveLength(4);
  expect(tp.first).toBe(3);
  expect(tp.rows[tp.rows.length - 1]).toMatchObject({ text: '지부 단골', current: true, picked: true });
  // Every row ends before the scroll bar, with a gap.
  expect(tp.bar).not.toBeNull();
  for (const r of tp.rows) expect(r.rect.x + r.rect.w).toBeLessThan(tp.bar!.x);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/events-title-picker-many.png` });
  expect(errors).toEqual([]);
});

test('@events choosing 칭호 없음 takes the chip away and the title out of the save', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open, { save: TITLED });
  await tap(page, (await arrive(page, 'Lobby')).lobby!.player!.rect);
  await expect.poll(async () => (await state(page)).lobby!.titlePicker?.rows.length ?? 0).toBe(3);
  await page.waitForTimeout(400);

  // Act
  await tap(page, (await state(page)).lobby!.titlePicker!.rows[0].rect);
  await expect.poll(async () => (await state(page)).lobby!.titlePicker!.preview).toBeNull();
  await tap(page, (await state(page)).lobby!.titlePicker!.apply.rect);

  // Assert
  await expect.poll(async () => (await state(page)).lobby!.modal).toBeNull();
  expect((await state(page)).lobby!.player).toMatchObject({ title: null, chip: null, chipRect: null });
  await expect.poll(async () => 'title' in (await savedProgress(page))).toBe(false);
  expect((await savedProgress(page)).titles).toEqual(['눈길 개척자', '송년회 손님']);
  expect(errors).toEqual([]);
});

test('@events a chosen title the save does not hold among its earned ones shows no chip, and the picker marks none', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open, { save: { titles: ['눈길 개척자'], title: '송년회 손님' } });

  // Act
  const l = (await arrive(page, 'Lobby')).lobby!;

  // Assert
  expect(l.player).toMatchObject({ title: null, chip: null });
  await tap(page, l.player!.rect);
  await expect.poll(async () => (await state(page)).lobby!.titlePicker?.rows.length ?? 0).toBe(2);
  const tp = (await state(page)).lobby!.titlePicker!;
  expect(tp.rows.map(r => [r.text, r.current, r.picked])).toEqual([['칭호 없음', true, true], ['눈길 개척자', false, false]]);
  expect(tp.preview).toBeNull();
  expect(errors).toEqual([]);
});

test('@events with no title earned the picker offers only 칭호 없음 and 적용 stays off', async ({ page }) => {
  // Arrange
  const errors = await start(page, AT.open);

  // Act
  const l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.player).toMatchObject({ title: null, chip: null });
  await tap(page, l.player!.rect);
  await expect.poll(async () => (await state(page)).lobby!.titlePicker?.rows.length ?? 0).toBe(1);

  // Assert
  const tp = (await state(page)).lobby!.titlePicker!;
  expect(tp.rows[0]).toMatchObject({ text: '칭호 없음', current: true, picked: true });
  expect(tp.apply.enabled).toBe(false);
  expectInsideSafe(await state(page));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${EVIDENCE}/events-title-picker-empty.png` });
  await tap(page, tp.close!.rect);
  await expect.poll(async () => (await state(page)).lobby!.modal).toBeNull();
  expect(errors).toEqual([]);
});

test('@events the party screen tags the season\'s character among those still to come, and leaves him out once the season is over', async ({ page }) => {
  test.setTimeout(60_000);
  // Arrange
  const errors = await start(page, AT.open, { scene: 'Party' });

  // Act
  let p = (await arrive(page, 'Party')).party!;

  // Assert: he comes first among the dark frames, tagged; the regular cast still to come follow.
  expect(p.toCome[0]).toEqual({ id: 'minho', limited: true });
  expect(p.toCome.slice(1).every(c => !c.limited && c.id !== 'minho')).toBe(true);
  expect(Object.keys(p.targets.chips)).not.toContain('minho');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${EVIDENCE}/events-roster-limited.png` });

  // Act: the season ends (and its reward days), and the party screen opens again.
  await tap(page, p.targets.back);
  await arrive(page, 'Lobby');
  await moveClock(page, AT.closed);
  await tap(page, (await state(page)).lobby!.buttons.party.rect);
  p = (await arrive(page, 'Party')).party!;

  // Assert
  expect(p.toCome.map(c => c.id)).not.toContain('minho');
  expect(p.toCome.every(c => !c.limited)).toBe(true);
  expect(p.toCome.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('@events a season character who joined stays on the party screen after the season', async ({ page }) => {
  // Arrange: 민호 joined during the season.
  const errors = await start(page, AT.closed, { scene: 'Party', save: { seenScenes: ['winter_story_1'], flags: ['join_minho'] } });

  // Act
  const p = (await arrive(page, 'Party')).party!;

  // Assert
  expect(Object.keys(p.targets.chips)).toContain('minho');
  expect(p.toCome.map(c => c.id)).not.toContain('minho');
  expect(errors).toEqual([]);
});

test('@events the gallery tags a season scene while its event is on, and leaves it out after unless it was seen', async ({ page }) => {
  test.setTimeout(60_000);
  // Arrange: 민호 joined and the season's scene is unlocked.
  const save: SaveOverrides = { seenScenes: ['winter_story_1', 'winter_story_2'], questsDone: ['q_winter_hunt'], flags: ['join_minho', 'winter_done'] };
  const errors = await start(page, AT.open, { scene: 'Gallery', save });

  // Act
  let g = (await arrive(page, 'Gallery')).gallery!;

  // Assert: open, tagged; the other scenes are not.
  const scene = g.entries.find(e => e.id === 'minho_adult_1');
  expect(scene).toMatchObject({ char: 'minho', state: 'new', limited: true });
  expect(g.entries.filter(e => e.id !== 'minho_adult_1').every(e => !e.limited)).toBe(true);
  expectInsideSafe(await state(page));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${EVIDENCE}/events-gallery-limited.png` });

  // Act: the season is over; the lobby's 회상 tile and the gallery count without the unseen scene.
  await tap(page, g.targets.back);
  let l = (await arrive(page, 'Lobby')).lobby!;
  const before = { fresh: l.buttons.gallery.fresh!, total: l.buttons.gallery.total! };
  await moveClock(page, AT.closed);
  await tap(page, l.buttons.gallery.rect);
  g = (await arrive(page, 'Gallery')).gallery!;

  // Assert
  expect(g.entries.map(e => e.id)).not.toContain('minho_adult_1');
  await tap(page, g.targets.back);
  l = (await arrive(page, 'Lobby')).lobby!;
  expect(l.buttons.gallery).toMatchObject({ fresh: before.fresh - 1, total: before.total - 1 });
  expect(errors).toEqual([]);
});

test('@events a season scene seen during its event stays in the gallery after it, without the tag', async ({ page }) => {
  // Arrange
  const save: SaveOverrides = { seenScenes: ['winter_story_1', 'winter_story_2', 'minho_adult_1'], questsDone: ['q_winter_hunt'], flags: ['join_minho', 'winter_done'] };
  const errors = await start(page, AT.closed, { scene: 'Gallery', save });

  // Act
  const g = (await arrive(page, 'Gallery')).gallery!;

  // Assert
  expect(g.entries.find(e => e.id === 'minho_adult_1')).toMatchObject({ state: 'seen', limited: false });
  expect(errors).toEqual([]);
});
