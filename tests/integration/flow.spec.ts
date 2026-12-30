// Playwright: the first screens of the loop (Task 12) — Title with the first-run name entry,
// the Lobby (chapter nodes, menu, 케어) and the recollection Gallery's three states (R11).
// Real time, polling window.game.state (helpers in game.ts).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import {
  EVIDENCE, arrive as arriveAt, artOr, expectInsideSafe, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap,
  type Btn, type Rect,
} from './game';
import { careAction, passGreeting, settle, skipThroughChoices, skipToEnd } from './play';
import type { Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as {
  playerNameMax: { value: number };
  careMax: { value: number };
};
/** data/care_actions.json: what each care action gives. */
const CARE = Object.fromEntries((JSON.parse(readFileSync(resolve('data/care_actions.json'), 'utf8')) as {
  actions: { id: string; affection: number; fatigue: number }[];
}).actions.map(a => [a.id, a]));
const theme = JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as { space: number[]; sizes: { touchMin: number } };
const scenes = JSON.parse(readFileSync(resolve('data/base/scenes.json'), 'utf8')) as Record<string, { kind: string; char?: string }>;
const characters = JSON.parse(readFileSync(resolve('data/base/characters.json'), 'utf8')) as Record<string, { joins?: unknown[] }>;
const chapters = JSON.parse(readFileSync(resolve('data/base/chapters.json'), 'utf8')) as Record<string, { nodes: { id: string }[] }>;
/** A new game's roster: the characters with no `joins` condition. */
const startRoster = Object.keys(characters).filter(id => !characters[id].joins?.length);
/** The base pack's gallery cards for a roster: its members' adult scenes (one still to join has none, core/gallery.ts onRoster). */
const cardsOf = (roster: readonly string[]): number =>
  Object.values(scenes).filter(x => x.kind === 'adult' && x.char !== undefined && roster.includes(x.char)).length;
/** docs/ui/ui-direction.md §3.1: the top band's menu plate. */
const MENU = { x: 1784, y: 16, w: 64, h: 64 };

type State = Screens;

const state = (page: Page): Promise<State> => stateOf<State>(page);
/** Waits until `scene` is active and has finished its entrance. */
const arrive = (page: Page, scene: 'Title' | 'Lobby' | 'Gallery' | 'Story' | 'Party' | 'Care'): Promise<State> => arriveAt<State>(page, scene);

/**
 * The menu plate sits in its §3.1 slot: a 64x64 face centred in an 88x88 touch target, its face
 * clear of the wallet to its left. It opens the menu popup (GameMenu), so it takes taps.
 */
function expectMenuPlate(menu: Btn | undefined, wallet: Rect): void {
  expect(menu, 'menu plate').toBeDefined();
  const r = menu!.rect, touch = theme.sizes.touchMin;
  expect(r).toEqual({ x: MENU.x - (touch - MENU.w) / 2, y: MENU.y - (touch - MENU.h) / 2, w: touch, h: touch });
  expect(menu!.enabled).toBe(true);
  expect(MENU.x).toBeGreaterThanOrEqual(wallet.x + wallet.w);
}

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@flow a new player names the protagonist on the title and reaches the prologue', async ({ page }) => {
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  expect(s.progress?.playerName).toBe('');
  expect(s.title!.modal).toBeNull();
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-title.png` });

  await tap(page, s.title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  const input = page.locator('#player-name');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('maxlength', String(config.playerNameMax.value));
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(false);

  await input.fill('   ');
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(false);
  await input.fill('한결');
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(true);
  await page.waitForTimeout(400); // the panel's entrance has settled
  s = await state(page);
  expectInsideSafe(s);
  // 결정 sits flush with the popup's padded right edge, also after it was enabled (a moved
  // Button keeps its face width, faceW: Phaser's setPosition resets a `w` axis of its own).
  const { panel, confirm } = s.title!;
  expect(confirm!.rect.x + confirm!.rect.w).toBe(panel!.x + panel!.w - theme.space[6]);
  // A landscape phone keyboard covers about the bottom 55-60 % of the screen (the page keeps its
  // size under it), so the whole popup, input and 결정 included, stays in the top 40 %.
  expect(panel!.y + panel!.h).toBeLessThanOrEqual(1080 * 0.4);
  expect(confirm!.rect.y + confirm!.rect.h).toBeLessThanOrEqual(1080 * 0.4);
  await page.screenshot({ path: `${EVIDENCE}/t12-name.png` });

  await tap(page, s.title!.confirm!.rect);
  s = await arrive(page, 'Story');
  expect(s.progress?.playerName).toBe('한결');
  expect(s.story).toMatchObject({ sceneId: 'prologue_world', from: 'Lobby', replay: false });
  // The script opens on '검은 화면': no place stands in for it.
  expect(s.story!.stage).toMatchObject({ bg: '검은 화면', backdrop: null });
  await expect(input).toHaveCount(0); // the HTML field leaves with the modal

  // The name was saved and the prologue is not seen yet (the player quit in the middle of it): after
  // a reload the title opens the prologue again, not the lobby. (Reloaded until the save shows: see
  // the care test for why a reload can briefly read the old save.)
  await expect.poll(async () => {
    await page.reload();
    return (await arrive(page, 'Title')).progress?.playerName;
  }, { timeout: 20_000 }).toBe('한결');
  s = await state(page);
  expect(s.progress?.seenScenes).toEqual([]);
  await tap(page, s.title!.targets.start);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: 'prologue_world', replay: false, line: 0 });
  expect(errors).toEqual([]);
});

test('@flow a new player names the protagonist, reads the prologue and 발령, and lands on the first hunt\'s party', async ({ page }) => {
  test.setTimeout(180_000); // both scripts are long: skip runs them at its own pace, and every last page types itself out
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
  await page.locator('#player-name').fill('한결');
  await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(true);
  await page.waitForTimeout(400);
  await tap(page, (await state(page)).title!.confirm!.rect);

  // 프롤로그: skip to the last page, tap past it; 발령 follows with the same `from`.
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: 'prologue_world', from: 'Lobby', replay: false });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${EVIDENCE}/t16-prologue.png` });
  await skipToEnd(page, 'prologue_world');
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: 'ch1_intro', from: 'Lobby', replay: false, line: 0 });
  expect(s.progress?.seenScenes).toEqual(['prologue_world']);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${EVIDENCE}/t16-assignment.png` });
  await skipThroughChoices(page, 'ch1_intro');

  // 발령 ends on the first hunt's party screen, sortie mode, with the new game's party.
  s = await arrive(page, 'Party');
  expect(s.party).toMatchObject({ mode: 'sortie', runId: 'ch1_hunt1' });
  expect(s.party!.slots.filter(Boolean)).toEqual(['taeho', 'ijun']);
  expect(s.progress?.seenScenes).toEqual(['prologue_world', 'ch1_intro']);
  expectInsideSafe(s);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${EVIDENCE}/t16-first-hunt-party.png` });
  expect(errors).toEqual([]);
});

test('@flow replaying 발령 from the chapter list returns where it came from and never opens the party', async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro'] }));
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  await passGreeting(page); // the opening was seen: no story first, the greeting
  s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  await page.waitForTimeout(400);
  const node = (await state(page)).lobby!.nodes.find(n => n.ref === 'ch1_intro')!;
  await tap(page, (await state(page)).lobby!.nodeActions[node.id].rect);
  s = await arrive(page, 'Story');
  expect(s.story).toMatchObject({ sceneId: 'ch1_intro', from: 'Lobby', replay: true });
  await skipThroughChoices(page, 'ch1_intro');
  s = await arrive(page, 'Lobby');
  expect(s.party).toBeUndefined();
  expect(s.progress?.seenScenes).toEqual(['prologue_world', 'ch1_intro']);
  expect(errors).toEqual([]);
});

test('@flow the lobby lists the chapter nodes and the party and gallery buttons', async ({ page }) => {
  await seed(page, seedSave({ seenScenes: ['prologue_world'] }));
  const errors = await open(page);
  let s = await arrive(page, 'Title');
  await tap(page, s.title!.targets.start);
  const greeted = await passGreeting(page);
  s = await arrive(page, 'Lobby');
  const lobby = s.lobby!;
  // The one who greeted (a roster member drawn at random) stands in the lobby.
  expect(['taeho', 'ijun']).toContain(greeted!.char);
  expect(lobby.featured).toMatchObject({ id: greeted!.char, name: { taeho: '강태호', ijun: '백이준' }[greeted!.char], affection: 0 });
  // 「첫 출동」 (n10) and 「첫 과열」 (n11) stand around the first hunt; 무진's story (n7), his rampage
  // hunt (n8) and his join (n9) come after 태호 케어, then 「불가마」 (n12), the 찜질방 hunt (n13),
  // 「김 서린 휴게실」 (n14), 「구장의 주인」 (n15), the 야구장 hunt (n16) and 「결산」 (n17). No minigame
  // row (spec 2026-12-26-chapter-advance-design §1, §2). Last, after 태호's bond scenes, the 전담 의뢰
  // (n18-n20, 통합 14), each shut until its companion's 2단계 is seen; 무진's (n20) is not listed
  // before he joins, as its row would name him.
  expect(lobby.nodes.map(n => [n.id, n.type, n.state])).toEqual([
    ['n1', 'scene', 'open'], ['n10', 'scene', 'locked'], ['n2', 'run', 'locked'], ['n11', 'scene', 'locked'], ['n3', 'interact', 'locked'],
    ['n7', 'scene', 'locked'], ['n8', 'run', 'locked'], ['n9', 'scene', 'locked'],
    ['n12', 'scene', 'locked'], ['n13', 'run', 'locked'], ['n14', 'scene', 'locked'], ['n15', 'scene', 'locked'], ['n16', 'run', 'locked'], ['n17', 'scene', 'locked'],
    ['n5', 'scene', 'locked'], ['n6', 'scene', 'locked'], ['n18', 'run', 'locked'], ['n19', 'run', 'locked'],
  ]);
  expect(lobby.nodes.find(n => n.id === 'n2')!.missing).toEqual(['이야기: 제1장 1화 「발령」 열람']);
  for (const k of ['party', 'gallery', 'story', 'care', 'sortie'] as const) expect(lobby.buttons[k], k).toBeDefined();
  expect(lobby.buttons.gallery.enabled).toBe(true);
  expect(lobby.buttons.gallery.isNew).toBe(false);
  expectMenuPlate(lobby.buttons.menu, lobby.wallet);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-lobby.png` });

  // 이야기 opens the chapter's node list over the lobby.
  await tap(page, lobby.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  await page.waitForTimeout(400);
  // The popup keeps 32 clear of the screen's top edge (nine full rows used to fill the height; more
  // under the counts are paged at the shorter row height, see the chapter 1 checks below). Its
  // close button starts 15 below the panel's top; measured while the panel slides in from 24 below,
  // it reads lower, which with full rows was still only 43.
  expect((await state(page)).bounds!.find(r => r.name === 'button:chapter-close')!.rect.y).toBeGreaterThanOrEqual(32 + 15);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/t12-lobby-chapter.png` });
  expect(errors).toEqual([]);
});

test('@flow the lobby keeps everything inside the safe area on a 20:9 screen', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby', 2400, 1080);
  const s = await arrive(page, 'Lobby');
  expect(s.view.w).toBe(2400);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-lobby-2400x1080.png` });
  expect(errors).toEqual([]);
});

test('@flow care follows the chapter care node: in the care room 태호\'s actions wait on the hunt, the quest shown', async ({ page }) => {
  // R25: ch1's interact node n3 (태호 케어) waits on 퀘스트: 머슬팩토리 토벌 완료, so his care actions do too.
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === 'n3')).toMatchObject({ type: 'interact', ref: 'taeho', state: 'locked' });
  const care = s.lobby!.buttons.care;
  expect(care.enabled).toBe(true);
  expect(care.caption).toBe(`케어 기회 ${config.careMax.value} / ${config.careMax.value}`);
  await tap(page, care.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('taeho');
  for (const id of Object.keys(CARE)) {
    expect(s.care!.actions[id], id).toMatchObject({ enabled: false, visible: true, caption: '퀘스트: 머슬팩토리 토벌 완료' });
  }
  await tap(page, s.care!.actions.talk.rect);
  await page.waitForTimeout(300);
  s = await state(page);
  expect(s.care!.answer).toBeNull();
  expect(s.progress?.affection.taeho).toBe(0);
  expect(s.progress?.careLeft).toBe(config.careMax.value);
  expect(errors).toEqual([]);
});

test('@flow care is always there for a member the chapter has no care node for', async ({ page }) => {
  await seed(page, seedSave({ party: ['ijun'] }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.featured.id).toBe('ijun');
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe('ijun');
  expect(s.care!.actions.talk.enabled).toBe(true);
  s = await careAction(page, 'talk');
  expect(s.progress?.affection.ijun).toBe(CARE.talk.affection);
  expect(s.progress?.careLeft).toBe(config.careMax.value - 1);
  expect(errors).toEqual([]);
});

test('@flow once the hunt is done each care action spends a chance and moves affection; talk, meal and rest leave 히트 as it was, and it persists after a reload', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro'], fatigue: { taeho: 40 } }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.nodes.find(n => n.id === 'n3')!.state).toBe('open');
  expect(s.lobby!.fatigue).toBe(40);
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  const before = s.care!.members.find(m => m.id === 'taeho')!;
  expect(before).toMatchObject({ fatigue: 40, overheated: false, affection: 0 });
  expect(s.care!.heatState).toBe('안정');
  // the captions name the affection, and 히트 only for the action that moves it (함께 훈련)
  expect(s.care!.actions.talk.caption).toBe(`고민을 들어 준다  ·  호감도 +${CARE.talk.affection}`);
  expect(s.care!.actions.train.caption).toBe(`훈련을 같이 뛴다  ·  호감도 +${CARE.train.affection}  히트 +${CARE.train.fatigue}`);
  s = await careAction(page, 'talk');
  s = await careAction(page, 'meal');
  s = await careAction(page, 'rest');
  const affection = CARE.talk.affection + CARE.meal.affection + CARE.rest.affection;
  // 히트 stays: food, rest and talk never calm it (2026-12-26 world rules)
  const fatigue = 40;
  expect(s.care!.members.find(m => m.id === 'taeho')).toMatchObject({ affection, fatigue });
  expect(s.care!.careLeft).toBe(0);
  expect(s.care!.note).toContain('케어 기회를 다 썼습니다');
  for (const id of Object.keys(CARE)) expect(s.care!.actions[id].enabled, id).toBe(false);
  await page.screenshot({ path: `${EVIDENCE}/care-room.png` });

  // Reload until the new page shows it: a reload in the very next moment can still read the old
  // save (the game writes nothing at boot, so a stale load does no harm and a later one is fresh).
  await expect.poll(async () => {
    await page.reload();
    return (await arrive(page, 'Lobby')).progress!.affection.taeho;
  }, { timeout: 20_000 }).toBe(affection);
  s = await state(page);
  expect(s.progress).toMatchObject({ careLeft: 0, fatigue: { taeho: fatigue } });
  expect(s.lobby!.buttons.care.caption).toBe(`케어 기회 0 / ${config.careMax.value}`);
  expect(errors).toEqual([]);
});

test('@flow a fresh save shows taeho_adult_1 locked with its missing conditions', async ({ page }) => {
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  const e = s.gallery!.entries.find(x => x.id === 'taeho_adult_1')!;
  expect(e.state).toBe('locked');
  expect(e.missing).toEqual(['퀘스트: 머슬팩토리 토벌 완료', '이야기: 제1장 3화 「첫 과열」 열람']);
  expect(s.gallery!.unlocked).toBe(0);
  expectMenuPlate(s.gallery!.targets.menu, s.gallery!.targets.wallet);
  expectInsideSafe(s);

  await tap(page, s.gallery!.targets.back);
  await arrive(page, 'Lobby');
  expect(errors).toEqual([]);
});

test('@flow a save with the hunt done and 「첫 과열」 seen shows taeho_adult_1 as NEW', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro', 'ch1_amp', 'ch1_firstheat'], currency: 12480 }));
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.buttons.gallery.isNew).toBe(true);
  await tap(page, s.lobby!.buttons.gallery.rect);
  s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.map(x => [x.id, x.state])).toEqual([
    ['taeho_adult_1', 'new'], ['taeho_adult_2', 'locked'], ['taeho_adult_3', 'locked'],
    ['ijun_adult_1', 'locked'], ['ijun_adult_2', 'locked'], ['ijun_adult_3', 'locked'],
  ]);
  expect(s.gallery!.entries[0].missing).toEqual([]);
  expect(s.gallery!.unlocked).toBe(1);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/t12-gallery.png` });
  expect(errors).toEqual([]);
});

test('@flow a save that has seen taeho_adult_1 shows it as seen', async ({ page }) => {
  await seed(page, seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro', 'ch1_amp', 'ch1_firstheat', 'taeho_adult_1'], affection: { taeho: 10 } }));
  const errors = await open(page, 'scene=Gallery');
  const s = await arrive(page, 'Gallery');
  expect(s.gallery!.entries.find(x => x.id === 'taeho_adult_1')!.state).toBe('seen');
  expect(s.gallery!.entries.find(x => x.id === 'taeho_adult_2')!.missing).toEqual([
    '퀘스트: 재개발 구역 토벌 완료', '강태호 공격력 25 이상 (현재 14)', '강태호 호감도 30 이상 (현재 10)',
  ]);
  await page.screenshot({ path: `${EVIDENCE}/t12-gallery-seen.png` });
  expect(errors).toEqual([]);
});

/**
 * A test-only pack (seedPack) with enough gallery cards to scroll: twelve unlocked scenes for the
 * first character after the base pack's two of his. Plain dummy text; nothing of it is in data/.
 */
const SCROLL_SCENES = Array.from({ length: 12 }, (_, i) => `test_gallery_${i + 1}`);
const scrollPack = {
  id: 'test_gallery', version: '0.1.7',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: Object.fromEntries(SCROLL_SCENES.map((id, i) => [id, { id, kind: 'adult', char: 'taeho', stage: 10 + i, requires: [], script: id, onComplete: {} }])),
  scripts: Object.fromEntries(SCROLL_SCENES.map(id => [id, [{ text: `[갤러리 시험 ${id}]`, end: true }]])),
};
/** docs/ui/ui-direction.md §3.12: the grid shows from the cover under the tabs down to y 1040. */
const GRID = { top: 216 - theme.space[5], bottom: 1040 };

test('@flow the gallery takes no card tap under its covers and does not scroll under the condition popup', async ({ page }) => {
  await seedPack(page, scrollPack);
  await seed(page, seedSave());
  const errors = await open(page, 'scene=Gallery');
  let g = (await arrive(page, 'Gallery')).gallery!;
  expect(g.total).toBe(cardsOf(startRoster) + SCROLL_SCENES.length);
  expect(g).toMatchObject({ scroll: 0, modal: null });
  expect(g.scrollMax).toBeGreaterThan(0);
  const quiet = async (): Promise<void> => {
    await page.waitForTimeout(600);
    const s = await state(page);
    expect(s.scene).toBe('Gallery');
    expect(s.gallery).toMatchObject({ ready: true, modal: null });
  };

  // A third-row card (unlocked: a tap would play it) runs under the bottom band: its covered part takes no tap.
  const low = g.targets.cards[g.entries[8].id];
  expect(g.entries[8].state).toBe('new');
  expect(low.y + low.h).toBeGreaterThan(GRID.bottom + 20);
  await tap(page, { x: low.x, y: GRID.bottom + 4, w: low.w, h: 20 });
  await quiet();

  // Scrolled down, the first card (locked: a tap would list its conditions) is under the header.
  const mid = await pagePoint(page, { x: 72, y: GRID.top, w: 1776, h: GRID.bottom - GRID.top });
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await state(page)).gallery!.scroll).toBeGreaterThan(150);
  g = (await state(page)).gallery!;
  const first = g.targets.cards[g.entries[0].id];
  expect(g.entries[0].state).toBe('locked');
  const under = { x: first.x, y: 96, w: first.w, h: 8 }; // between the top band's plates and the tabs
  expect(under.y).toBeGreaterThan(first.y);
  expect(under.y + under.h).toBeLessThan(GRID.top);
  await tap(page, under);
  await quiet();

  // Back at the top: the popup opens on the first card, and neither the wheel nor a drag scrolls the grid under it.
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, -1000);
  await expect.poll(async () => (await state(page)).gallery!.scroll).toBe(0);
  await tap(page, (await state(page)).gallery!.targets.cards[g.entries[0].id]);
  await expect.poll(async () => (await state(page)).gallery!.modal).toBe('conditions');
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(300);
  expect((await state(page)).gallery!.scroll).toBe(0);
  await page.mouse.move(mid.x, mid.y + 200);
  await page.mouse.down();
  await page.mouse.move(mid.x, mid.y - 100, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect((await state(page)).gallery!.scroll).toBe(0);
  expect(errors).toEqual([]);
});

/**
 * A non-explicit test picture: a `w` x `h` RGB PNG of a soft two-way colour gradient, made here so
 * nothing of it is in assets/ (it stands in for a scene's thumbnail).
 */
function gradientPng(w: number, h: number): Buffer {
  const stride = w * 3 + 1, raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * stride + 1 + x * 3;
      raw[o] = Math.round(60 + (180 * x) / w);
      raw[o + 1] = Math.round(70 + (110 * y) / h);
      raw[o + 2] = Math.round(200 - (120 * x) / w);
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A one-line teaser for 태호's second 결속 장면 (its script id is the scene's). Plain dummy text. */
const TEASER = '[예고 시험] 다음 만남을 기다려 주세요';
/** A test-only pack (seedPack) that brings nothing but that teaser. */
const teaserPack = {
  id: 'test_teaser', version: '0.1.8',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [], scenes: {}, scripts: {},
  scriptTeasers: { taeho_adult_2: TEASER },
};
/** 태호's first scene seen, so his second is locked (three conditions missing, one met). */
const teaseSave = (): string => seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: ['ch1_intro', 'ch1_amp', 'ch1_firstheat', 'taeho_adult_1'], affection: { taeho: 10 } });
/** The test thumbnail of 태호's second scene, as a pack's picture. */
const teaseArt = (): Record<string, { data: Buffer }> => ({ 'thumb_taeho_adult_2.png': { data: gradientPng(160, 90) } });
/** Waits until the gallery shows `tab` with its cards dealt in. */
async function onTab(page: Page, tab: string): Promise<void> {
  await tap(page, (await state(page)).gallery!.targets.tabs[tab]);
  await expect.poll(async () => {
    const g = (await state(page)).gallery!;
    return g.filter === tab && g.ready;
  }).toBe(true);
  await page.waitForTimeout(400); // the cards have dealt in
}
/** Opens the gallery's menu and turns 잠긴 장면 예고 off, after checking it was on; resolves once it is stored. */
async function previewOff(page: Page): Promise<void> {
  await tap(page, (await state(page)).gallery!.targets.menu.rect);
  await expect.poll(async () => (await state(page)).gallery!.modal).toBe('menu');
  await settle(page);
  const m = (await state(page)).gallery!.gameMenu!;
  // The gallery's menu has no screen action: 데이터 초기화 takes its slot, right under 도움말.
  expect(m.action).toBeUndefined();
  expect(m.reset.rect.x).toBe(m.help.rect.x);
  expect(m.reset.rect.y).toBeGreaterThan(m.help.rect.y + m.help.rect.h);
  expect(m['lockedPreview-on'].selected).toBe(true);
  expect(m['lockedPreview-off'].selected).toBe(false);
  await tap(page, m['lockedPreview-off'].rect);
  await expect.poll(async () => (await state(page)).gallery!.gameMenu!['lockedPreview-off'].selected).toBe(true);
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('funch.settings') ?? '{}').lockedPreview)).toBe('off');
}

test('@flow 회상 teases a locked scene with its soft thumbnail and teaser, and 잠긴 장면 예고 off in its menu hides them at once', async ({ page }) => {
  // Arrange: the pack brings the teaser and a thumbnail for 태호's locked second scene.
  await seedPack(page, teaserPack, teaseArt());
  await seed(page, teaseSave());
  const errors = await open(page, 'scene=Gallery');
  await arrive(page, 'Gallery');
  await onTab(page, 'taeho');
  let s = await state(page);
  let g = s.gallery!;

  // Assert: the locked card softens the thumbnail (baked once into its own texture) and quotes the teaser;
  // under it only the first missing condition; the open card teases nothing.
  const id = 'taeho_adult_2', missing = ['퀘스트: 재개발 구역 토벌 완료', '강태호 공격력 25 이상 (현재 14)', '강태호 호감도 30 이상 (현재 10)'];
  expect(g.entries.find(e => e.id === id)).toMatchObject({ state: 'locked', preview: 'thumb', teaser: TEASER, missing });
  expect(g.entries.find(e => e.id === 'taeho_adult_1')).toMatchObject({ state: 'seen', preview: 'none', teaser: null });
  // 이준's locked cards have no thumbnail and no teaser: his face when the build carries it, else the hatch.
  const ijunFace = artOr('ijun_bust_neutral', 'ijun_default_neutral', 'ijun_battle_neutral') ? 'face' : 'none';
  expect(g.entries.find(e => e.id === 'ijun_adult_1')).toMatchObject({ state: 'locked', preview: ijunFace, teaser: null });
  expect(await page.evaluate(() => window.__phaserGame!.textures.exists('thumb_taeho_adult_2~soft-408x230'))).toBe(true);
  const card = g.targets.cards[id];
  const inCard = (st: State, test: (name: string) => boolean): Rect[] => st.bounds!.filter(b => test(b.name)).map(b => b.rect)
    .filter(r => r.x >= card.x - 0.5 && r.x + r.w <= card.x + card.w + 0.5 && r.y >= card.y - 0.5 && r.y + r.h <= card.y + card.h + 0.5);
  const quoted = inCard(s, n => n.startsWith('text:“'));
  expect(quoted).toHaveLength(1);
  expect(quoted[0].y + quoted[0].h).toBeLessThanOrEqual(card.y + 230); // inside the picture area, above the title
  expect(inCard(s, n => n === 'text:LOCKED · 조건 4')).toHaveLength(1);
  expect(inCard(s, n => n === `text:${missing[0].slice(0, 16)}`)).toHaveLength(1);
  expect(inCard(s, n => n === `text:${missing[1].slice(0, 16)}`)).toHaveLength(0);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/gallery-locked-preview.png` });

  // Act: the gallery's own menu turns 잠긴 장면 예고 off.
  await previewOff(page);

  // Assert: the cards are drawn again at once on the same tab, teasing nothing: the plain locked card.
  g = (await state(page)).gallery!;
  expect(g.entries.find(e => e.id === id)).toMatchObject({ state: 'locked', preview: 'none', teaser: null });
  expect(g.entries.find(e => e.id === 'ijun_adult_1')).toMatchObject({ preview: 'none', teaser: null });
  expect(g).toMatchObject({ filter: 'taeho', ready: true, modal: 'menu' });
  expectInsideSafe(await state(page));
  await tap(page, g.gameMenu!.close.rect);
  await expect.poll(async () => (await state(page)).gallery!.modal).toBeNull();
  await page.waitForTimeout(300); // the menu has faded out
  s = await state(page);
  expect(inCard(s, n => n.startsWith('text:“'))).toHaveLength(0);
  expect(inCard(s, n => n === `text:${missing[0].slice(0, 16)}`)).toHaveLength(1);
  expect(inCard(s, n => n === 'text:외 3개 — 눌러서 보기')).toHaveLength(1);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/gallery-locked-preview-off.png` });

  // The setting holds after a reload.
  await page.reload();
  g = (await arrive(page, 'Gallery')).gallery!;
  expect(g.entries.find(e => e.id === id)).toMatchObject({ preview: 'none', teaser: null });
  await tap(page, g.targets.menu.rect);
  await expect.poll(async () => (await state(page)).gallery!.modal).toBe('menu');
  await settle(page);
  expect((await state(page)).gallery!.gameMenu!['lockedPreview-off'].selected).toBe(true);
  expect(errors).toEqual([]);
});

test('@flow turning 잠긴 장면 예고 off in the gallery keeps the grid where it was scrolled', async ({ page }) => {
  // Arrange: enough cards to scroll (scrollPack) with the teaser and thumbnail too, scrolled down a little.
  await seedPack(page, { ...scrollPack, version: '0.1.9', scriptTeasers: teaserPack.scriptTeasers }, teaseArt());
  await seed(page, teaseSave());
  const errors = await open(page, 'scene=Gallery');
  await arrive(page, 'Gallery');
  await onTab(page, 'taeho');
  expect((await state(page)).gallery!.entries.find(e => e.id === 'taeho_adult_2')).toMatchObject({ preview: 'thumb', teaser: TEASER });
  const mid = await pagePoint(page, { x: 72, y: GRID.top, w: 1776, h: GRID.bottom - GRID.top });
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, 200);
  await expect.poll(async () => (await state(page)).gallery!.scroll).toBeGreaterThan(100);
  const scroll = (await state(page)).gallery!.scroll;

  // Act
  await previewOff(page);

  // Assert: drawn again without the tease, on the same tab and scroll.
  const g = (await state(page)).gallery!;
  expect(g.entries.find(e => e.id === 'taeho_adult_2')).toMatchObject({ preview: 'none', teaser: null });
  expect(g).toMatchObject({ filter: 'taeho', scroll, ready: true });
  expect(errors).toEqual([]);
});

// Chapter 1 with its bridge scenes (「첫 출동」 before the first hunt, 「첫 과열」 after it) and
// 이준's bond scenes. The screenshots here are for a person to look at: a 960x540 page at
// deviceScaleFactor 2 holds the game's own 1920x1080 frame pixel for pixel.
test.describe('@flow chapter 1 with the bridge scenes', () => {
  test.use({ deviceScaleFactor: 2 });

  test('the chapter list pages its rows (eighteen of nineteen before 무진 joins), with the stories numbered in order', async ({ page }) => {
    // Arrange: the first hunt won and 「첫 출동」 seen, 「첫 과열」 not yet (also an older save that won it before the bridges).
    await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro', 'ch1_amp'], questsDone: ['q_ch1_hunt1'] }));
    const errors = await open(page, 'scene=Lobby', 960, 540);
    let s = await arrive(page, 'Lobby');
    const nodes = s.lobby!.nodes;
    // 무진's 전담 의뢰 (n20) waits for his join: its row would name him before the story does.
    expect(chapters.ch1.nodes).toHaveLength(19);
    expect(nodes.map(n => n.id)).toEqual(chapters.ch1.nodes.map(n => n.id).filter(id => id !== 'n20'));
    // The story numbers follow the list: the two bridges are 2화 and 3화, 무진's stories after them, the end of the chapter last.
    expect(nodes.filter(n => n.type === 'scene' && n.kind === '이야기').map(n => [n.id, n.title])).toEqual([
      ['n1', '제1장 1화 「발령」'], ['n10', '제1장 2화 「첫 출동」'], ['n11', '제1장 3화 「첫 과열」'],
      ['n7', '제1장 4화 「수상한 지원자」'], ['n9', '제1장 5화 「늑대의 체온」'],
      ['n12', '제1장 6화 「불가마」'], ['n14', '제1장 7화 「김 서린 휴게실」'], ['n15', '제1장 8화 「구장의 주인」'], ['n17', '제1장 9화 「결산」'],
    ]);
    expect(nodes.map(n => [n.id, n.state])).toEqual([
      ['n1', 'done'], ['n10', 'done'], ['n2', 'done'], ['n11', 'open'], ['n3', 'open'], ['n7', 'locked'],
      ['n8', 'locked'], ['n9', 'locked'], ['n12', 'locked'], ['n13', 'locked'], ['n14', 'locked'], ['n15', 'locked'],
      ['n16', 'locked'], ['n17', 'locked'], ['n5', 'locked'], ['n6', 'locked'], ['n18', 'locked'], ['n19', 'locked'],
    ]);
    // 무진's story and 태호's first scene wait on 「첫 과열」.
    expect(nodes.find(n => n.id === 'n7')!.missing).toEqual(['이야기: 제1장 3화 「첫 과열」 열람']);
    expect(nodes.find(n => n.id === 'n5')!.missing).toEqual(['이야기: 제1장 3화 「첫 과열」 열람']);

    // Act: 이야기 opens the list.
    await tap(page, s.lobby!.buttons.story.rect);
    await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
    await page.waitForTimeout(600); // the panel has slid in
    s = await state(page);

    // Assert: one chapter, so no tabs; the rows page from the first, the next step (「첫 과열」) in view.
    const list = s.lobby!.chapterList!;
    expect(list).toMatchObject({ tabs: {}, empty: null, scroll: { first: 0, total: nodes.length } });
    const fit = list.scroll.fit;
    expect(fit).toBeLessThan(nodes.length);
    expect(list.bar).not.toBeNull();
    // A row number and a title for each row in view, in order, every one above the screen's bottom
    // edge; the rows after them are not drawn. The row numbers are the two-digit texts in the list's
    // left column, where 01 stands.
    const named = (st: Screens, name: string): Rect[] => st.bounds!.filter(b => b.name === name).map(b => b.rect);
    const left = named(s, 'text:01')[0].x;
    const numbers = (st: Screens): string[] => st.bounds!.filter(b => /^text:\d\d$/.test(b.name) && Math.abs(b.rect.x - left) < 2).map(b => b.name);
    const rowsOf = (st: Screens, first: number): void => {
      const shown = nodes.slice(first, first + fit);
      expect(numbers(st)).toEqual(shown.map((_, i) => `text:${String(first + i + 1).padStart(2, '0')}`));
      const rows = shown.map((_, i) => named(st, `text:${String(first + i + 1).padStart(2, '0')}`)[0]);
      for (let i = 1; i < rows.length; i++) expect(rows[i].y, `row ${first + i + 1} below row ${first + i}`).toBeGreaterThan(rows[i - 1].y + rows[i - 1].h);
      expect(rows[rows.length - 1].y + rows[rows.length - 1].h).toBeLessThanOrEqual(1080);
      shown.forEach((n, i) => {
        const title = named(st, `text:${n.title.slice(0, 16)}`).find(r => Math.abs(r.y + r.h / 2 - (rows[i].y + rows[i].h / 2)) < 40);
        expect(title, `${n.id} title on its row`).toBeDefined();
      });
      expect(Object.keys(st.lobby!.nodeActions).every(id => shown.some(n => n.id === id))).toBe(true);
      for (const [id, b] of Object.entries(st.lobby!.nodeActions)) expect(b.rect.y + b.rect.h, `${id} button`).toBeLessThanOrEqual(1080);
    };
    rowsOf(s, 0);
    expect(s.lobby!.nodeActions.n11).toMatchObject({ enabled: true });
    expectInsideSafe(s);
    await page.screenshot({ path: `${EVIDENCE}/chapter-list-paged.png` });

    // Act: the wheel over the rows pages to the end.
    const at = await pagePoint(page, { x: 960, y: list.bar!.y + list.bar!.h / 2, w: 1, h: 1 });
    await page.mouse.move(at.x, at.y);
    for (let i = 0; i < nodes.length; i++) await page.mouse.wheel(0, 120);
    const last = nodes.length - fit;
    await expect.poll(async () => (await state(page)).lobby?.chapterList?.scroll.first).toBe(last);
    await page.waitForTimeout(200);
    s = await state(page);

    // Assert: the last rows, numbered on from the first page, inside the safe area.
    rowsOf(s, last);
    expectInsideSafe(s);
    expect(errors).toEqual([]);
  });

  test('the gallery\'s 백이준 tab shows his three locked cards with their conditions; 회상 counts only members who have joined', async ({ page }) => {
    // Arrange: a new game after 발령 (태호 and 이준 on the roster, 무진 still to join).
    await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro'] }));
    const errors = await open(page, 'scene=Lobby', 960, 540);
    let s = await arrive(page, 'Lobby');
    expect(s.progress!.roster).toEqual(startRoster);
    expect(s.lobby!.buttons.gallery).toMatchObject({ fresh: 0, total: cardsOf(startRoster) });
    expect(cardsOf(startRoster)).toBe(6);

    // The member tabs (the 이벤트 tab, there once some 이벤트 장면 is of no one, is left out) and the
    // 결속 cards shown (episode cards are left out): what this test is about.
    const memberTabs = (v: NonNullable<Screens['gallery']>): string[] => Object.keys(v.targets.tabs).filter(id => id !== 'events');
    const bondCards = (v: NonNullable<Screens['gallery']>): string[] => Object.keys(v.targets.cards).filter(id => v.entries.some(e => e.id === id));

    // Act: 회상, then the 백이준 tab.
    await tap(page, s.lobby!.buttons.gallery.rect);
    s = await arrive(page, 'Gallery');
    expect(memberTabs(s.gallery!)).toEqual(['all', ...startRoster]);
    expect(s.gallery!.total).toBe(cardsOf(startRoster));
    await tap(page, s.gallery!.targets.tabs.ijun);
    await expect.poll(async () => {
      const g = (await state(page)).gallery!;
      return g.filter === 'ijun' && g.ready;
    }).toBe(true);
    await page.waitForTimeout(400); // the cards have dealt in
    s = await state(page);

    // Assert: his three scenes, locked, each card with its condition count and the first missing condition.
    const g = s.gallery!;
    expect(bondCards(g)).toEqual(['ijun_adult_1', 'ijun_adult_2', 'ijun_adult_3']);
    expect(g.entries.filter(e => e.char === 'ijun').map(e => [e.id, e.title, e.state, e.missing])).toEqual([
      ['ijun_adult_1', '백이준 · 1단계', 'locked', ['이야기: 제1장 3화 「첫 과열」 열람', '백이준 공격력 23 이상 (현재 21)', '백이준 호감도 6 이상 (현재 0)']],
      ['ijun_adult_2', '백이준 · 2단계', 'locked', ['결속 장면: 백이준 · 1단계 열람', '이야기: 제1장 5화 「늑대의 체온」 열람', '백이준 속도 16 이상 (현재 14)', '백이준 호감도 30 이상 (현재 0)']],
      // 통합 14: his 3단계 waits on his 2단계, his 전담 의뢰 and the story after it
      ['ijun_adult_3', '백이준 · 3단계', 'locked', ['결속 장면: 백이준 · 2단계 열람', '퀘스트: 닫힌 체육관 의뢰 완료', '이야기: 아무도 안 다친 밤 열람']],
    ]);
    const inCard = (id: string, text: string): boolean => {
      const c = g.targets.cards[id];
      return s.bounds!.some(b => b.name === `text:${text.slice(0, 16)}` && b.rect.x >= c.x && b.rect.x + b.rect.w <= c.x + c.w + 0.5 && b.rect.y >= c.y && b.rect.y + b.rect.h <= c.y + c.h + 0.5);
    };
    for (const [id, lines] of [
      ['ijun_adult_1', ['LOCKED · 조건 3', '이야기: 제1장 3화 「첫 과열」 열람', '외 2개 — 눌러서 보기']],
      ['ijun_adult_2', ['LOCKED · 조건 4', '결속 장면: 백이준 · 1단계 열람', '외 3개 — 눌러서 보기']],
      ['ijun_adult_3', ['LOCKED · 조건 3', '결속 장면: 백이준 · 2단계 열람', '외 2개 — 눌러서 보기']],
    ] as const) for (const line of lines) expect(inCard(id, line), `${id}: ${line}`).toBe(true);
    expectInsideSafe(s);
    await page.screenshot({ path: `${EVIDENCE}/gallery-ijun-tab.png` });

    // Once 무진 has joined (join_mujin), the tile and the gallery count his cards too.
    await seed(page, seedSave({
      seenScenes: ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin', 'ch1_mujin_join'],
      questsDone: ['q_ch1_hunt1', 'q_ch1_mujin'], flags: ['join_mujin'],
    }));
    await open(page, 'scene=Lobby', 960, 540);
    s = await arrive(page, 'Lobby');
    const joined = [...startRoster, 'mujin'];
    expect(s.progress!.roster).toEqual(joined);
    expect(cardsOf(joined)).toBe(9);
    expect(s.lobby!.buttons.gallery.total).toBe(cardsOf(joined));
    await tap(page, s.lobby!.buttons.gallery.rect);
    s = await arrive(page, 'Gallery');
    expect(memberTabs(s.gallery!)).toEqual(['all', ...joined]);
    expect(s.gallery!.total).toBe(cardsOf(joined));
    expect(errors).toEqual([]);
  });
});
