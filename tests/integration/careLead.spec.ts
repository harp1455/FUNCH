// Playwright @care-lead (통합 할 일 7, spec docs/superpowers/specs/2026-12-26-chapter-advance-design.md
// §5, critique 55): after 「첫 과열」 태호 calls the player to the care room. While this device has
// not seen the care guide and guides are on, the lobby stands 태호 as its 대표 for now (the kept 대표
// setting unchanged), his speech panel holds a line of guide_lobby_care, the primary is 케어 and the
// 케어 tile wears a dot; the care room's first visit shows the battle's guide card with a line of
// guide_care and the rule line (core/careLead.ts careCardRule from data/care_actions.json), lighting
// the actions and 과열 진정; closing it stores the care guide as seen, and from then on the lobby and
// the care room are as before. Before 「첫 과열」 the care room neither teaches nor stores it. The call
// hides under the story list, a tap on 태호 says another of its lines, and the 케어 tile opens the room
// on 태호 whoever stands. With guides off (every other spec) none of it shows. Real time.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { careCardRule, careRuleLine, type CareRuleAction } from '../../src/core/careLead';
import { withSubject } from '../../src/core/text';
import { EVIDENCE, arrive as arriveAt, expectInsideSafe, open, seed, seedSave, state as stateOf, tap, type Rect } from './game';
import { mdScript } from './mdScripts';
import { settle } from './play';
import type { Screen, Screens } from './screens';

const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;
const config = read<{ careLead: { char: string }; overheatAt: { value: number } }>('data/config.json');
const characters = read<Record<string, { name: string }>>('data/base/characters.json');
const careActions = read<{ actions: (CareRuleAction & { id: string })[] }>('data/care_actions.json').actions;

/** The companion who calls (config careLead: 태호) and the one the player keeps as 대표 instead. */
const LEAD = config.careLead.char;
const REP = 'ijun';
const PARTY = ['taeho', 'ijun'];
/** A save just after 「첫 과열」, the first hunt's closing story (config careLead's condition). */
const PAST_FIRSTHEAT = ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat'];
const afterFirstHeat = (): string => seedSave({ seenScenes: PAST_FIRSTHEAT, questsDone: ['q_ch1_hunt1'], party: PARTY });
/** Every battle guide's id (src/core/battleGuide.ts GUIDES) and the care guide's. */
const BATTLE_GUIDES = ['weak', 'rally', 'ult', 'heat', 'block', 'auto'];
const CARE = 'care';
/** The rule line's last sentence (careLead.ts CALM_SENTENCE). */
const CALM = '과열되면 「과열 진정」으로 풀어 준다.';
/** A spot in the care room that takes no tap: the standing, between the roster and the status column. */
const ROOM_SPOT: Rect = { x: 820, y: 640, w: 40, h: 40 };

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** A pool's lines as the game shows them: the player's name in place of {{user}}. */
const shown = (id: string, name = '한결'): string[] => mdScript(id).map(l => l.text.replaceAll('{{user}}', name));
/** Writes the player's settings before the game first loads (after seed(), on the game's origin). */
const seedSettings = (page: Page, settings: Record<string, unknown>): Promise<void> =>
  page.evaluate(s => localStorage.setItem('funch.settings', s), JSON.stringify(settings));
/** The seen guides as the game stored them (localStorage funch.guides.seen). */
const stored = (page: Page): Promise<string[]> => page.evaluate(() => JSON.parse(localStorage.getItem('funch.guides.seen') ?? '[]') as string[]);
/** The stored settings' lobbyRep. */
const storedRep = (page: Page): Promise<unknown> => page.evaluate(() => (JSON.parse(localStorage.getItem('funch.settings') ?? '{}') as { lobbyRep?: unknown }).lobbyRep);
const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** The bound of the speech panel's text for line `talk` (a held call that wraps has a line break after its first sentence). */
const talkBound = (s: Screens, talk: string): Rect =>
  s.bounds!.find(b => b.name.startsWith('text:') && b.name.length > 12 && talk.startsWith(b.name.slice(5).replaceAll('\n', ' ')))!.rect;
/** Taps an inert spot of the care room until the guide card is gone (a tap within its skip guard is not for it). */
const closeGuide = async (page: Page): Promise<void> => {
  await expect.poll(async () => { await tap(page, ROOM_SPOT); return (await state(page)).care!.guide; }).toBeNull();
};

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@care-lead after 「첫 과열」 태호 calls from the lobby, the care room teaches once, then both are as before', async ({ page }) => {
  // Arrange: the player keeps 백이준 as 대표.
  await seed(page, afterFirstHeat());
  await seedSettings(page, { lobbyRep: REP });
  const errors = await open(page, 'scene=Lobby', 1920, 1080, { guides: true });
  let s = await arrive(page, 'Lobby');

  // Assert: 태호 stands, calls with a line of guide_lobby_care that stays up; the primary is 케어 to him; a dot on 케어.
  await expect.poll(async () => (await state(page)).lobby?.talk ?? null).not.toBeNull();
  s = await state(page);
  const l = s.lobby!;
  expect(l.careLead).toBe(LEAD);
  expect(l.featured).toMatchObject({ id: LEAD, kept: false });
  expect(shown('guide_lobby_care')).toContain(l.talk);
  expect(l.talkHeld).toBe(true);
  expect(l.buttons.sortie).toMatchObject({
    label: '케어', sub: `${withSubject(characters[LEAD].name)} 부르고 있어요`, enabled: true, step: { kind: 'care', ref: LEAD, replay: false },
  });
  expect(l.buttons.care.dot).toBe(true);
  // The kept 대표 is not changed.
  expect(await storedRep(page)).toBe(REP);
  // The call stays up past the tap panel's few seconds, and its panel keeps clear of the tiles.
  await settle(page);
  s = await state(page);
  expect(s.lobby!.talk).toBe(l.talk);
  const said = talkBound(s, l.talk!);
  for (const k of ['party', 'gallery', 'story', 'care'] as const) expect(overlaps(said, s.lobby!.buttons[k].rect), k).toBe(false);
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/lobby-care-lead.png` });

  // Act: a tap on 태호 says another line of the call.
  await tap(page, s.lobby!.talkTarget);
  await expect.poll(async () => (await state(page)).lobby!.talk).not.toBe(l.talk);
  s = await state(page);
  expect(shown('guide_lobby_care')).toContain(s.lobby!.talk);
  expect(s.lobby!.talkHeld).toBe(true);

  // Act: the story list opens over the lobby, then closes.
  await tap(page, s.lobby!.buttons.story.rect);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);

  // Assert: the call does not show through the list's veil, and comes back once it is closed.
  s = await state(page);
  expect(s.lobby!.talkShown).toBe(false);
  expect(s.lobby!.talk).not.toBeNull();
  await tap(page, s.bounds!.find(b => b.name === 'button:chapter-close')!.rect);
  await expect.poll(async () => (await state(page)).lobby?.chapterList ?? null).toBeNull();
  await expect.poll(async () => (await state(page)).lobby!.talkShown).toBe(true);
  s = await state(page);

  // Act: the primary goes to the care room on 태호.
  await tap(page, s.lobby!.buttons.sortie.rect);
  s = await arrive(page, 'Care');
  expect(s.care!.selected).toBe(LEAD);

  // Assert: the guide card with a line of guide_care, said by 태호, and the rule line from the care actions.
  await expect.poll(async () => (await state(page)).care?.guide ?? null).not.toBeNull();
  s = await state(page);
  const g = s.care!.guide!;
  expect(g).toMatchObject({ title: '케어', speaker: LEAD, rule: careRuleLine(careActions) });
  expect(shown('guide_care')).toContain(g.line);
  // The shipped lines leave 「과열 진정」 to the rule line, and name no gauge (true before and after the heat change).
  expect(g.line).not.toMatch(/과열 진정|피로|히트/);
  expect(g.rule.endsWith(CALM)).toBe(true);
  // Lit: the care actions' column and 과열 진정, shown for the card's while (off: 태호 is not overheated).
  const actions = Object.values(s.care!.actions).map(a => a.rect);
  const column = g.lit.find(r => actions.every(a => a.x >= r.x && a.y >= r.y && a.x + a.w <= r.x + r.w && a.y + a.h <= r.y + r.h));
  expect(column, JSON.stringify(g.lit)).toBeDefined();
  expect(s.care!.calm).toMatchObject({ visible: true, enabled: false });
  const calm = s.care!.calm.rect;
  expect(g.lit.some(r => calm.x >= r.x && calm.y >= r.y && calm.x + calm.w <= r.x + r.w && calm.y + calm.h <= r.y + r.h)).toBe(true);
  // The card covers none of what it lights, and stays inside the safe area.
  for (const r of g.lit) expect(overlaps(g.rect, r)).toBe(false);
  await settle(page);
  expectInsideSafe(await state(page));
  await page.screenshot({ path: `${EVIDENCE}/care-guide-card.png` });

  // Act: a tap closes it.
  await closeGuide(page);

  // Assert: the care guide is stored; 과열 진정 is hidden again and the actions take taps.
  expect(await stored(page)).toEqual([CARE]);
  s = await state(page);
  expect(s.care!.calm.visible).toBe(false);
  expect(s.care!.actions.talk.enabled).toBe(true);

  // Act: back to the lobby.
  await tap(page, s.care!.back.rect);
  s = await arrive(page, 'Lobby');

  // Assert: as before: the kept 대표 stands, no call, no dot, the primary is the next story.
  expect(s.lobby!.careLead).toBeNull();
  expect(s.lobby!.featured).toMatchObject({ id: REP, kept: true });
  expect(s.lobby!.talk).toBeNull();
  expect(s.lobby!.buttons.care.dot).toBe(false);
  expect(s.lobby!.buttons.sortie.step).toMatchObject({ kind: 'scene', ref: 'ch1_mujin' });

  // Act: a new launch; then the care room.
  await page.reload();
  s = await arrive(page, 'Lobby');
  await settle(page);
  s = await state(page);
  expect(s.lobby!.careLead).toBeNull();
  expect(s.lobby!.talk).toBeNull();
  expect(s.lobby!.buttons.sortie.label).toBe('이야기');
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  await settle(page);

  // Assert: no card.
  expect((await state(page)).care!.guide).toBeNull();
  expect(errors).toEqual([]);
});

test('@care-lead with guides off nothing of the care lead shows, in the lobby or the care room', async ({ page }) => {
  // Arrange
  await seed(page, afterFirstHeat());
  await seedSettings(page, { lobbyRep: REP });
  const errors = await open(page, 'scene=Lobby');
  let s = await arrive(page, 'Lobby');
  await settle(page);
  s = await state(page);

  // Assert
  expect(s.lobby!.careLead).toBeNull();
  expect(s.lobby!.featured.id).toBe(REP);
  expect(s.lobby!.talk).toBeNull();
  expect(s.lobby!.buttons.care.dot).toBe(false);
  expect(s.lobby!.buttons.sortie).toMatchObject({ label: '이야기', step: { kind: 'scene', ref: 'ch1_mujin' } });

  // Act
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  await settle(page);

  // Assert
  s = await state(page);
  expect(s.care!.guide).toBeNull();
  expect(s.care!.calm.visible).toBe(false);
  expect(await stored(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('@care-lead before 「첫 과열」 neither the lobby calls nor the care room teaches, and nothing is stored', async ({ page }) => {
  // Arrange: just after 발령.
  await seed(page, seedSave({ seenScenes: ['prologue_world', 'ch1_intro'], party: PARTY }));
  const errors = await open(page, 'scene=Lobby', 1920, 1080, { guides: true });
  let s = await arrive(page, 'Lobby');
  await settle(page);
  s = await state(page);
  expect(s.lobby!.careLead).toBeNull();
  expect(s.lobby!.buttons.care.dot).toBe(false);
  expect(s.lobby!.buttons.sortie.step).toMatchObject({ kind: 'run' });

  // Act: the 케어 tile.
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');
  await settle(page);

  // Assert: no card, nothing stored, so the call still comes after 「첫 과열」.
  s = await state(page);
  expect(s.care!.guide).toBeNull();
  expect(s.care!.calm.visible).toBe(false);
  expect(await stored(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('@care-lead the 케어 tile opens the room on 태호 whoever stands; overheated, the card says only how to calm him; 안내 끄기 stores every guide', async ({ page }) => {
  // Arrange: just after 「첫 과열」, 태호 overheated.
  await seed(page, seedSave({ seenScenes: PAST_FIRSTHEAT, questsDone: ['q_ch1_hunt1'], party: PARTY, fatigue: { [LEAD]: config.overheatAt.value } }));
  const errors = await open(page, 'scene=Lobby', 1920, 1080, { guides: true });
  let s = await arrive(page, 'Lobby');
  await expect.poll(async () => (await state(page)).lobby?.careLead ?? null).toBe(LEAD);
  s = await state(page);
  expect(s.lobby!.buttons.sortie.step).toMatchObject({ kind: 'care', ref: LEAD });

  // Act: 백이준's chip brings him in; then the 케어 tile.
  await tap(page, s.lobby!.team.find(c => c.id === REP)!.rect);
  await expect.poll(async () => (await state(page)).lobby!.featured.id).toBe(REP);
  s = await state(page);
  expect(s.lobby!.careLead).toBe(LEAD);
  expect(s.lobby!.buttons.care.dot).toBe(true);
  await tap(page, s.lobby!.buttons.care.rect);
  s = await arrive(page, 'Care');

  // Assert: the room is on 태호, and the card's rule is the calm sentence alone (the actions are hidden); 과열 진정 is lit and takes taps.
  expect(s.care!.selected).toBe(LEAD);
  await expect.poll(async () => (await state(page)).care?.guide ?? null).not.toBeNull();
  s = await state(page);
  const g = s.care!.guide!;
  expect(g.rule).toBe(careCardRule(careActions, { overheated: true, said: g.line }));
  expect(g.rule).toBe(CALM);
  expect(s.care!.calm).toMatchObject({ visible: true, enabled: true });
  const calm = s.care!.calm.rect;
  expect(g.lit.some(r => calm.x >= r.x && calm.y >= r.y && calm.x + calm.w <= r.x + r.w && calm.y + calm.h <= r.y + r.h)).toBe(true);
  for (const r of g.lit) expect(overlaps(g.rect, r)).toBe(false);

  // Act: 안내 끄기.
  await expect.poll(async () => { await tap(page, g.off!); return (await state(page)).care!.guide; }).toBeNull();

  // Assert: every guide off on this device, the battle's and the care room's.
  expect([...await stored(page)].sort()).toEqual([...BATTLE_GUIDES, CARE].sort());
  expect(errors).toEqual([]);
});
