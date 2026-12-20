// Vitest: scenes publish summaries for window.game.state through the game registry.
import { describe, expect, it } from 'vitest';
import type * as Phaser from 'phaser';
import { HOOK_STATE_KEY, publishState, readHookState } from '../../../src/scenes/hookState';

/** A scene stand-in: a Map-backed registry and an events object that can fire 'shutdown'. */
function fakeScene(registry = new Map<string, unknown>()) {
  const once = new Map<string, () => void>();
  const scene = {
    registry: { get: (k: string) => registry.get(k), set: (k: string, v: unknown) => registry.set(k, v) },
    events: { once: (e: string, fn: () => void) => { once.set(e, fn); } },
  } as unknown as Phaser.Scene;
  return { scene, registry, shutdown: () => once.get('shutdown')?.() };
}

describe('publishState / readHookState', () => {
  it('reads nothing before anything is published', () => {
    const { scene } = fakeScene();
    expect(readHookState(scene.registry)).toEqual({});
  });

  it('publishes under a key and replaces it on the next publish', () => {
    const { scene } = fakeScene();
    publishState(scene, 'uiKit', { buttons: 4 });
    publishState(scene, 'uiKit', { buttons: 4, taps: 1 });
    expect(readHookState(scene.registry)).toEqual({ uiKit: { buttons: 4, taps: 1 } });
  });

  it('keeps other scenes\u2019 keys and drops its own when the scene shuts down', () => {
    const registry = new Map<string, unknown>([[HOOK_STATE_KEY, { lobby: { ok: true } }]]);
    const { scene, shutdown } = fakeScene(registry);
    publishState(scene, 'uiKit', { buttons: 4 });
    expect(readHookState(scene.registry)).toEqual({ lobby: { ok: true }, uiKit: { buttons: 4 } });
    shutdown();
    expect(readHookState(scene.registry)).toEqual({ lobby: { ok: true } });
  });

  it('keeps a key another scene published since when the first one shuts down (a scene over a paused one)', () => {
    const registry = new Map<string, unknown>();
    const under = fakeScene(registry), over = fakeScene(registry);
    publishState(under.scene, 'bounds', ['battle']);
    publishState(over.scene, 'bounds', ['augment']);
    under.shutdown();
    expect(readHookState(registry as unknown as Phaser.Data.DataManager)).toEqual({ bounds: ['augment'] });
    over.shutdown();
    expect(readHookState(registry as unknown as Phaser.Data.DataManager)).toEqual({});
  });
});
