// Vitest: the boot mark (index.html #boot-mark, src/platform/bootMark.ts; design 2026-12-26 §3.1).
// Two parts are checked without a browser:
//   - hideBootMark / showBootMark only flip the element's `hidden`, and do nothing where the page
//     has no mark (a unit test, another page);
//   - the page's own small script, read out of index.html and run here against stand-in elements
//     and a clock moved by hand: the words change after the wait the page names, and the wait
//     starts over each time the mark shows again.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOOT_MARK_ID, hideBootMark, showBootMark } from '../../../src/platform/bootMark';

const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');

/** What the mark says while it waits, and once the wait has run long (design §3.1, word for word). */
const WAIT_TEXT = '불러오는 중';
const SLOW_TEXT = '시간이 걸리고 있습니다. 계속 멈춰 있으면 앱을 다시 실행해 주세요.';
/** How long the mark waits before it changes its words (design §3.1: 20 s). */
const SLOW_AFTER_MS = 20_000;

/** A stand-in for a page that holds the given elements by id. */
function pageWith(elements: Record<string, { hidden: boolean }>): { getElementById(id: string): HTMLElement | null } {
  return { getElementById: id => (elements[id] as HTMLElement | undefined) ?? null };
}

describe('hideBootMark and showBootMark', () => {
  it('hide the mark and show it again by its hidden flag', () => {
    const mark = { hidden: false };
    const page = pageWith({ [BOOT_MARK_ID]: mark });
    hideBootMark(page);
    expect(mark.hidden).toBe(true);
    showBootMark(page);
    expect(mark.hidden).toBe(false);
  });

  it('may be called twice in a row', () => {
    const mark = { hidden: false };
    const page = pageWith({ [BOOT_MARK_ID]: mark });
    hideBootMark(page);
    hideBootMark(page);
    expect(mark.hidden).toBe(true);
    showBootMark(page);
    showBootMark(page);
    expect(mark.hidden).toBe(false);
  });

  it('do nothing on a page without the mark, and where there is no page at all', () => {
    const other = { hidden: false };
    const page = pageWith({ 'save-notice': other });
    expect(() => { hideBootMark(page); showBootMark(page); }).not.toThrow();
    expect(other.hidden).toBe(false);
    // Vitest runs in Node: no document. The default argument is the page's own.
    expect(typeof document).toBe('undefined');
    expect(() => { hideBootMark(); showBootMark(); }).not.toThrow();
  });

  it('looks for the element index.html carries', () => {
    expect(BOOT_MARK_ID).toBe('boot-mark');
    expect(html).toContain(`id="${BOOT_MARK_ID}"`);
  });
});

/** The text of an element in index.html, tags taken out (the words a player reads). */
function wordsOf(id: string): string {
  const m = new RegExp(`<([a-z]+)[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</\\1>`).exec(html);
  expect(m, `#${id} not found in index.html`).not.toBeNull();
  return m![2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/** The page's classic inline scripts (not the module that starts the game). */
function inlineScripts(): string[] {
  return [...html.matchAll(/<script(?![^>]*\btype="module")[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
}

/** Timers a test fires by moving the time itself. */
function handClock(): { setTimeout(fn: () => void, ms: number): number; clearTimeout(id: number): void; advance(ms: number): void; pending(): number } {
  let now = 0, next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout(fn, ms) { timers.set(next, { at: now + ms, fn }); return next++; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      now += ms;
      for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
    },
    pending: () => timers.size,
  };
}

/** Runs the page's inline script against stand-ins, as the browser does while it reads the page. */
function runPageScript(): { mark: { hidden: boolean }; wait: { hidden: boolean }; slow: { hidden: boolean }; clock: ReturnType<typeof handClock>; changed(): void } {
  const scripts = inlineScripts();
  expect(scripts, 'index.html has one classic inline script: the mark\'s timer').toHaveLength(1);
  const m = /data-slow-after-ms="(\d+)"/.exec(html);
  expect(m, 'the mark names its wait in data-slow-after-ms').not.toBeNull();
  const mark = { hidden: false, getAttribute: (name: string) => (name === 'data-slow-after-ms' ? m![1] : null) };
  const wait = { hidden: false }, slow = { hidden: true };
  const clock = handClock();
  const observers: (() => void)[] = [];
  // The browser tells the script when the mark's `hidden` changed; here the test says so.
  class Observer {
    constructor(private readonly seen: () => void) {}
    observe(target: unknown, options: { attributes?: boolean; attributeFilter?: string[] }): void {
      expect(target).toBe(mark);
      expect(options.attributes).toBe(true);
      expect(options.attributeFilter).toEqual(['hidden']);
      observers.push(this.seen);
    }
  }
  const page = pageWith({ 'boot-mark': mark, 'boot-mark-wait': wait, 'boot-mark-slow': slow });
  new Function('document', 'MutationObserver', 'setTimeout', 'clearTimeout', scripts[0])(page, Observer, clock.setTimeout, clock.clearTimeout);
  return { mark, wait, slow, clock, changed: () => { for (const seen of observers) seen(); } };
}

describe('the boot mark in index.html', () => {
  it('says the two lines of the design, the long one hidden at first', () => {
    expect(wordsOf('boot-mark-wait')).toBe(WAIT_TEXT);
    expect(wordsOf('boot-mark-slow')).toBe(SLOW_TEXT);
    expect(html).toMatch(/<[a-z]+[^>]*\bid="boot-mark-slow"[^>]*\bhidden\b/);
    expect(html).not.toMatch(/<[a-z]+[^>]*\bid="boot-mark-wait"[^>]*\bhidden\b/);
    expect(html).not.toMatch(/<[a-z]+[^>]*\bid="boot-mark"[^>]*\bhidden\b/);
  });

  it('is in the page before the script that starts the game, with its own timer before that script too', () => {
    const mark = html.indexOf('id="boot-mark"'), timer = html.indexOf(inlineScripts()[0]), game = html.indexOf('<script type="module"');
    expect(mark).toBeGreaterThan(html.indexOf('<canvas id="game"'));
    expect(timer).toBeGreaterThan(mark);
    expect(game).toBeGreaterThan(timer);
  });

  it('draws the wordmark as an outline, not as letters in a font that has not loaded yet', () => {
    const svg = /<svg[^>]*aria-label="FUNCH"[^>]*>([\s\S]*?)<\/svg>/.exec(html);
    expect(svg, 'the wordmark SVG').not.toBeNull();
    expect(svg![1]).toMatch(/<path[^>]*\bd="M75 -707H531/); // the F of Asta Sans ExtraBold
    expect(svg![1]).not.toMatch(/<text\b/);
    // The game's own faces load later, with display 'block': text set in one would be invisible meanwhile.
    expect(html).not.toMatch(/font(-family)?\s*:[^;}]*(Asta Sans|Big Shoulders|Hahmlet)/);
  });

  it('stills the bar for a player who asked for less motion', () => {
    expect(html).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*animation:\s*none/);
  });

  it('stays visible when hidden is taken off, and is gone when it is set', () => {
    // An id rule with `display` would beat the browser's own [hidden] rule; the page says it itself.
    expect(html).toMatch(/#boot-mark\[hidden\]\s*\{\s*display:\s*none;?\s*\}/);
  });

  it('changes its words after the wait the design gives, and not a moment sooner', () => {
    const p = runPageScript();
    expect([p.wait.hidden, p.slow.hidden]).toEqual([false, true]);
    p.clock.advance(SLOW_AFTER_MS - 1);
    expect([p.wait.hidden, p.slow.hidden]).toEqual([false, true]);
    p.clock.advance(1);
    expect([p.wait.hidden, p.slow.hidden]).toEqual([true, false]);
  });

  it('stops counting while the mark is hidden', () => {
    const p = runPageScript();
    p.clock.advance(SLOW_AFTER_MS / 2);
    p.mark.hidden = true;
    p.changed();
    expect(p.clock.pending()).toBe(0);
    p.clock.advance(SLOW_AFTER_MS * 2);
    expect([p.wait.hidden, p.slow.hidden]).toEqual([false, true]);
  });

  it('counts from the start again each time the mark shows, with the first words back', () => {
    const p = runPageScript();
    p.clock.advance(SLOW_AFTER_MS);
    expect([p.wait.hidden, p.slow.hidden]).toEqual([true, false]);
    p.mark.hidden = true;
    p.changed();
    p.mark.hidden = false;
    p.changed();
    expect([p.wait.hidden, p.slow.hidden]).toEqual([false, true]);
    p.clock.advance(SLOW_AFTER_MS - 1);
    expect([p.wait.hidden, p.slow.hidden]).toEqual([false, true]);
    p.clock.advance(1);
    expect([p.wait.hidden, p.slow.hidden]).toEqual([true, false]);
  });
});
