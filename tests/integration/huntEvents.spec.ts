// Playwright: 토벌 뒤 이벤트 on the result screen, and its 다시 토벌 under 고정 출격 (통합 할 일 8; spec
// docs/superpowers/specs/2026-12-26-hunt-episodes-fixed-sortie-design.md §3, §4). A won hunt offers
// the story event that follows it first (이벤트 보기, its title on a line over the buttons when it does
// not fit the button), which plays as an 이벤트 장면 and goes back to the lobby seen; then the place
// event; a lost hunt offers an attack event only once 태호's first 결속 장면 is seen; with every event
// seen the primary is 로비로 again; a hunt given up before its first battle offers none; a short title
// rides on the button, a long one is cut with "…" on its line; the unlock card's 지금 보기 waits
// while an event is offered; a hunt started from the event hub plays its event and goes back to the
// hub; with chapter ch1 fixing 태호 and 이준, an 이준 the hunt overheated turns 다시 토벌 into 케어로
// on him, with the reason at the board's foot; and with ch1 fixing 이준 alone, a saved party the hunt
// overheated whole keeps 다시 토벌 (이준 goes), its note naming 태호; a won hunt whose quest swaps it
// for its rematch (core/rematch.ts huntRunId) starts the rematch on 다시 토벌, and its 케어로 asks for
// the rematch's fixed companion. The hunts and events are a test-only pack (episodePack.ts): nothing
// of it is in data/; one check plays chapter 1's own attack on 이준 (data/base) from the story screen,
// whose first full view releases his 히트 to 0 and leaves 태호's (design/world-rules.md §4).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, hold, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import type { Rect } from './game';
import { EP, EP_TITLE, HUNT, PLACE, SEASON, episodePack } from './episodePack';
import { autoToEnd, leave, next } from './play';
import type { Screen, Screens } from './screens';

type Tunable = { value: number };
/** Where the layout shots that are not evidence go (gitignored). */
const SHOTS = '.scratch/hunt-events';
const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'overheatAt' | 'fatigueBattle' | 'levelExpBase' | 'levelExpStep', Tunable>;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { name: string }>;
const scenes = JSON.parse(readFileSync(resolve('data/base/scenes.json'), 'utf8')) as Record<string, {
  kind: string; char?: string; episode?: { type: string };
  requires: { kind: string; id?: string; char?: string; stat?: string; gte?: number }[];
}>;
const runs = JSON.parse(readFileSync(resolve('data/base/runs.json'), 'utf8')) as Record<string, {
  intro?: { scene: string }; next?: { scene: string }; completesQuest?: string;
}>;

const TAEHO = 'taeho';
const IJUN = 'ijun';
/** 태호's first 결속 장면: an attack on him waits for it (core/episodes.ts firstBond). */
const TAEHO_FIRST = 'taeho_adult_1';
/** What core/episodes.ts EPISODE_TYPE_NAMES calls each kind of event (the line over the buttons starts with it). */
const TYPE_NAME = { story: '이야기 이벤트', place: '장소 이벤트', attack: '습격 이벤트' } as const;
/** Where the event notice keeps the events it announced (src/platform/eventsSeen.ts), apart from the save. */
const SEEN_KEY = 'funch.events.seen';

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** The scenes the stored save has seen (localStorage funch.save). */
const savedSeen = (page: Page): Promise<string[]> =>
  page.evaluate(() => (JSON.parse(localStorage.getItem('funch.save') ?? '{}') as { seenScenes?: string[] }).seenScenes ?? []);

/** Seeds the test pack and the save before the game loads. */
async function prepare(page: Page, pack: Record<string, unknown>, over: Parameters<typeof seedSave>[0]): Promise<void> {
  await seedPack(page, pack as { version: string });
  await seed(page, seedSave(over));
}

/** From the run hub (just opened): 다음 전투, the battle on AUTO at 2× to its end, and the result once its buttons take taps (LearnCall included). */
async function huntResult(page: Page): Promise<Screens> {
  const s = await arrive(page, 'Run');
  await tap(page, s.run!.cta.rect);
  await arrive(page, 'Battle');
  await autoToEnd(page);
  await expect.poll(async () => (await state(page)).result?.ready, { timeout: 30_000 }).toBe(true);
  return state(page);
}

/** Plays the story that is up line by line to its end, and waits until the screen is not Story. */
async function playThrough(page: Page): Promise<void> {
  for (let i = 0; i < 8; i++) {
    const v = (await state(page)).story;
    if ((await state(page)).scene !== 'Story' || !v || v.done) break;
    await next(page);
  }
  await leave(page, 'Story');
}

/** The area two world rects share (0 when they do not overlap). */
const shared = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** No two published texts or buttons on the right side (the board, the event's line, the buttons) overlap by more than half a pixel each way. */
function expectNoOverlap(s: Screens): void {
  const inset = (r: Rect): Rect => ({ x: r.x + 0.5, y: r.y + 0.5, w: Math.max(0, r.w - 1), h: Math.max(0, r.h - 1) });
  const items = s.bounds!.filter(b => b.rect.x >= s.result!.retry.rect.x - 1);
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      expect(shared(inset(items[i].rect), inset(items[j].rect)), `${items[i].name} overlaps ${items[j].name}`).toBe(0);
    }
  }
}

/** The event's line over the buttons: both its texts lie between the board's last text and the CTA, inside the CTA's column. */
function expectNoteOverButtons(s: Screens, title: string): void {
  const cta = s.result!.cta.rect, bounds = s.bounds!;
  const names = new Set([`text:${title.slice(0, 16)}`, ...Object.values(TYPE_NAME).map(n => `text:${n}`)]);
  const line = bounds.filter(b => names.has(b.name));
  expect(line.length, 'the line has its kind and its title').toBe(2);
  const top = Math.min(...line.map(b => b.rect.y));
  for (const b of line) {
    expect(b.rect.y + b.rect.h, `${b.name} ends above the CTA`).toBeLessThanOrEqual(cta.y);
    expect(b.rect.x, `${b.name} starts over the CTA`).toBeGreaterThanOrEqual(cta.x);
    expect(b.rect.x + b.rect.w, `${b.name} ends over the CTA`).toBeLessThanOrEqual(cta.x + cta.w);
  }
  // Every other text of the board's column ends above the line.
  for (const b of bounds.filter(o => !line.includes(o) && o.name.startsWith('text:') && o.rect.x >= cta.x && o.rect.y < cta.y)) {
    expect(b.rect.y + b.rect.h, `${b.name} ends above the event's line`).toBeLessThanOrEqual(top);
  }
}

test.beforeAll(() => {
  mkdirSync(EVIDENCE, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
});

test('@huntEvents a won hunt with nothing seen offers its story event, which plays as an 이벤트 장면 and goes back to the lobby seen', async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, episodePack(), { party: [TAEHO] });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  let s = await huntResult(page);
  expect(s.result).toMatchObject({
    outcome: 'won', story: null, episode: { id: EP.story, type: 'story', title: EP_TITLE.story }, cta: { label: '이벤트 보기', enabled: true },
  });
  // The title does not fit the button: it goes on its own line over the buttons, its kind first.
  expect(s.result!.cta.sub).toBeNull();
  expect(s.result!.episodeNote).toBe(`${TYPE_NAME.story} ${EP_TITLE.story}`);
  expectInsideSafe(s);
  expectNoOverlap(s);
  expectNoteOverButtons(s, EP_TITLE.story);
  await page.screenshot({ path: `${EVIDENCE}/result-episode-won.png` });

  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: EP.story, kind: 'episode', from: 'Lobby', replay: false, standIn: null });
  await playThrough(page);
  s = await arrive(page, 'Lobby');
  expect(s.progress!.seenScenes).toContain(EP.story);
  expect(await savedSeen(page)).toContain(EP.story);
  expect(errors).toEqual([]);
});

test('@huntEvents with the story event seen, the next won hunt offers the place event of 태호', async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, episodePack(), { party: [TAEHO], seenScenes: [EP.story] });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  const s = await huntResult(page);
  expect(s.result).toMatchObject({
    outcome: 'won', episode: { id: EP.placeTaeho, type: 'place', title: EP_TITLE.placeTaeho }, cta: { label: '이벤트 보기', enabled: true },
    episodeNote: `${TYPE_NAME.place} ${EP_TITLE.placeTaeho}`,
  });
  expectInsideSafe(s);
  expectNoOverlap(s);
  expect(errors).toEqual([]);
});

test('@huntEvents a lost hunt offers no event while 태호\'s first 결속 장면 is unseen', async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, episodePack(), { party: [TAEHO] });
  const errors = await open(page, `scene=Run&run=${HUNT.lose}&seed=1`);
  const s = await huntResult(page);
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: false, episode: null, episodeNote: null, cta: { label: '로비로', sub: null, enabled: true } });
  expectInsideSafe(s);
  expectNoOverlap(s);
  expect(errors).toEqual([]);
});

test('@huntEvents once 태호\'s first 결속 장면 is seen, a lost hunt offers the attack event', async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, episodePack(), { party: [TAEHO], seenScenes: [TAEHO_FIRST] });
  const errors = await open(page, `scene=Run&run=${HUNT.lose}&seed=1`);
  let s = await huntResult(page);
  expect(s.result).toMatchObject({
    outcome: 'lost', episode: { id: EP.attack, type: 'attack', title: EP_TITLE.attack }, cta: { label: '이벤트 보기', enabled: true },
    episodeNote: `${TYPE_NAME.attack} ${EP_TITLE.attack}`,
  });
  // The lost board (진 까닭, 편성·강화) and the event's line share the screen.
  expect(s.result!.party).toMatchObject({ label: '편성·강화', enabled: true });
  expectInsideSafe(s);
  expectNoOverlap(s);
  expectNoteOverButtons(s, EP_TITLE.attack);
  await page.screenshot({ path: `${EVIDENCE}/result-episode-lost.png` });
  // the lost hunt left 히트 on him (a battle, and he fell)
  expect(s.result!.fatigue[TAEHO].now).toBeGreaterThan(0);

  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: EP.attack, kind: 'episode', from: 'Lobby' });
  // The raid's heat is released inside the event: its first full view sets his 히트 to 0, and the
  // reward panel says so.
  for (let i = 0; i < 8 && !(await state(page)).story?.done; i++) await next(page);
  await expect.poll(async () => (await state(page)).story?.reward?.gains ?? null, { timeout: 10_000 }).toContain(`${characters[TAEHO].name} 히트 0`);
  s = await arrive(page, 'Lobby');
  expect(s.progress!.seenScenes).toContain(EP.attack);
  expect(s.progress!.fatigue[TAEHO]).toBe(0);
  expect(errors).toEqual([]);
});

test('@huntEvents the base pack\'s attack on 이준 at the gym, seen to its end, releases his 히트 and leaves 태호\'s (world rules §4)', async ({ page }) => {
  // Arrange: chapter 1's own attack (data/base, PR 56: ch1_ep_gym_attack, on 이준, 태호 there too), both with some 히트.
  const ATTACK = 'ch1_ep_gym_attack', heat = { [IJUN]: 30, [TAEHO]: 40 };
  expect(scenes[ATTACK]).toMatchObject({ kind: 'episode', char: IJUN, episode: { type: 'attack' } });
  await seed(page, seedSave({ party: [TAEHO, IJUN], seenScenes: ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat'], questsDone: ['q_ch1_hunt1'], fatigue: heat }));
  const errors = await open(page, `scene=Story&script=${ATTACK}`);
  let s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: ATTACK, kind: 'episode', replay: false });

  // Act: to its end.
  for (let i = 0; i < 8 && !(await state(page)).story?.done; i++) await next(page);

  // Assert: the reward panel names the release; 이준 is at 0, 태호 keeps his.
  await expect.poll(async () => (await state(page)).story?.reward?.gains ?? null, { timeout: 10_000 }).toEqual([`${characters[IJUN].name} 히트 0`]);
  s = await arrive(page, 'Lobby');
  expect(s.progress!.seenScenes).toContain(ATTACK);
  expect(s.progress!.fatigue).toMatchObject({ [IJUN]: 0, [TAEHO]: heat[TAEHO] });
  expect(errors).toEqual([]);
});

test('@huntEvents a hunt given up before its first battle offers no event, even an open attack', async ({ page }) => {
  await prepare(page, episodePack(), { party: [TAEHO], seenScenes: [TAEHO_FIRST] });
  const errors = await open(page, `scene=Run&run=${HUNT.lose}&seed=1`);
  let s = await arrive(page, 'Run');
  await hold(page, s.run!.abandon.rect, () => expect.poll(async () => (await state(page)).scene, { timeout: 15_000 }).toBe('Result'));
  s = await arrive(page, 'Result');
  expect(s.result).toMatchObject({ outcome: 'lost', forfeit: true, episode: null, episodeNote: null, cta: { label: '로비로' } });
  // The layout once the reveal has played and the buttons take taps.
  await expect.poll(async () => (await state(page)).result?.ready, { timeout: 30_000 }).toBe(true);
  s = await state(page);
  expectInsideSafe(s);
  expectNoOverlap(s);
  expect(errors).toEqual([]);
});

test('@huntEvents with every event seen, a won hunt goes back to the lobby: 로비로', async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, episodePack(), { party: [TAEHO], seenScenes: [TAEHO_FIRST, ...Object.values(EP)] });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  let s = await huntResult(page);
  expect(s.result).toMatchObject({ outcome: 'won', episode: null, episodeNote: null, cta: { label: '로비로', sub: null, enabled: true } });
  expect(s.bounds!.some(b => Object.values(TYPE_NAME).some(n => b.name === `text:${n}`))).toBe(false);
  expectInsideSafe(s);
  expectNoOverlap(s);
  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});

test('@huntEvents a short event title rides on the button after 이벤트 보기, with no line over the buttons', async ({ page }) => {
  test.setTimeout(120_000);
  const pack = episodePack(), short = '샤워실';
  (pack.scriptTitles as Record<string, string>)[EP.story] = short;
  await prepare(page, pack, { party: [TAEHO] });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  const s = await huntResult(page);
  expect(s.result).toMatchObject({ episode: { id: EP.story, title: short }, cta: { label: '이벤트 보기', sub: short, enabled: true }, episodeNote: null });
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${SHOTS}/result-episode-sub.png` });
  expect(errors).toEqual([]);
});

test('@huntEvents an event title too long for its line is cut with "…" and stays over the CTA', async ({ page }) => {
  test.setTimeout(120_000);
  const pack = episodePack(), long = '[시험 이야기 이벤트 길게 쓴 제목은 한 줄을 넘는다]';
  expect([...long].length).toBe(30);
  (pack.scriptTitles as Record<string, string>)[EP.story] = long;
  await prepare(page, pack, { party: [TAEHO] });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  const s = await huntResult(page);
  expect(s.result).toMatchObject({ episode: { id: EP.story, title: long }, cta: { label: '이벤트 보기', sub: null, enabled: true } });
  // The line: its kind, then the title's start, cut with "…".
  const note = s.result!.episodeNote!, head = `${TYPE_NAME.story} `;
  expect(note.startsWith(head), note).toBe(true);
  expect(note.endsWith('…'), note).toBe(true);
  const shown = note.slice(head.length);
  expect(shown.length).toBeLessThan(long.length);
  expect(long.startsWith(shown.slice(0, -1)), shown).toBe(true);
  expectInsideSafe(s);
  expectNoOverlap(s);
  expectNoteOverButtons(s, shown);
  await page.screenshot({ path: `${SHOTS}/result-episode-long.png` });
  expect(errors).toEqual([]);
});

test('@huntEvents a won hunt that opens a 결속 장면 and offers an event keeps 지금 보기 off the unlock card: the event comes first', async ({ page }) => {
  test.setTimeout(120_000);
  // ijun_adult_1 waits on 「첫 과열」 (seen), his affection (met) and an attack level 3 gives him: the
  // won test hunt's exp takes him from just short of level 3 to it.
  const scene = 'ijun_adult_1', hunt = runs.ch1_hunt1;
  const affection = scenes[scene].requires.find(r => r.kind === 'affection' && r.char === IJUN)!.gte!;
  const level3 = config.levelExpBase.value * 2 + config.levelExpStep.value;
  const pack = episodePack(), gain = (pack.runs as Record<string, { rewards: { exp: number } }>)[HUNT.win].rewards.exp;
  await prepare(page, pack, {
    // 태호 goes too: the story event is his, and an event follows only a hunt its companion went on.
    party: [IJUN, TAEHO], seenScenes: ['ch1_intro', hunt.intro!.scene, hunt.next!.scene], questsDone: [hunt.completesQuest!],
    affection: { [IJUN]: affection }, exp: { [IJUN]: level3 - gain },
  });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  const s = await huntResult(page);
  expect(s.result).toMatchObject({ outcome: 'won', unlocked: [scene], unlockPlay: null, episode: { id: EP.story }, cta: { label: '이벤트 보기', enabled: true } });
  expectInsideSafe(s);
  expectNoOverlap(s);
  expectNoteOverButtons(s, EP_TITLE.story);
  await page.screenshot({ path: `${SHOTS}/result-episode-unlock.png` });
  expect(errors).toEqual([]);
});

test('@huntEvents a hunt started from the event hub plays its event from the result and goes back to the hub', async ({ page }) => {
  test.setTimeout(180_000);
  // The won test hunt is the one node of the season event SEASON; the event clock is pinned inside
  // its open days, and the notice has announced it already (it stays out of the way).
  await prepare(page, episodePack({ season: true }), { party: [TAEHO] });
  await page.evaluate(([k, ids]) => localStorage.setItem(k, JSON.stringify(ids)), [SEEN_KEY, [SEASON.id]] as const);
  await page.addInitScript((at) => { window.__funchNow = () => at; }, SEASON.at);
  const errors = await open(page, 'scene=Event&seed=1');
  let s = await arrive(page, 'Event');
  expect(s.event).toMatchObject({ eventId: SEASON.id, phase: 'open' });
  expect(s.event!.nodes[0]).toMatchObject({ type: 'run', ref: HUNT.win, state: 'open' });
  await tap(page, s.event!.nodes[0].button!.rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: HUNT.win });
  await tap(page, s.party!.cta.rect);
  s = await huntResult(page);
  // The event comes first: 이벤트 보기, not 이벤트로; 다시 토벌 still goes.
  expect(s.result).toMatchObject({
    outcome: 'won', story: null, episode: { id: EP.story, type: 'story' }, cta: { label: '이벤트 보기', enabled: true },
    retry: { label: '다시 토벌', to: 'Run', enabled: true },
  });
  expectInsideSafe(s);
  expectNoOverlap(s);

  await tap(page, s.result!.cta.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: EP.story, kind: 'episode', from: 'Event' });
  await playThrough(page);
  s = await arrive(page, 'Event');
  expect(s.event!.eventId).toBe(SEASON.id);
  expect(s.progress!.seenScenes).toContain(EP.story);
  expect(errors).toEqual([]);
});

test('@huntEvents with chapter ch1 fixing 태호 and 이준, an 이준 the hunt overheated turns 다시 토벌 into 케어로 on him', async ({ page }) => {
  test.setTimeout(120_000);
  // 이준 one battle short of 과열: the hunt's one battle (fatigueBattle) takes him to overheatAt. He is
  // fixed, so he sorties though the saved party is 태호 alone.
  await prepare(page, episodePack({ fixed: [TAEHO, IJUN] }), {
    party: [TAEHO], fatigue: { [IJUN]: config.overheatAt.value - config.fatigueBattle.value },
  });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  let s = await huntResult(page);
  expect(s.result!.fatigue[IJUN]).toMatchObject({ hot: true, now: config.overheatAt.value });
  // 백이준 ends in a final consonant: 이 (core/format.ts josa).
  expect(characters[IJUN].name).toBe('백이준');
  expect(s.result!.retry).toMatchObject({ label: '케어로', to: 'Care', enabled: true, note: '백이준이 과열이라 먼저 진정해야 출격할 수 있어요' });
  expect(s.bounds!.some(b => b.name === `text:${'백이준이 과열이라 먼저 진정해야 출격할 수 있어요'.slice(0, 16)}`)).toBe(true);
  expect(s.result!.cta.label).toBe('이벤트 보기');
  expectInsideSafe(s);
  expectNoOverlap(s);
  await page.screenshot({ path: `${EVIDENCE}/result-fixed-hot.png` });

  await tap(page, s.result!.retry.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe(IJUN);
  expect(errors).toEqual([]);
});

test('@huntEvents with chapter ch1 fixing 이준 alone, a saved party the hunt overheated whole keeps 다시 토벌: 이준 still goes', async ({ page }) => {
  test.setTimeout(120_000);
  // 태호, the saved party, one battle short of 과열; 이준 fixed and fresh. Both sortie, and the hunt's
  // one battle (fatigueBattle) takes 태호 to overheatAt. sortieParty with the fixed members still has
  // 이준, so the secondary is 다시 토벌 (without them it would be 편성으로: nobody in the saved party).
  await prepare(page, episodePack({ fixed: [IJUN] }), {
    party: [TAEHO], fatigue: { [TAEHO]: config.overheatAt.value - config.fatigueBattle.value },
  });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  let s = await huntResult(page);
  expect(s.result!.fatigue[TAEHO]).toMatchObject({ hot: true, now: config.overheatAt.value });
  expect(s.result!.fatigue[IJUN]).toMatchObject({ hot: false });
  expect(characters[TAEHO].name).toBe('강태호');
  expect(s.result!.retry).toMatchObject({ label: '다시 토벌', to: 'Run', enabled: true, note: '강태호 과열 — 다음 토벌에서 빠집니다' });
  expect(s.bounds!.some(b => b.name === `text:${'강태호 과열 — 다음 토벌에서 빠집니다'.slice(0, 16)}`)).toBe(true);
  expectInsideSafe(s);
  expectNoOverlap(s);

  // 다시 토벌 starts the hunt with 이준 alone: 태호 sits it out.
  await tap(page, s.result!.retry.rect);
  s = await arrive(page, 'Run');
  expect(s.run).toMatchObject({ runId: HUNT.win });
  expect(s.run!.party.map(m => m.id)).toEqual([IJUN]);
  expect(errors).toEqual([]);
});

/** The won test hunt's rematch in rematchPack: the same place fought again once its quest is done. */
const AGAIN = 'test_ep_again';
/** The quest the won test hunt completes in rematchPack. */
const WIN_QUEST = 'q_test_ep_win';

/**
 * episodePack() whose won hunt completes WIN_QUEST and has a rematch (RunDef `rematch`): once it is
 * won, the run that goes out for it is AGAIN (core/rematch.ts huntRunId), which fixes `fixed`.
 */
function rematchPack(fixed: string[] = []): Record<string, unknown> {
  const pack = episodePack() as { runs: Record<string, Record<string, unknown>> };
  pack.runs[HUNT.win] = { ...pack.runs[HUNT.win], completesQuest: WIN_QUEST, rematch: AGAIN };
  pack.runs[AGAIN] = {
    id: AGAIN, name: '[시험 체육관 재대결]', stage: PLACE, battles: [['test_ep_dummy']], augmentChoices: 0, rewards: { exp: 10, currency: 10 },
    ...(fixed.length > 0 ? { fixed } : {}),
  };
  return pack;
}

test('@huntEvents a won hunt its quest swaps for a rematch: 다시 토벌 starts the rematch, not the hunt just won', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: the first win of the hunt completes its quest, so from now on it goes out as AGAIN.
  await prepare(page, rematchPack(), { party: [TAEHO] });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  let s = await huntResult(page);
  expect(s.result!.outcome).toBe('won');
  expect(s.progress!.questsDone).toContain(WIN_QUEST);
  expect(s.result!.retry).toMatchObject({ label: '다시 토벌', to: 'Run', enabled: true });

  // Act
  await tap(page, s.result!.retry.rect);

  // Assert: the run hub of the rematch.
  s = await arrive(page, 'Run');
  expect(s.run!.runId).toBe(AGAIN);
  expect(errors).toEqual([]);
});

test('@huntEvents a won hunt its quest swaps for a rematch: 케어로 asks for the rematch\'s fixed companion', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: the rematch fixes 이준, who is overheated; the hunt just won fixes no one and 태호 went alone.
  await prepare(page, rematchPack([IJUN]), { party: [TAEHO], fatigue: { [IJUN]: config.overheatAt.value } });
  const errors = await open(page, `scene=Run&run=${HUNT.win}&seed=1`);
  let s = await huntResult(page);

  // Assert: the run that would go out again cannot start, so the secondary calls him to the care room.
  expect(s.result!.retry).toMatchObject({ label: '케어로', to: 'Care', enabled: true, note: `${characters[IJUN].name}이 과열이라 먼저 진정해야 출격할 수 있어요` });

  // Act / Assert
  await tap(page, s.result!.retry.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe(IJUN);
  expect(errors).toEqual([]);
});
