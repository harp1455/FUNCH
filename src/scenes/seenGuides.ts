// The guides this device has seen, one owner a launch (spec 2026-12-26-battle-teaching §1, spec
// 2026-12-26-chapter-advance-design §5): the battle guides (BattleScene) and the care guide (the
// lobby's call to the care room and the care room's card) share one list, read from the store
// once (platform/guidesSeen.ts loadSeenGuides) and kept in the game registry, so a scene never holds
// a second copy whose writes would overwrite the other's ids. Guides are on unless the checks
// turned them off (window.__funchGuide false: src/hook.ts, tests/integration/game.ts open).
import type * as Phaser from 'phaser';
import { GUIDES } from '../core/battleGuide';
import { CARE_GUIDE } from '../core/careLead';
import { loadSeenGuides, type SeenGuides } from '../platform/guidesSeen';
import { getCtx } from './ctx';

/** Every guide's id, the battle guides' and the care guide's: what a guide card's 안내 끄기 stores (battle and care room alike). */
export const EVERY_GUIDE: readonly string[] = [...GUIDES.map(g => g.id), CARE_GUIDE];

/** The registry key the device's seen guides are kept under for the game (read from the store once a launch). */
export const SEEN_GUIDES_KEY = 'guidesSeen';

/** What the registry holds: the read on its way, and the list once it has come. */
type Held = { loading: Promise<SeenGuides>; seen: SeenGuides | null };

/**
 * The guides this device has seen, read from the store the first time a launch asks; every later
 * call (any scene) gets the same list.
 * @example void seenGuides(this).then(seen => { if (!seen.ids().includes('care')) showCard(); });
 */
export function seenGuides(scene: Phaser.Scene): Promise<SeenGuides> {
  const had = scene.registry.get(SEEN_GUIDES_KEY) as Held | undefined;
  if (had) return had.loading;
  const held: Held = { loading: loadSeenGuides(getCtx(scene).store, (...args: unknown[]) => console.warn(...args)), seen: null };
  held.loading = held.loading.then((seen) => (held.seen = seen));
  scene.registry.set(SEEN_GUIDES_KEY, held);
  return held.loading;
}

/**
 * The seen guides when this launch has already read them (seenGuides resolved), else null: a scene
 * can lay itself out at once with them and wait on seenGuides only the first time.
 * @example const seen = seenGuidesNow(this); if (!seen) void seenGuides(this).then(s => this.apply(s));
 */
export function seenGuidesNow(scene: Phaser.Scene): SeenGuides | null {
  return (scene.registry.get(SEEN_GUIDES_KEY) as Held | undefined)?.seen ?? null;
}

/** Guides are on unless the checks turned them off (window.__funchGuide false: src/hook.ts). */
export const guidesOn = (): boolean => typeof window === 'undefined' || window.__funchGuide !== false;
