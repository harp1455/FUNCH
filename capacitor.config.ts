import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.funch.game',
  appName: 'FUNCH',
  webDir: 'dist',
  // The WebView's colour until the page paints: data/theme.json colors.bg, the same navy as the
  // Android window before it (res/values/colors.xml) and the page after it (index.html).
  // tests/unit/platform/bootColors.test.ts keeps the four equal.
  backgroundColor: '#080E1C',
};

export default config;
