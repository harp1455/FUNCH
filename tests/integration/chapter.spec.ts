// Playwright @lobby (통합 할 일 7, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md §1):
// the lobby's primary button follows the next step (core/chapter.ts nextStep) — 출격 to the next
// hunt (whose intro story the party screen plays first), 이야기 to the next story (on even while
// every member is overheated), 출격 to the last hunt won again once the chapter's main path is done,
// 먼저 진정 to the care room while a member the hunt fixes (고정 출격, 통합 8) is overheated, and on a
// hunt that fixes no one off with 전원 과열 while every member is overheated and on again once one
// is calmed — the party
// screen for a sortie (from the lobby, or from the story that leads into a hunt) takes a member who
// joined since, and the chapter list counts the main path
// apart from the 결속 장면, with no minigame row, paging chapter 1's rows. Every id, title and count the checks expect comes
// from data/. Real time (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, freePartyPack, open, seed, seedPack, seedSave, state as stateOf, tap } from './game';
import { settle, skipThroughChoices } from './play';
import type { Screen, Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const config = read<Record<'overheatAt' | 'partyMax', { value: number }>>('data/config.json');
const theme = read<{ space: number[] }>('data/theme.json');
const runs = read<Record<string, { name?: string; completesQuest?: string; intro?: { scene: string }; rematch?: string; fixed?: string[]; commission?: string }>>('data/base/runs.json');
const scenes = read<Record<string, { kind: 'story' | 'adult'; next?: { run: string } }>>('data/base/scenes.json');
const characters = read<Record<string, { name: string; joins?: unknown[] }>>('data/base/characters.json');
const chapters = read<Record<string, { title: string; nodes: { id: string; type: string; ref: string }[] }>>('data/base/chapters.json');

const CH1 = chapters.ch1.nodes;
const PARTY = ['taeho', 'ijun'];
/** A new game just after 발령. */
const PAST_INTRO = ['prologue_world', 'ch1_intro'];
/** The first hunt and its intro, and the stories up to its closing one, 「첫 과열」. */
const FIRST_HUNT = 'ch1_hunt1';
const PAST_FIRSTHEAT = [...PAST_INTRO, runs[FIRST_HUNT].intro!.scene, 'ch1_firstheat'];
/**
 * Every story scene of chapter 1, and every quest its hunts on the main path complete (the 전담 의뢰
 * at the end of its list, 통합 14, are not on it); the last hunt of that path.
 * A save with all of them and still in chapter 1 is what a chapter that does not move on shows (the
 * last chapter, or one with no nextRequires): play never leaves chapter 1 there, since the commit
 * that sees 「결산」 moves the save on to chapter 2 (core advanceChapter), but the lobby only moves a
 * chapter at a commit, so the seed stays in chapter 1 (seedSave's chapter) for as long as a test reads it.
 */
const STORIES = ['prologue_world', ...CH1.filter(n => n.type === 'scene' && scenes[n.ref].kind === 'story').map(n => n.ref)];
const MAIN_HUNTS = CH1.filter(n => n.type === 'run' && runs[n.ref].commission === undefined);
const QUESTS = MAIN_HUNTS.map(n => runs[n.ref].completesQuest!);
const LAST_HUNT = MAIN_HUNTS.at(-1)!.ref;

/** The member who joins in chapter 1 (his `joins` flag), his flag, and the story that sets it (5화). */
const MUJIN = 'mujin';
const JOIN_MUJIN = 'join_mujin';
const JOIN_SCENE = 'ch1_mujin_join';

/** A name with its subject particle: 가 after a final vowel, 이 after a final consonant. */
const subject = (name: string): string => {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  return `${name}${code >= 0 && code < 11172 && code % 28 !== 0 ? '이' : '가'}`;
};

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/**
 * A chapter 1 scene's title as the goal card's 다음 line writes it: without the chapter title in
 * front ("제1장 4화 「…」" is "4화 「…」"), as the card's own title names the chapter.
 */
const inCh1 = (title: string): string => {
  expect(title.startsWith(`${chapters.ch1.title} `), title).toBe(true);
  return title.slice(chapters.ch1.title.length + 1);
};
/** The main path as the lobby lists it: its stories and hunts, less the 전담 의뢰 (their rows' kind 의뢰). */
const mainOf = (nodes: NonNullable<Screens['lobby']>['nodes']) => nodes.filter(n => (n.type === 'run' && n.kind !== '의뢰') || (n.type === 'scene' && n.kind === '이야기'));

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

test('@lobby while a fixed companion is overheated the primary is 먼저 진정, and the tap opens his care room', async ({ page }) => {
  // Arrange: the next step is the first hunt, whose chapter fixes 태호 and 이준 (통합 8); 태호 is overheated.
  await seed(page, seedSave({ seenScenes: PAST_INTRO, party: PARTY, fatigue: { taeho: config.overheatAt.value } }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');

  // Assert: the hunt would not start, so the button calls him to 과열 진정; the goal card still names the hunt.
  expect(s.lobby!.buttons.sortie).toMatchObject({
    label: '먼저 진정', sub: `${subject(characters.taeho.name)} 과열이에요`, enabled: true, step: { kind: 'care', ref: 'taeho', replay: false, why: 'calm' },
  });
  expect(s.lobby!.goalNext).toBe(`다음 — ${runs[FIRST_HUNT].name} 토벌`);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/lobby-calm-first.png` });

  // Act: the tap goes to the care room on 태호, where 과열 진정 waits.
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Care');
  expect(s.care).toMatchObject({ selected: 'taeho', calm: { visible: true, enabled: true } });
  expect(errors).toEqual([]);
});

test('@lobby an overheated companion no hunt fixes leaves the primary on 출격', async ({ page }) => {
  // Arrange: 무진 has joined and is in the saved party (not fixed in chapter 1), overheated; the next step is the 찜질방 hunt.
  await seed(page, seedSave({
    seenScenes: [...PAST_FIRSTHEAT, 'ch1_mujin', JOIN_SCENE, 'ch1_sauna'],
    questsDone: [runs[FIRST_HUNT].completesQuest!, runs.ch1_mujin.completesQuest!], party: [...PARTY, MUJIN], roster: [...PARTY, MUJIN], flags: [JOIN_MUJIN],
    fatigue: { [MUJIN]: config.overheatAt.value },
  }));
  const errors = await open(page, 'scene=Lobby');
  const s = await arrive(page, 'Lobby');

  // Assert: 무진 is overheated (the care tile says so), and the hunt goes ahead without him.
  expect(s.progress!.fatigue[MUJIN]).toBeGreaterThanOrEqual(config.overheatAt.value);
  expect(s.lobby!.buttons.care.caption).toBe('과열 1명 · 진정 필요');
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '출격', enabled: true, step: { kind: 'run', ref: 'ch1_sauna', replay: false } });
  expect(errors).toEqual([]);
});

test('@lobby a replay that goes out as its rematch asks 먼저 진정 for the rematch\'s fixed companion', async ({ page }) => {
  // Arrange: chapter 1 fixes no one here (freePartyPack), while 재개발 구역's rematch fixes 태호 and
  // 이준 itself (data/base/runs.json). 무진 has joined and 6화 is held back (it waits on the last
  // hunt's quest), so the primary replays 재개발 구역, which goes out as its rematch (core/rematch.ts
  // huntRunId); 태호 is overheated.
  const rematch = runs.ch1_mujin.rematch!;
  expect(runs[rematch].fixed).toEqual(PARTY);
  const raw = read<Record<string, Record<string, unknown>>>('data/base/scenes.json');
  const sauna = CH1.find(n => n.type === 'scene' && (raw[n.ref] as { next?: { run?: string } }).next?.run === 'ch1_sauna')!.ref;
  const pack = freePartyPack() as { version: string; scenes: Record<string, unknown> };
  pack.scenes[sauna] = { ...raw[sauna], requires: [{ kind: 'quest', id: runs.ch1_ballpark.completesQuest! }] };
  await seedPack(page, pack);
  await seed(page, seedSave({
    seenScenes: [...PAST_FIRSTHEAT, 'ch1_mujin', JOIN_SCENE], questsDone: [runs[FIRST_HUNT].completesQuest!, runs.ch1_mujin.completesQuest!],
    flags: [JOIN_MUJIN], roster: [...PARTY, MUJIN], party: PARTY, fatigue: { taeho: config.overheatAt.value },
  }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');

  // Assert: the rematch would not start without 태호, so the primary calls him to 과열 진정.
  expect(s.lobby!.buttons.sortie).toMatchObject({
    label: '먼저 진정', sub: `${subject(characters.taeho.name)} 과열이에요`, enabled: true, step: { kind: 'care', ref: 'taeho', why: 'calm' },
  });

  // Act / Assert
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('taeho');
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
  expect(s.lobby!.goalNext).toBe(`다음 — ${inCh1(story.title)}`);
  expect(s.lobby!.buttons.story.caption).toBe(`제1장 · ${main.filter(n => n.state === 'done').length} / ${main.length}`);
  // The scene title fits the button: its note ends a space[4] gap clear of the two chevrons at its right
  // end, where the button draws them (chevronsX, from the same numbers as its drawing).
  const btn = s.lobby!.buttons.sortie.rect, note = s.lobby!.buttons.sortie.subRect!, chevrons = s.lobby!.buttons.sortie.chevronsX!;
  expect(note.w).toBeGreaterThan(0);
  expect(chevrons).toBeGreaterThan(btn.x + btn.w / 2);
  expect(chevrons).toBeLessThan(btn.x + btn.w);
  expect(note.x + note.w).toBeLessThanOrEqual(chevrons - theme.space[4] + 0.5);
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
  // Arrange: no 결속 장면 seen; they never become the button's step. Still in chapter 1, as a chapter
  // that does not move on stays (STORIES).
  await seed(page, seedSave({ seenScenes: STORIES, questsDone: QUESTS, party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(mainOf(s.lobby!.nodes).every(n => n.state === 'done')).toBe(true);

  // Assert: a hunt with no name is named by its row title.
  const name = runs[LAST_HUNT].name, title = s.lobby!.nodes.find(n => n.type === 'run' && n.ref === LAST_HUNT)!.title;
  expect(s.lobby!.buttons.sortie).toMatchObject({
    label: '출격', sub: name ? `${name} 다시 토벌` : `${title} 다시`, enabled: true, step: { kind: 'run', ref: LAST_HUNT, replay: true },
  });
  expect(s.lobby!.goalNext).toBe('이 장의 이야기를 모두 마쳤습니다');
  // The 다음 line ends before the boss as drawn: his claws reach left of his slot on the card.
  await settle(page);
  s = await state(page);
  expect(s.lobby!.goalBossLeft).not.toBeNull();
  expect(s.lobby!.goalNextRect.w).toBeGreaterThan(0);
  expect(s.lobby!.goalNextRect.x + s.lobby!.goalNextRect.w).toBeLessThanOrEqual(s.lobby!.goalBossLeft!);
  // So does the row of diamonds, one a main-path node, however many the chapter has.
  expect(s.lobby!.goalMarksEnd).toBeGreaterThan(s.lobby!.goalNextRect.x);
  expect(s.lobby!.goalMarksEnd).toBeLessThanOrEqual(s.lobby!.goalBossLeft!);
  const main = mainOf(s.lobby!.nodes);
  expect(s.lobby!.buttons.story.caption).toBe(`제1장 · ${main.length} / ${main.length}`);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/lobby-replay.png` });

  // Act / Assert: the party screen for that hunt.
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: LAST_HUNT });
  expect(errors).toEqual([]);
});

test('@lobby with everyone overheated the primary to a hunt that fixes no one is off with 전원 과열, and on again once the care room calms one', async ({ page }) => {
  // Arrange: 무진's story seen, so his hunt is next; both members overheated. 태호's first 결속 장면 is
  // seen too, so 과열 진정 offers it again rather than playing it as new. Chapter 1 fixes 태호 and
  // 이준 (통합 8: an overheated one turns the primary into 먼저 진정, tested above), so a pack whose
  // chapter 1 fixes no one keeps the hunt free.
  const hot = Object.fromEntries(PARTY.map(id => [id, config.overheatAt.value]));
  await seedPack(page, freePartyPack());
  await seed(page, seedSave({
    seenScenes: [...PAST_FIRSTHEAT, 'ch1_mujin', 'taeho_adult_1'], questsDone: [runs[FIRST_HUNT].completesQuest!], party: PARTY, fatigue: hot,
  }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');

  // Assert
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '출격', sub: '전원 과열', enabled: false, step: { kind: 'run', ref: 'ch1_mujin', replay: false } });

  // Act: a tap on it.
  await tap(page, s.lobby!.buttons.sortie.rect);
  await page.waitForTimeout(600);

  // Assert: still the lobby.
  expect((await state(page)).scene).toBe('Lobby');

  // Act: 케어, 과열 진정 on the member it opens on, his line read through, back to the lobby.
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  const calmed = s.care!.selected;
  expect(s.care!.calm).toMatchObject({ visible: true, enabled: true });
  await settle(page);
  // His one 결속 장면 is seen, so 과열 진정 asks how; 스킵하기 calms him at once, with his calm line.
  await tap(page, s.care!.calm.rect);
  await expect.poll(async () => (await state(page)).care?.calmChoice ?? null).not.toBeNull();
  await settle(page);
  await tap(page, (await state(page)).care!.calmChoice!.skip.rect);
  await expect.poll(async () => (await state(page)).care?.answer?.text).toBeTruthy();
  await expect.poll(async () => {
    const c = (await state(page)).care!;
    if (c.answer) await tap(page, c.answer.dialogue);
    return c.answer === null;
  }, { intervals: [300] }).toBe(true);
  s = await state(page);
  expect(s.progress!.fatigue[calmed]).toBe(0);
  await tap(page, s.care!.back.rect);
  s = await arrive(page, 'Lobby');

  // Assert: 출격 to his hunt again, on.
  expect(s.lobby!.overheated).toBe(false);
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '출격', sub: `${runs.ch1_mujin.name} 토벌`, enabled: true, step: { kind: 'run', ref: 'ch1_mujin', replay: false } });
  expect(errors).toEqual([]);
});

test('@lobby with everyone overheated the primary to a story stays on: an older save goes to 「첫 출동」 it never saw', async ({ page }) => {
  // Arrange: the first hunt won before its intro story existed (an older save); both members overheated.
  const hot = Object.fromEntries(PARTY.map(id => [id, config.overheatAt.value]));
  await seed(page, seedSave({ seenScenes: PAST_INTRO, questsDone: [runs[FIRST_HUNT].completesQuest!], party: PARTY, fatigue: hot }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  const intro = s.lobby!.nodes.find(n => n.type === 'scene' && n.ref === runs[FIRST_HUNT].intro!.scene)!;

  // Assert: a story needs nobody, so 전원 과열 does not hold it.
  expect(s.lobby!.overheated).toBe(true);
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '이야기', sub: intro.title, enabled: true, step: { kind: 'scene', ref: intro.ref, replay: false } });
  expect(s.lobby!.goalNext).toBe(`다음 — ${inCh1(intro.title)}`);

  // Act / Assert: the tap plays it.
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: intro.ref, from: 'Lobby', replay: false });
  expect(errors).toEqual([]);
});

test('@lobby after 무진 joins, 출격 opens the party screen with him in the draft after the saved party', async ({ page }) => {
  // Arrange: chapter 1 done and 무진 joined (his flag, on the roster), the party still saved as two;
  // still in chapter 1 (STORIES).
  expect(characters[MUJIN].joins?.length).toBeGreaterThan(0);
  await seed(page, seedSave({
    seenScenes: STORIES, questsDone: QUESTS, flags: [JOIN_MUJIN], roster: [...PARTY, MUJIN], party: PARTY,
  }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.progress!.party).toEqual(PARTY);

  // Act
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '출격', enabled: true, step: { kind: 'run', ref: LAST_HUNT, replay: true } });
  await tap(page, s.lobby!.buttons.sortie.rect);

  // Assert: three in the draft, the saved two first; the save is not changed until the party screen's 출격.
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: LAST_HUNT });
  expect(s.party!.slots).toEqual([...PARTY, MUJIN, ...Array(config.partyMax.value - 3).fill(null)]);
  expect(s.progress!.party).toEqual(PARTY);
  expect(errors).toEqual([]);
});

test('@lobby right after 무진 joins, the story that leads into the next hunt opens its party screen with him in the draft', async ({ page }) => {
  // Arrange: chapter 1 up to 무진's join (every story before the first one whose next is a hunt seen,
  // every hunt before it won); 무진 on the roster, never fought; the party still saved as two.
  const join = CH1.findIndex(n => n.type === 'scene' && n.ref === JOIN_SCENE);
  const lead = CH1.slice(join + 1).find(n => n.type === 'scene' && scenes[n.ref].next?.run !== undefined)!;
  const before = CH1.slice(0, CH1.indexOf(lead));
  await seed(page, seedSave({
    seenScenes: ['prologue_world', ...before.filter(n => n.type === 'scene' && scenes[n.ref].kind === 'story').map(n => n.ref)],
    questsDone: before.filter(n => n.type === 'run').map(n => runs[n.ref].completesQuest!),
    flags: [JOIN_MUJIN], roster: [...PARTY, MUJIN], party: PARTY,
  }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '이야기', enabled: true, step: { kind: 'scene', ref: lead.ref } });

  // Act: the primary plays the story; at its end it goes on into its hunt's party screen.
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: lead.ref, from: 'Lobby', replay: false });
  await skipThroughChoices(page, lead.ref);
  s = await arrive(page, 'Party');

  // Assert: three in the draft, as the lobby's 출격 proposes it; the save keeps the two until the party screen's 출격.
  expect(s.party).toMatchObject({ mode: 'sortie', runId: scenes[lead.ref].next!.run });
  expect(s.party!.slots).toEqual([...PARTY, MUJIN, ...Array(config.partyMax.value - 3).fill(null)]);
  expect(s.progress!.party).toEqual(PARTY);
  expect(errors).toEqual([]);
});

test('@lobby the chapter list counts the main path and the 결속 장면 apart under its title, with no minigame row', async ({ page }) => {
  // Arrange: past 「첫 과열」 with 태호's first 결속 장면 seen.
  await seed(page, seedSave({ seenScenes: [...PAST_FIRSTHEAT, 'taeho_adult_1'], questsDone: [runs[FIRST_HUNT].completesQuest!], party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  const nodes = s.lobby!.nodes, main = mainOf(nodes), bond = nodes.filter(n => n.type === 'scene' && n.kind === '결속 장면');
  expect(nodes.some(n => n.type === 'minigame')).toBe(false);
  // …nor 무진's 전담 의뢰 before he joins (its row would name him, 통합 14).
  expect(s.progress!.roster).not.toContain('mujin');
  expect(nodes.map(n => n.id)).toEqual(CH1.filter(n => n.type !== 'minigame' && runs[n.ref]?.commission !== 'mujin').map(n => n.id));

  // Act
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true); // the panel has slid in
  s = await state(page);

  // Assert: two counts, each its own caption on one line, above the first row.
  const counts = [`본편 ${main.filter(n => n.state === 'done').length} / ${main.length}`, `결속 장면 ${bond.filter(n => n.state === 'done').length} / ${bond.length}`];
  // One chapter so far: no tabs. Chapter 1's rows outnumber what fits, so the list pages them.
  const list = s.lobby!.chapterList!;
  expect(list).toMatchObject({ counts, tabs: {}, empty: null, scroll: { first: 0, total: nodes.length } });
  expect(list.scroll.fit).toBeLessThan(nodes.length);
  const [mainRect, bondRect] = counts.map(c => s.bounds!.find(b => b.name === `text:${c}`)!.rect);
  expect(mainRect, counts[0]).toBeDefined();
  expect(bondRect, counts[1]).toBeDefined();
  expect(Math.abs(mainRect.y - bondRect.y)).toBeLessThan(2);
  expect(bondRect.x).toBeGreaterThan(mainRect.x + mainRect.w);
  const first = s.bounds!.find(b => b.name === 'text:01')!.rect;
  expect(mainRect.y + mainRect.h).toBeLessThanOrEqual(first.y);
  // One row a node, no more (no minigame row), and only the rows in view are drawn: the row numbers
  // are the two-digit texts in the list's left column, where 01 stands.
  const inView = nodes.slice(0, list.scroll.fit);
  expect(s.bounds!.filter(b => /^text:\d\d$/.test(b.name) && Math.abs(b.rect.x - first.x) < 2).map(b => b.name))
    .toEqual(inView.map((_, i) => `text:${String(i + 1).padStart(2, '0')}`));
  expect(Object.keys(s.lobby!.nodeActions).every(id => inView.some(n => n.id === id))).toBe(true);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/chapter-list-counts.png` });
  expect(errors).toEqual([]);
});

test('@lobby with the main path done, the chapter list opens with the first 결속 장면 that can still be seen in view, on a later page', async ({ page }) => {
  // Arrange: chapter 1 done and the save in chapter 2 (no node yet); 태호's first 결속 장면 open. The
  // installed pack gives its script (a test line), as the content does: without it, a boot with an
  // installed pack has the scene stand in with no button (standIn.ts).
  const [chapter1, chapter2] = Object.keys(chapters);
  const rows = CH1.filter(n => n.type !== 'minigame');
  const bond = rows.findIndex(n => n.type === 'scene' && scenes[n.ref].kind === 'adult');
  const ref = rows[bond].ref;
  const pack = {
    id: 'test_bond_focus', version: '0.1.4',
    characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [], scenes: {},
    scripts: { [ref]: [{ text: '[결속 장면 시험]' }] },
  };
  await seedPack(page, pack);
  await seed(page, seedSave({ chapter: chapter2, seenScenes: STORIES, questsDone: QUESTS, party: PARTY }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.chapter).toEqual({ id: chapter2, soon: true });

  // Act: the list opens on chapter 2; its chapter 1 tab.
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true); // the panel has slid in
  await tap(page, (await state(page)).lobby!.chapterList!.tabs[chapter1].rect);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.chapter).toBe(chapter1);
  s = await state(page);

  // Assert: no next node, so the first row that can be played for the first time is in view: the
  // 결속 장면, past the first page, its button on.
  const list = s.lobby!.chapterList!;
  expect(list.scroll.fit).toBeLessThanOrEqual(bond);
  expect(list.scroll.first).toBe(bond - list.scroll.fit + 1);
  expect(s.lobby!.nodeActions[rows[bond].id]).toMatchObject({ enabled: true });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/chapter-list-bond-in-view.png` });
  expect(errors).toEqual([]);
});
