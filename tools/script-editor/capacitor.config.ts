import type { CapacitorConfig } from '@capacitor/cli';

// The Android app wraps the same web build (dist/). The android/ folder is generated in CI
// (`npx cap add android`) and not committed; see .github/workflows/script-editor.yml.
const config: CapacitorConfig = {
  appId: 'com.funch.scripteditor',
  appName: 'FUNCH 대본',
  webDir: 'dist',
};

export default config;
