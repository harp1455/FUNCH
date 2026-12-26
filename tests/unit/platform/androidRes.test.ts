// Vitest: the Android shell's pictures and rules (design 2026-12-26 §3.1, §3.2, §3.9). No Android
// SDK builds here and CI's debug build does not look at how an icon is drawn, so this reads the
// committed files (a repo-consistency check, like tests/unit/ui/preview-sync.test.ts):
//   - every drawable, mipmap or xml a resource file or the manifest names is in the project, and a
//     picture is there at every density, in the size its density asks for;
//   - the launcher icon has its three layers, the start screen shows the icon, and the Capacitor
//     template's own icon and splash pictures are gone;
//   - the launch theme shows the mark on the navy and nothing else over it;
//   - the backup rules leave out the downloaded content and nothing else.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALPHA_LAYERS, DENSITIES, ICON_OUTPUTS, LAYERS, outputPath, pixels } from '../../../tools/icon/outputs.mjs';
import { layerProblem } from '../../../tools/icon/layerFile.mjs';

const root = resolve(__dirname, '../../..');
const MAIN = 'android/app/src/main';
const RES = `${MAIN}/res`;
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8');
const has = (p: string): boolean => existsSync(resolve(root, p));

/** Every file under res/, as paths from res/ (`mipmap-hdpi/ic_launcher.png`). */
const resFiles: string[] = readdirSync(resolve(root, RES), { withFileTypes: true })
  .filter(d => d.isDirectory())
  .flatMap(d => readdirSync(resolve(root, RES, d.name)).map(f => `${d.name}/${f}`));

/** The XML that can name a resource: the manifest and every XML file under res/. */
const xmlFiles: string[] = [`${MAIN}/AndroidManifest.xml`, ...resFiles.filter(f => f.endsWith('.xml')).map(f => `${RES}/${f}`)];

/** The `@drawable/x`, `@mipmap/x` and `@xml/x` each XML file names. */
function references(): { from: string; type: string; name: string }[] {
  return xmlFiles.flatMap(from => [...read(from).matchAll(/@(drawable|mipmap|xml)\/(\w+)/g)].map(m => ({ from, type: m[1], name: m[2] })));
}

/** The width and height a PNG file says it has (its IHDR chunk). */
function pngSize(path: string): { w: number; h: number } {
  const b = readFileSync(resolve(root, path));
  expect(b.subarray(1, 4).toString('latin1'), `${path} is a PNG`).toBe('PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/** Where a resource `type/name` is found: one file for every screen, or one picture per density. */
function found(type: string, name: string): { any: string[]; perDensity: string[] } {
  const any = resFiles.filter(f => new RegExp(`^${type}(-anydpi-v\\d+)?/${name}\\.\\w+$`).test(f));
  const perDensity = DENSITIES.map(d => `${type}-${d.name}/${name}.png`).filter(f => resFiles.includes(f));
  return { any, perDensity };
}

describe('Android resources', () => {
  it('has every drawable, mipmap and xml that the manifest or a resource file names, at every density', () => {
    const refs = references();
    expect(refs.map(r => `${r.type}/${r.name}`)).toEqual(expect.arrayContaining([
      'mipmap/ic_launcher', 'mipmap/ic_launcher_round', 'mipmap/ic_launcher_background', 'mipmap/ic_launcher_foreground',
      'mipmap/ic_launcher_monochrome', 'drawable/splash_mark', 'xml/backup_rules', 'xml/data_extraction_rules', 'xml/file_paths',
    ]));
    const missing = refs.filter(({ type, name }) => {
      const at = found(type, name);
      return at.any.length === 0 && at.perDensity.length !== DENSITIES.length;
    });
    expect(missing.map(r => `${r.from} names @${r.type}/${r.name}`)).toEqual([]);
  });

  it('has each generated picture at every density, in that density\'s size', () => {
    expect(DENSITIES.map(d => [d.name, d.scale])).toEqual([['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]);
    const wrong: string[] = [];
    for (const out of ICON_OUTPUTS) {
      for (const d of DENSITIES) {
        const path = `${RES}/${outputPath(out, d)}`;
        if (!has(path)) { wrong.push(`${path} is missing`); continue; }
        const { w, h } = pngSize(path), px = pixels(out, d);
        if (w !== px || h !== px) wrong.push(`${path} is ${w}x${h}, not ${px}x${px}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('generates the pictures the design lists, at the sizes Android gives them', () => {
    const table = Object.fromEntries(ICON_OUTPUTS.map(o => [`${o.type}/${o.name}`, o.dp]));
    expect(table).toEqual({
      'mipmap/ic_launcher_background': 108, 'mipmap/ic_launcher_foreground': 108, 'mipmap/ic_launcher_monochrome': 108,
      'mipmap/ic_launcher': 48, 'mipmap/ic_launcher_round': 48, 'drawable/splash_mark': 288,
    });
    // 108 dp layers: 108, 162, 216, 324, 432 px (design §3.2).
    expect(DENSITIES.map(d => pixels(ICON_OUTPUTS.find(o => o.name === 'ic_launcher_foreground')!, d))).toEqual([108, 162, 216, 324, 432]);
  });

  it('draws them from the layer files in tools/icon/src, each a 1024 x 1024 layer', () => {
    expect(Object.keys(LAYERS).sort()).toEqual(['background', 'foreground', 'monochrome']);
    expect(ALPHA_LAYERS).toEqual(['foreground', 'monochrome']);
    const problems = (Object.entries(LAYERS) as [string, string][])
      .map(([name, file]) => layerProblem(file, readFileSync(resolve(root, 'tools/icon/src', file)), { alpha: ALPHA_LAYERS.includes(name) }))
      .filter(Boolean);
    expect(problems).toEqual([]);
    // Every layer file is drawn somewhere, and nothing names a layer that is not in the table.
    const used = new Set(ICON_OUTPUTS.flatMap(o => o.layers as string[]));
    expect([...used].sort()).toEqual(Object.keys(LAYERS).sort());
    // No layer file is left over in the folder.
    expect(readdirSync(resolve(root, 'tools/icon/src')).sort()).toEqual((Object.values(LAYERS) as string[]).sort());
  });

  it('shows the icon as a circle on the start screen', () => {
    // The start screen shows the middle two thirds of splash_mark in a circle: the icon's own view.
    expect(ICON_OUTPUTS.find(o => o.name === 'splash_mark')?.layers).toEqual(['background', 'foreground']);
  });

  it('gives the launcher icon its three layers, the themed one included', () => {
    for (const name of ['ic_launcher', 'ic_launcher_round']) {
      const xml = read(`${RES}/mipmap-anydpi-v26/${name}.xml`);
      expect(/<background android:drawable="([^"]+)"/.exec(xml)?.[1]).toBe('@mipmap/ic_launcher_background');
      expect(/<foreground android:drawable="([^"]+)"/.exec(xml)?.[1]).toBe('@mipmap/ic_launcher_foreground');
      expect(/<monochrome android:drawable="([^"]+)"/.exec(xml)?.[1]).toBe('@mipmap/ic_launcher_monochrome');
    }
    const manifest = read(`${MAIN}/AndroidManifest.xml`);
    expect(manifest).toContain('android:icon="@mipmap/ic_launcher"');
    expect(manifest).toContain('android:roundIcon="@mipmap/ic_launcher_round"');
  });

  it('no longer carries the Capacitor template\'s icon layers and splash pictures', () => {
    expect(resFiles.filter(f => /\/splash\.png$/.test(f))).toEqual([]);
    expect(resFiles).not.toContain('drawable-v24/ic_launcher_foreground.xml');
    expect(resFiles).not.toContain('drawable/ic_launcher_background.xml');
    expect(resFiles).not.toContain('values/ic_launcher_background.xml');
    // Nothing is left in a folder that only held a template picture.
    expect(resFiles.filter(f => /^drawable-(land|port)-/.test(f))).toEqual([]);
  });

  it('starts on the navy with the icon, and covers it with no picture of its own', () => {
    const styles = read(`${RES}/values/styles.xml`);
    const launch = /<style name="AppTheme\.NoActionBarLaunch" parent="([^"]+)">([\s\S]*?)<\/style>/.exec(styles);
    expect(launch, 'the launch theme').not.toBeNull();
    expect(launch![1]).toBe('Theme.SplashScreen');
    expect(launch![2]).toContain('<item name="windowSplashScreenAnimatedIcon">@drawable/splash_mark</item>');
    expect(launch![2]).toContain('<item name="windowSplashScreenBackground">@color/funch_bg</item>');
    // android:background would be drawn by every view of the window, over the mark.
    expect(launch![2]).not.toMatch(/name="android:background"/);
    expect(read(`${MAIN}/AndroidManifest.xml`)).toContain('android:theme="@style/AppTheme.NoActionBarLaunch"');
  });

  it('keeps the downloaded content out of Android\'s backup, and only that', () => {
    const manifest = read(`${MAIN}/AndroidManifest.xml`);
    expect(manifest).toContain('android:allowBackup="true"');
    expect(manifest).toContain('android:fullBackupContent="@xml/backup_rules"');
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');
    const rules = (xml: string): string[] => [...xml.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(include|exclude)\b[^>]*>/g)].map(m => m[0].replace(/\s+/g, ' '));
    // Android 11 and older: one list for cloud backup and device transfer.
    expect(rules(read(`${RES}/xml/backup_rules.xml`))).toEqual(['<exclude domain="file" path="packs/"/>']);
    // Android 12 and newer: one list each.
    const extraction = read(`${RES}/xml/data_extraction_rules.xml`).replace(/<!--[\s\S]*?-->/g, '');
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(extraction);
      expect(body, `<${section}>`).not.toBeNull();
      expect(rules(body![1])).toEqual(['<exclude domain="file" path="packs/"/>']);
    }
  });

  it('leaves out the folder the content store really writes to', () => {
    // src/core/update.ts keeps everything it downloads under packs/<packId>/ of the app's files folder
    // (src/platform/fileStore.ts: Directory.Data, which Android's backup calls the "file" domain).
    expect(read('src/core/update.ts')).toMatch(/`packs\/\$\{/);
    expect(read('src/platform/fileStore.ts')).toMatch(/Directory\.Data\b/);
  });
});
