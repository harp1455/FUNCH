// Playwright: pictures a content pack brings from the distribution server (src/core/distribution.ts,
// docs/handoff/06-distribution.md). An installed pack's picture becomes the texture of its key at
// boot, in place of a bundled one with the same key; one whose bytes no longer match the pack's
// manifest is left out with a warning, and the game boots as usual. The big pictures only a story
// shows (src/ui/storyArt.ts) are read and become textures when their story opens, and go with it.
// The pack is seeded into the web file store as if the update had downloaded it (game.ts seedPack); nothing of it is in data/.
import { expect, test, type Page } from '@playwright/test';
import { arrive, open, seed, seedPack, seedSave, state, tap } from './game';
import type { Screens } from './screens';

/** A 4×6 solid PNG: no bundled picture has that size, so a texture of it came from the pack. */
const TINY = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAGCAIAAABrW6giAAAAFElEQVR4nGM8EaDBAANMDEiAHA4AYcIBTILgGfkAAAAASUVORK5CYII=', 'base64');

/** A pack with nothing in it but its pictures (what a picture-only release brings). Dummy. */
const pack = {
  id: 'adult', version: '1.0.1',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, scenes: {}, chapters: {}, upgrades: [], scripts: {},
};

/** The size of texture `key` (0×0 when there is none). */
const textureSize = (page: Page, key: string): Promise<{ w: number; h: number }> => page.evaluate(k => {
  const g = window.__phaserGame;
  if (!g || !g.textures.exists(k)) return { w: 0, h: 0 };
  const src = g.textures.get(k).getSourceImage() as { width: number; height: number };
  return { w: src.width, h: src.height };
}, key);

test('@dist an installed pack\'s pictures become textures by key and the title stands its key art', async ({ page }) => {
  await seedPack(page, pack, { 'title_key.png': { data: TINY }, 'thumb_test_01.png': { data: TINY } });
  const errors = await open(page, 'seed=1');
  const s = await arrive<Screens>(page, 'Title');
  expect(await textureSize(page, 'title_key')).toEqual({ w: 4, h: 6 });
  expect(await textureSize(page, 'thumb_test_01')).toEqual({ w: 4, h: 6 });
  expect(s.title!.art).toBe('title_key');
  expect(errors).toEqual([]);
});

test('@dist a picture whose bytes do not match the manifest is left out with a warning; the game still boots', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  await seedPack(page, pack, { 'thumb_test_02.png': { data: Buffer.from('not the picture'), listed: TINY } });
  const errors = await open(page, 'seed=1');
  await arrive<Screens>(page, 'Title');
  expect(await textureSize(page, 'thumb_test_02')).toEqual({ w: 0, h: 0 });
  expect(warnings.some(w => w.includes('did not match') && w.includes('thumb_test_02'))).toBe(true);
  expect(errors).toEqual([]);
});

test('@dist a story shows the picture its place in words stands for, loads only its own pictures and lets them go', async ({ page }) => {
  const id = 'test_story_art';
  const storyPack = {
    ...pack, version: '1.0.2',
    scenes: { [id]: { id, kind: 'story', requires: [], script: id, onComplete: {} } },
    scripts: { [id]: [
      { text: '[그림 시험 0]', bg: '지부 1층 사무실, 아침' }, { text: '[그림 시험 1]', cg: 'cg_test_01' },
      { text: '[그림 시험 2]', cg: 'cg_test_bad' }, { text: '[그림 시험 끝]', end: true },
    ] },
  };
  const story = ['bg_office_day', 'cg_test_01'], other = ['bg_hallway_day', 'cg_test_03'];
  const warnings: string[] = [];
  page.on('console', m => { if (m.type() === 'warning') warnings.push(m.text()); });
  await seedPack(page, storyPack, {
    ...Object.fromEntries([...story, ...other].map(key => [`${key}.png`, { data: TINY }])),
    'cg_test_bad.png': { data: Buffer.from('not the picture'), listed: TINY }, // changed on the device
  });
  await seed(page, seedSave());
  const errors = await open(page, `scene=Lobby&seed=1`);
  await arrive<Screens>(page, 'Lobby');
  for (const key of [...story, ...other]) expect(await textureSize(page, key), `${key} in the lobby`).toEqual({ w: 0, h: 0 });

  expect(warnings.filter(w => w.includes('did not match'))).toEqual([]); // a story's pictures are not read before it opens

  await page.evaluate(sceneId => { window.__phaserGame!.scene.getScenes(true)[0].scene.start('Story', { sceneId }); }, id);
  let s = await arrive<Screens>(page, 'Story');
  expect(s.story!.stage).toMatchObject({ backdrop: 'bg_office_day', cg: null });
  for (const key of story) expect(await textureSize(page, key), key).toEqual({ w: 4, h: 6 });
  for (const key of other) expect(await textureSize(page, key), key).toEqual({ w: 0, h: 0 });
  expect(warnings.some(w => w.includes('did not match') && w.includes('cg_test_bad'))).toBe(true);
  expect(s.story!.heading).toBe(''); // a scene with no name shows none, not its id
  for (const [line, cg] of [[1, 'cg_test_01'], [2, null]] as const) { // the second line's CG has no picture: the place shows again
    // A short line may be typed out before a tap lands, so tap once on a line shown whole.
    await expect.poll(async () => (await state<Screens>(page)).story!.complete).toBe(true);
    await tap(page, s.story!.targets.dialogue);
    await expect.poll(async () => { const st = (await state<Screens>(page)).story!; return [st.line, st.stage.cg]; }).toEqual([line, cg]);
  }

  await page.evaluate(() => { window.__phaserGame!.scene.getScene('Story').scene.start('Lobby'); });
  s = await arrive<Screens>(page, 'Lobby');
  for (const key of story) expect(await textureSize(page, key), `${key} after the story`).toEqual({ w: 0, h: 0 });
  expect(errors).toEqual([]);
});
