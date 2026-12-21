// Loads the bundled character art (assets/characters/, guide 02 §6) into textures before the first
// screen. Each picture becomes a texture keyed by its file name, which is the key scripts and
// screens ask for (src/ui/art.ts); a screen draws the picture when its key resolves, else its
// placeholder. The wait is bounded (config artLoadTimeoutMs): a slow picture shows from the next
// screen drawn after it arrives; a broken one is warned and left to its placeholder. Never fatal.
// Only the loader's shape is used, so this is unit-tested in Node without Phaser.

/** The part of a Phaser loader (scene.load) this uses. */
export type ImageLoader = {
  image(key: string, url: string): unknown;
  on(event: 'loaderror', fn: (file: { key: string }) => void): unknown;
  off(event: 'loaderror', fn: (file: { key: string }) => void): unknown;
  once(event: 'complete', fn: () => void): unknown;
  start(): void;
};

/** What loadArt managed: the keys now textures, the ones that failed, and whether the wait ran out. */
export type ArtLoadResult = { loaded: string[]; failed: string[]; timedOut: boolean };

/**
 * Queues every picture in `files` (key to URL) on `loader`, starts it and waits for it, at most
 * `timeoutMs`. Never rejects: failures and a timeout are reported and warned through `warn`.
 * @example await loadArt(this.load, BASE_ART.files, tuning.artLoadTimeoutMs, console.warn)
 */
export function loadArt(
  loader: ImageLoader, files: Record<string, string>, timeoutMs: number, warn: (...args: unknown[]) => void,
): Promise<ArtLoadResult> {
  const keys = Object.keys(files);
  if (keys.length === 0) return Promise.resolve({ loaded: [], failed: [], timedOut: false });
  return new Promise(resolve => {
    const failed: string[] = [];
    const onError = (file: { key: string }): void => { failed.push(file.key); };
    let settled = false;
    const settle = (timedOut: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const result = { loaded: timedOut ? [] : keys.filter(k => !failed.includes(k)), failed: [...failed], timedOut };
      if (failed.length) warn(`art: these pictures did not load and show their placeholders: ${failed.join(', ')}`);
      if (timedOut) warn(`art: still loading after ${timeoutMs} ms; the first screen shows placeholders for what has not arrived`);
      if (!timedOut) loader.off('loaderror', onError);
      resolve(result);
    };
    const timer = setTimeout(() => settle(true), timeoutMs);
    loader.on('loaderror', onError);
    loader.once('complete', () => settle(false));
    for (const k of keys) loader.image(k, files[k]);
    loader.start();
  });
}
