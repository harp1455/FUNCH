import { defineConfig } from 'vitest/config';

// base './' so the same build works under GitHub Pages (/FUNCH/) and inside the Capacitor WebView.
// Routing is hash-only (#/doc/<id>), so no server rewrites are needed.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 0 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
