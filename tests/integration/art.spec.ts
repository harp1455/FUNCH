// Playwright: the bundled character art (assets/characters/, loaded at boot by src/ui/artLoad.ts)
// shows where each picture belongs (guide 02 §4) — the title's figure, the lobby's featured standing, the party
// screen's chip faces and slot standings, the run hub's and the battle's card portraits, the
// battle cards on the field and the result's standings — and a character with no picture keeps its
// placeholder. What each screen should show is read off the folder (game.ts shippedArt), so the
// checks hold with or without the pictures in the build. The cut-in's picture is checked in
// run.spec.ts, the story's standing is shot in story.spec.ts. A test-only pack (seedPack) gives a
// one-battle run the party loses; nothing of it is in data/.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive as arriveAt, artOr, expectInsideSafe, open, seed, seedPack, seedSave, tap } from './game';
import { autoToEnd } from './play';
import type { Screen, Screens } from './screens';

const config = JSON.parse(readFileSync(resolve('data/config.json'), 'utf8')) as Record<'partyMax', { value: number }>;
const MAX = config.partyMax.value;
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);

/** Two members with pictures and one (도윤, who joins later in the story) still without. */
const PARTY = ['taeho', 'ijun', 'doyun'];
const SAVE = { party: PARTY, roster: PARTY, flags: ['join_doyun'] };

/** What each use shows for a character: the picture the build carries, else null (the placeholder). */
const standing = (id: string): string | null => artOr(`${id}_default_neutral`);
const face = (id: string): string | null => artOr(`${id}_bust_neutral`, `${id}_default_neutral`);
const figure = (id: string): string | null => artOr(`${id}_battle_neutral`, `${id}_default_neutral`);
/** One entry per party slot: `pick` for each member, null for the empty ones. */
const perSlot = (pick: (id: string) => string | null): (string | null)[] =>
  Array.from({ length: MAX }, (_, i) => (PARTY[i] ? pick(PARTY[i]) : null));

/** A run of one battle against a wall that strikes last and hard: the shot is taken before it moves. Dummy text. */
const artPack = {
  id: 'test_art', version: '0.1.0',
  skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [], characters: {},
  enemies: {
    test_art_wall: { id: 'test_art_wall', name: '[시험 벽]', base: { hp: 9999, atk: 999, def: 999, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
  },
  runs: { test_art: { id: 'test_art', battles: [['test_art_wall']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } } },
};

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@art the title stands its figure on the key art slab', async ({ page }) => {
  const errors = await open(page, 'seed=1');
  const s = await arrive(page, 'Title');
  expect(s.title!.art).toBe(artOr('title_key'));
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/art-title.png` });
  expect(errors).toEqual([]);
});

test('@art the lobby stands the featured member; the party screen shows faces on the chips and standings in the slots', async ({ page }) => {
  await seed(page, seedSave(SAVE));
  const errors = await open(page, 'scene=Lobby&seed=1');
  let s = await arrive(page, 'Lobby');
  expect(s.lobby!.featured).toMatchObject({ id: PARTY[0], art: standing(PARTY[0]) });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/art-lobby.png` });

  await tap(page, s.lobby!.buttons.party.rect);
  s = await arrive(page, 'Party');
  expect(s.party!.art).toEqual({ slots: perSlot(standing), chips: Object.fromEntries(PARTY.map(id => [id, face(id)])) });
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/art-party.png` });
  expect(errors).toEqual([]);
});

test('@art the run hub and the battle show the members\' battle figures; the result their standings', async ({ page }) => {
  test.setTimeout(120_000);
  await seedPack(page, artPack);
  await seed(page, seedSave(SAVE));
  const errors = await open(page, 'scene=Run&run=test_art&seed=1');
  let s = await arrive(page, 'Run');
  expect(s.run!.art).toEqual(perSlot(figure));
  await page.screenshot({ path: `${EVIDENCE}/art-run.png` });

  await tap(page, s.run!.cta.rect);
  s = await arrive(page, 'Battle');
  const b = s.battle!;
  expect(b.art.figures).toEqual(Object.fromEntries(b.units.map(u => [u.uid, u.side === 'ally' ? figure(u.defId) : null])));
  for (const [id, art] of Object.entries(b.art.faces)) expect(art, id).toBe(figure(id));
  const figures = Object.values(b.targets.allies);
  expect(figures).toHaveLength(PARTY.length);
  expect(figures.filter(r => r.h * 2 === r.w * 3)).toHaveLength(Math.min(2, PARTY.length));
  for (const small of figures.filter(r => r.w > r.h)) {
    expect(small.w).toBe(200);
    expect(small.h).toBe(180);
  }
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/art-battle.png` });

  await autoToEnd(page);
  s = await arrive(page, 'Result');
  expect(s.result!.art).toEqual(Object.fromEntries(PARTY.map(id => [id, standing(id)])));
  expectInsideSafe(s);
  await page.screenshot({ path: `${EVIDENCE}/art-result.png` });
  expect(errors).toEqual([]);
});
