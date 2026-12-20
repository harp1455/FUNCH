// Vitest: the font loader never blocks boot — late or failed faces are reported, not thrown.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUNDLED_FONTS, loadFonts, type BundledFont } from '../../../src/ui/fonts';

type FakeFace = { family: string; load: () => Promise<unknown> };
const faces: BundledFont[] = [
  { family: 'A', url: 'a.woff2', weight: '100 900' },
  { family: 'B', url: 'b.woff2', weight: '300 800' },
];
/** A FontFaceSet stand-in that records what was added. */
const fontSet = () => {
  const added: FakeFace[] = [];
  return { added, set: { add: (f: FakeFace) => { added.push(f); } } as unknown as FontFaceSet };
};
/** A face factory whose load() resolves, rejects or never settles, per family. */
const maker = (how: Record<string, 'ok' | 'fail' | 'hang'>) =>
  (family: string): FontFace => ({
    family,
    load: () => how[family] === 'ok' ? Promise.resolve() : how[family] === 'fail' ? Promise.reject(new Error('bad')) : new Promise(() => {}),
  }) as unknown as FontFace;

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('loadFonts', () => {
  it('ships the three bundled families, the first family of each theme font role', () => {
    expect(BUNDLED_FONTS.map(f => f.family)).toEqual(['Hahmlet', 'Asta Sans', 'Big Shoulders']);
  });

  it('adds every face to the set and reports them loaded', async () => {
    const { added, set } = fontSet();
    const r = await loadFonts(3000, set, faces, maker({ A: 'ok', B: 'ok' }));
    expect(added.map(f => f.family)).toEqual(['A', 'B']);
    expect(r).toEqual({ loaded: ['A', 'B'], failed: [], timedOut: false });
  });

  it('reports a face that fails and warns, without throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = await loadFonts(3000, fontSet().set, faces, maker({ A: 'ok', B: 'fail' }));
    expect(r).toEqual({ loaded: ['A'], failed: ['B'], timedOut: false });
    expect(warn).toHaveBeenCalledOnce();
  });

  it('stops waiting at the timeout so boot never hangs', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const p = loadFonts(3000, fontSet().set, faces, maker({ A: 'ok', B: 'hang' }));
    await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toEqual({ loaded: ['A'], failed: [], timedOut: true });
  });
});
