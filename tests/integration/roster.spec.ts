import { expect, test } from '@playwright/test';
import { arrive, expectInsideSafe, freePartyPack, open, pagePoint, seed, seedPack, seedSave, state, tap } from './game';
import type { Screens } from './screens';

const ids = Array.from({ length: 32 }, (_, n) => 'extra_' + n);
const characters = Object.fromEntries(ids.map((id, i) => [id, {
  id, name: '대원' + i, base: { hp: 80, atk: 12, def: 4, spd: 9, crit: 0, reflect: 0 },
  skills: ['ijun_strike'], outfits: [{ id: id + '_default', requires: [] }], portrait: id + '_portrait',
}]));
const pack = {
  id: 'extra', version: '0.1.0', characters, skills: {}, augments: {}, scenes: {}, scripts: {},
  chapters: {}, upgrades: [], enemies: {}, runs: {},
};

for (const scene of ['Party', 'Care'] as const) {
  test('@roster ' + scene + ' keeps selection beyond the first 30 members', async ({ page }) => {
    await seedPack(page, pack);
    await seed(page, seedSave({ roster: ['taeho', ...ids], party: ['taeho'] }));
    const errors = await open(page, 'scene=' + scene, 2400);
    const first = await arrive<Screens>(page, scene);
    expectInsideSafe(first);
    const more = scene === 'Party' ? { x: 856, y: 692, w: 276, h: 108 } : { x: 38, y: 878, w: 378, h: 92 };
    await tap(page, more);
    const field = page.locator('#roster-search');
    await expect(field).toBeVisible();
    await tap(page, { x: 1136, y: 922, w: 180, h: 88 });
    await tap(page, { x: 1078, y: 54, w: 156, h: 88 });
    await field.fill('대원31');
    await tap(page, { x: 92, y: 194, w: 268, h: 324 });
    await expect(field).toHaveCount(0);
    const after = await state<Screens>(page);
    expect(scene === 'Party' ? after.party!.selected : after.care!.selected).toBe('extra_31');
    expectInsideSafe(after);
    expect(errors).toEqual([]);
  });
}

test('@roster a drag over the cards picks nobody, and an overheated member stays out of the party', async ({ page }) => {
  await seedPack(page, freePartyPack()); // 태호 is not fixed here, so the overheated one can stay out
  await seed(page, seedSave({ roster: ['taeho', 'ijun'], party: ['ijun'], fatigue: { taeho: 100 } }));
  const errors = await open(page, 'scene=Party', 1920);
  await arrive<Screens>(page, 'Party');
  await tap(page, { x: 856, y: 692, w: 276, h: 108 });
  const field = page.locator('#roster-search'), first = { x: 92, y: 194, w: 268, h: 324 };
  await expect(field).toBeVisible();

  const from = await pagePoint(page, { ...first, x: first.x + 292 }), to = await pagePoint(page, first);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect(field).toBeVisible();

  await tap(page, first);
  await expect(field).toHaveCount(0);
  const { party } = await state<Screens>(page);
  expect(party!.selected).toBe('taeho');
  expect(party!.slots.filter(Boolean)).toEqual(['ijun']);
  expect(errors).toEqual([]);
});
