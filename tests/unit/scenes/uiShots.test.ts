// Vitest: the screenshot tool for before/after UI comparisons (tools/ui-shots/shots.mjs,
// docs/handoff/07-gpt-ui.md) shoots every screen the game has (src/scenes/keys.ts SCENE_KEYS), so a
// screen a later task adds is not left out of the next UI pass. It reads the tool's source: the
// tool opens a screen with `?scene=<Key>` or waits for it by its key.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENE_KEYS, type SceneKey } from '../../../src/scenes/keys';

/** Scenes that are not screens to compare: the loader, and the dev-only widget gallery. */
const NOT_SHOT: readonly SceneKey[] = ['Boot', 'UiKit'];

/** True when the tool's source opens scene `key` (`scene=<key>`) or waits for it by name (`'<key>'`). */
const shoots = (source: string, key: string): boolean => source.includes(`scene=${key}`) || source.includes(`'${key}'`);

describe('the UI screenshot tool', () => {
  it('shoots every screen the game registers, the event hub included', () => {
    // Arrange
    const source = readFileSync(resolve('tools/ui-shots/shots.mjs'), 'utf8');
    const screens = SCENE_KEYS.filter((k) => !NOT_SHOT.includes(k));

    // Act
    const missing = screens.filter((k) => !shoots(source, k));

    // Assert
    expect(screens).toContain('Event');
    expect(missing).toEqual([]);
  });

  it('runs the season event shots by default, with everything else', () => {
    // Arrange
    const source = readFileSync(resolve('tools/ui-shots/shots.mjs'), 'utf8');

    // Act
    const defaults = /opt\('only', '([^']+)'\)/.exec(source)?.[1].split(',') ?? [];

    // Assert
    expect(defaults).toEqual(expect.arrayContaining(['screens', 'events', 'battle', 'result']));
  });
});
