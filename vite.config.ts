// npm run build        -> dist/: the folder build, for shipping (itch.io, a website)
// npm run build:single -> dist-single/index.html: one file with everything
//                         inlined, which every check opens from disk
// Vitest reads the test block; Playwright has its own config.
import { execSync } from 'node:child_process';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { hideText } from './src/core/obscure';

/** The commit being built, shown by the frame meter: CI's GITHUB_SHA, else git, else 'local'. */
function buildId(): string {
  const sha = process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'local';
  }
}

/**
 * Phaser 4.2.1's batch shader picks a sprite's texture with `outTexDatum == float(n)`, on a value
 * interpolated across the quad. Where the interpolation is a hair off (rotated quads on SwiftShader;
 * any GPU may do it) no texture matches and that part of the sprite is not drawn: tilted numbers and
 * slumped enemies had pieces missing. Rounding it to the texture it means draws them whole. Fails the
 * build when Phaser's text no longer matches, so an upgrade does not lose the fix silently.
 */
function wholeSprites(): Plugin {
  return {
    name: 'phaser-whole-sprites',
    transform(code, id) {
      if (!/[\\/]phaser(\.esm)?\.js/.test(id) || !code.includes('outTexDatum')) return null;
      const n = code.split('outTexDatum ==').length - 1;
      if (n < 2) throw new Error('phaser-whole-sprites: the texture pick in Phaser has changed; check vite.config.ts');
      return { code: code.replaceAll('outTexDatum ==', 'floor(outTexDatum + 0.5) ==').replaceAll('float texId = outTexDatum', 'float texId = floor(outTexDatum + 0.5)'), map: null };
    },
  };
}

export default defineConfig(({ mode }) => ({
  // Relative paths, so the build works from any folder, itch.io included.
  base: './',
  // Assets are imported in the code (new URL('../assets/x.png', import.meta.url)),
  // so Vite hashes them and the single file inlines them. A public folder would
  // not be inlined, so there is none.
  publicDir: false,
  plugins: mode === 'single' ? [wholeSprites(), viteSingleFile()] : [wholeSprites()],
  define: {
    __FUNCH_BUILD__: JSON.stringify(buildId()),
    // The APK workflow's run number (the APK's versionCode), shown on the title; 0 outside CI.
    __FUNCH_BUILD_NUMBER__: JSON.stringify(Number(process.env.FUNCH_BUILD_NUMBER ?? 0) || 0),
    // The distribution server's root (the APK workflow passes the R2_PUBLIC_URL secret), scrambled so
    // the built files hold no plain address (src/core/obscure.ts); '' elsewhere, which turns content
    // updates off. Never written into the repository (src/core/distribution.ts).
    __FUNCH_CONTENT_ROOT__: JSON.stringify(hideText((process.env.FUNCH_CONTENT_ROOT ?? '').trim())),
  },
  // The game's page only: other pages in the project (one-shots in prototypes/)
  // are not scanned for packages.
  optimizeDeps: { entries: ['index.html'] },
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    emptyOutDir: true,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
}));
