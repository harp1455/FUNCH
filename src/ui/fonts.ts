// The three bundled OFL fonts (docs/ui/ui-direction.md §4.1, §4.5). Phaser draws text onto a
// canvas once, so the faces must be in document.fonts before any scene makes a Text: main.ts
// awaits loadFonts() before it creates the game. The wait is bounded (config fontLoadTimeoutMs),
// so a slow or failed load never stops boot: text then draws with the rest of the CSS stack.
// The files are imported through Vite (new URL + import.meta.url): hashed in dist/, inlined in
// the single-file build. Full files, no subsetting (Asta Sans keeps all 11,172 syllables).

/** One bundled face: its CSS family name (the first family of a theme.fonts list), file and weight range. */
export type BundledFont = { family: string; url: string; weight: string };

/** The faces in assets/fonts/, with the weight range of each variable file. */
export const BUNDLED_FONTS: readonly BundledFont[] = [
  { family: 'Hahmlet', url: new URL('../../assets/fonts/hahmlet_variable.woff2', import.meta.url).href, weight: '100 900' },
  { family: 'Asta Sans', url: new URL('../../assets/fonts/asta_sans_variable.woff2', import.meta.url).href, weight: '300 800' },
  { family: 'Big Shoulders', url: new URL('../../assets/fonts/big_shoulders_variable.woff2', import.meta.url).href, weight: '100 900' },
];

/** What loadFonts managed: the families now usable, the ones that failed, and whether the wait ran out. */
export type FontLoadResult = { loaded: string[]; failed: string[]; timedOut: boolean };

/** Makes a FontFace (injected in tests, where there is no FontFace). */
export type FaceMaker = (family: string, source: string, descriptors: FontFaceDescriptors) => FontFace;

const browserFace: FaceMaker = (family, source, descriptors) => new FontFace(family, source, descriptors);

/**
 * Registers the bundled faces with `fonts` and waits for them, at most `timeoutMs`.
 * Never rejects: a failed or late face is reported (and warned on the console), not thrown.
 * @example const r = await loadFonts(defaultTuning.fontLoadTimeoutMs); // then new Phaser.Game(...)
 */
export async function loadFonts(
  timeoutMs: number, fonts: FontFaceSet = document.fonts, faces: readonly BundledFont[] = BUNDLED_FONTS,
  makeFace: FaceMaker = browserFace,
): Promise<FontLoadResult> {
  const result: FontLoadResult = { loaded: [], failed: [], timedOut: false };
  const loads = faces.map(async f => {
    try {
      const face = makeFace(f.family, `url(${f.url}) format('woff2')`, { weight: f.weight, display: 'block' });
      fonts.add(face);
      await face.load();
      result.loaded.push(f.family);
    } catch {
      result.failed.push(f.family);
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>(res => { timer = setTimeout(() => res('timeout'), timeoutMs); });
  const done = await Promise.race([Promise.all(loads).then(() => 'done' as const), timeout]);
  clearTimeout(timer);
  if (done === 'timeout') result.timedOut = true;
  if (result.failed.length || result.timedOut) {
    console.warn(`fonts: drawing with the fallback stack (failed: ${result.failed.join(', ') || 'none'}, timed out: ${result.timedOut})`);
  }
  return result;
}
