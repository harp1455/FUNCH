// A test-only content pack for 통합 할 일 8 (seedPack): two one-battle hunts at a test place, one any
// party wins and one no party lives through, episode scenes (이벤트 장면) that follow them, and a
// chapter that fixes members on its hunts. Dummy text only; nothing of it is in data/.
// Spec: docs/superpowers/specs/2026-12-26-hunt-episodes-fixed-sortie-design.md.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The test place: both hunts are fought in it (RunDef.stage), so its episodes follow both. */
export const PLACE = 'test_gym';

/** The test hunts: `win` any party wins in one battle, `lose` no party lives through. */
export const HUNT = { win: 'test_ep_win', lose: 'test_ep_lose' } as const;

/**
 * The test episodes: a story event after the won hunt, a place event of 태호's and one of no one
 * (several companions: 회상's 이벤트 tab), and an attack on 태호 (after his first 결속 장면, won or lost).
 */
export const EP = {
  story: 'test_ep_story',
  placeTaeho: 'test_ep_place_taeho',
  placeAll: 'test_ep_place_all',
  attack: 'test_ep_attack_taeho',
} as const;

/** The titles the episodes' scripts show (pack.scriptTitles, as an upload's 「」 headings give them). */
export const EP_TITLE: Record<keyof typeof EP, string> = {
  story: '[시험 이야기 이벤트]',
  placeTaeho: '[시험 태호 샤워실]',
  placeAll: '[시험 다 같이 샤워실]',
  attack: '[시험 변이 운동기구 습격]',
};

const baseChapters = JSON.parse(readFileSync(resolve('data/base/chapters.json'), 'utf8')) as Record<string, { nodes: unknown[] }>;

/** Options of episodePack: which episodes it has (default all), and chapter ch1's `fixed` (default none). */
export type EpisodePackOptions = { version?: string; episodes?: (keyof typeof EP)[]; fixed?: string[]; runFixed?: string[] };

/**
 * The pack. With `fixed`, chapter ch1 (the base chapter, its nodes as data/base has them) gets that
 * `fixed` and lists the won test hunt as one more run node, so its party screen fixes them; with
 * `runFixed`, the won hunt fixes those itself.
 * @example await seedPack(page, episodePack({ fixed: ['taeho', 'ijun'] }))
 */
export function episodePack(opts: EpisodePackOptions = {}): Record<string, unknown> {
  const which = opts.episodes ?? (Object.keys(EP) as (keyof typeof EP)[]);
  const scene = (key: keyof typeof EP, over: Record<string, unknown>) => ({
    id: EP[key], kind: 'episode', requires: [], script: EP[key], onComplete: {}, ...over,
  });
  const all = {
    story: scene('story', { char: 'taeho', episode: { type: 'story', runs: [HUNT.win] } }),
    placeTaeho: scene('placeTaeho', { char: 'taeho', episode: { type: 'place', place: PLACE }, onComplete: { affection: { char: 'taeho', delta: 2 } } }),
    placeAll: scene('placeAll', { episode: { type: 'place', place: PLACE } }),
    attack: scene('attack', { char: 'taeho', episode: { type: 'attack', place: PLACE } }),
  };
  const scenes = Object.fromEntries(which.map(k => [EP[k], all[k]]));
  const scripts = Object.fromEntries(which.map(k => [EP[k], [
    { text: `[${EP_TITLE[k]} 첫 줄]`, bg: 'bg_gym' },
    { text: `[${EP_TITLE[k]} 끝]`, end: true },
  ]]));
  const scriptTitles = Object.fromEntries(which.map(k => [EP[k], EP_TITLE[k]]));
  const chapters = opts.fixed ? {
    ch1: {
      ...baseChapters.ch1, fixed: opts.fixed,
      nodes: [...baseChapters.ch1.nodes, { id: 'n_test_ep', type: 'run', ref: HUNT.win, requires: [] }],
    },
  } : {};
  return {
    id: 'test_episodes', version: opts.version ?? '0.1.8',
    characters: {}, skills: {}, augments: {}, upgrades: [],
    enemies: {
      test_ep_dummy: { id: 'test_ep_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
      test_ep_wall: { id: 'test_ep_wall', name: '[시험 벽]', base: { hp: 9999, atk: 999, def: 999, spd: 99, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    },
    runs: {
      [HUNT.win]: {
        id: HUNT.win, name: '[시험 체육관]', stage: PLACE, battles: [['test_ep_dummy']], augmentChoices: 0, rewards: { exp: 10, currency: 10 },
        ...(opts.runFixed ? { fixed: opts.runFixed } : {}),
      },
      [HUNT.lose]: { id: HUNT.lose, name: '[시험 체육관 벽]', stage: PLACE, battles: [['test_ep_wall']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    },
    scenes, scripts, scriptTitles, chapters,
  };
}
