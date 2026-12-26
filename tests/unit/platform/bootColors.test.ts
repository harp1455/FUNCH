// Vitest: one navy from the app icon to the title (design 2026-12-26 §3.1). The Android window, the
// WebView, the page and Phaser's canvas each paint the screen for a moment before the title is up,
// and each has to write the colour in its own file: XML and HTML cannot read data/theme.json. This
// reads the committed files (as tests/unit/ui/preview-sync.test.ts does) so none of them can drift
// from the theme's `bg` without the suite failing.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');
const RES = 'android/app/src/main/res';

const theme = JSON.parse(read('data/theme.json')) as { colors: Record<string, string> };
const bg = theme.colors.bg.toUpperCase();

/** The declarations of the first CSS rule in `css` whose selector is exactly `selector`. */
function rule(css: string, selector: string): string {
  const at = css.split('}').map(r => r.split('{')).find(([sel]) => sel.trim() === selector);
  expect(at, `no CSS rule for "${selector}"`).toBeDefined();
  return at![1];
}

/** The value of `property` in a CSS rule's declarations. */
function declared(declarations: string, property: string): string {
  const m = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`).exec(declarations);
  expect(m, `no ${property} in "${declarations.trim()}"`).not.toBeNull();
  return m![1].trim();
}

/** The value of <color name="..."> in an Android values file. */
function androidColor(xml: string, name: string): string {
  const m = new RegExp(`<color name="${name}">\\s*(#[0-9A-Fa-f]{6})\\s*</color>`).exec(xml);
  expect(m, `no colour "${name}"`).not.toBeNull();
  return m![1].toUpperCase();
}

/** The value of <item name="..."> inside <style name="..."> of styles.xml. */
function styleItem(xml: string, style: string, item: string): string | null {
  const block = new RegExp(`<style name="${style.replace(/\./g, '\\.')}"[^>]*>([\\s\\S]*?)</style>`).exec(xml);
  expect(block, `no style "${style}"`).not.toBeNull();
  return new RegExp(`<item name="${item}">\\s*([^<\\s]+)\\s*</item>`).exec(block![1])?.[1] ?? null;
}

describe('the navy behind the start of the game', () => {
  it('is the theme\'s bg, the colour the design names', () => {
    expect(bg).toBe('#080E1C');
  });

  it('is the page\'s background and the boot mark\'s (index.html)', () => {
    const html = read('index.html');
    const css = /<style>([\s\S]*?)<\/style>/.exec(html)![1].replace(/\/\*[\s\S]*?\*\//g, '');
    expect(declared(rule(css, 'html, body'), 'background').toUpperCase()).toBe(bg);
    expect(declared(rule(css, '#boot-mark'), 'background').toUpperCase()).toBe(bg);
  });

  it('is the only kind of colour index.html writes: every one is a colour of the theme', () => {
    const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const written = [...new Set([...html.matchAll(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b/g)].map(m => m[0].toUpperCase()))];
    const known = Object.values(theme.colors).map(c => c.toUpperCase());
    expect(written).toContain(bg);
    expect(written.filter(c => !known.includes(c))).toEqual([]);
  });

  it('is the WebView\'s background (capacitor.config.ts)', () => {
    const m = /\bbackgroundColor:\s*'(#[0-9A-Fa-f]{6})'/.exec(read('capacitor.config.ts'));
    expect(m, 'backgroundColor in capacitor.config.ts').not.toBeNull();
    expect(m![1].toUpperCase()).toBe(bg);
  });

  it('is the Android colour the launch window and the window behind the WebView use', () => {
    const styles = read(`${RES}/values/styles.xml`);
    expect(androidColor(read(`${RES}/values/colors.xml`), 'funch_bg')).toBe(bg);
    expect(styleItem(styles, 'AppTheme.NoActionBarLaunch', 'windowSplashScreenBackground')).toBe('@color/funch_bg');
    // A colour, not a drawable: Capacitor's SystemBars reads this attribute as a colour value.
    expect(styleItem(styles, 'AppTheme.NoActionBar', 'android:windowBackground')).toBe('@color/funch_bg');
    // No other colour is written into the themes by hand.
    expect(styles).not.toMatch(/#[0-9A-Fa-f]{6}/);
  });

  it('is Phaser\'s clear colour (src/main.ts): read from the theme, or the same value', () => {
    const m = /\bbackgroundColor:\s*([^,\n]+)/.exec(read('src/main.ts'));
    expect(m, 'backgroundColor in src/main.ts').not.toBeNull();
    const value = m![1].trim();
    if (/^['"]/.test(value)) expect(value.slice(1, -1).toUpperCase()).toBe(bg);
    else expect(value).toMatch(/\.colors\.bg$/);
  });
});
