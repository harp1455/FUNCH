import type { CapacitorConfig } from '@capacitor/cli';

// The Android app wraps the same web build (dist/). The android/ folder is generated in CI
// (`npx cap add android`) and not committed; see .github/workflows/script-editor.yml.
const config: CapacitorConfig = {
  // A new id since the APK moved to a private signing key (GPT review A-01): the old app
  // (com.funch.scripteditor, "FUNCH 대본", public debug key) stays installed beside this one
  // until its scripts are moved over with a full backup. See README "APK 서명".
  appId: 'com.funch.scripts',
  appName: 'FUNCH 대본편집',
  webDir: 'dist',
};

export default config;
