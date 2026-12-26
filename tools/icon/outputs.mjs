// What `npm run icon` draws (tools/icon/build.mjs) and where it goes under android/app/src/main/res:
// the list alone, with no browser, so the build and the unit test that checks the committed
// pictures (tests/unit/platform/androidRes.test.ts) read the same table.

/**
 * The layer files in tools/icon/src, each 1024 x 1024 (an SVG, or a PNG or WebP picture: see
 * tools/icon/layerFile.mjs): the three layers of the Android adaptive icon. The icon is 태호 in a
 * white sticker outline (the user's pick, 2026-12-26; docs/handoff/10-app-icon.md), so the
 * foreground and the one-colour themed layer are pictures.
 */
export const LAYERS = {
  background: 'background.svg',
  foreground: 'foreground.webp',
  monochrome: 'monochrome.webp',
};

/**
 * The layers that must be see-through outside their shape: the foreground is drawn over the
 * background, and the themed icon uses only the monochrome layer's alpha. A picture file for one of
 * them must carry alpha (tools/icon/layerFile.mjs layerProblem).
 */
export const ALPHA_LAYERS = ['foreground', 'monochrome'];

/** Android's screen densities: the folder suffix and how many pixels one dp is. */
export const DENSITIES = [
  { name: 'mdpi', scale: 1 },
  { name: 'hdpi', scale: 1.5 },
  { name: 'xhdpi', scale: 2 },
  { name: 'xxhdpi', scale: 3 },
  { name: 'xxxhdpi', scale: 4 },
];

/**
 * Every picture, one per density. `type` and `name` are its resource (`@mipmap/ic_launcher`), `dp`
 * its side, `layers` the layer files drawn bottom to top.
 * - view 'layer': the whole layer. A launcher shows the middle two thirds of it (72 of 108 dp);
 *   the start screen shows the middle two thirds of its 288 dp picture inside a circle, so drawn
 *   from the icon's background and foreground it shows the icon as a circle.
 * - view 'icon': those middle two thirds only, cut to `shape`: what a launcher without adaptive
 *   icons would show. minSdk is 26, so these are never picked; they are drawn so that no
 *   template picture stays in the APK.
 */
export const ICON_OUTPUTS = [
  { type: 'mipmap', name: 'ic_launcher_background', dp: 108, layers: ['background'], view: 'layer' },
  { type: 'mipmap', name: 'ic_launcher_foreground', dp: 108, layers: ['foreground'], view: 'layer' },
  { type: 'mipmap', name: 'ic_launcher_monochrome', dp: 108, layers: ['monochrome'], view: 'layer' },
  { type: 'mipmap', name: 'ic_launcher', dp: 48, layers: ['background', 'foreground'], view: 'icon', shape: 'rounded' },
  { type: 'mipmap', name: 'ic_launcher_round', dp: 48, layers: ['background', 'foreground'], view: 'icon', shape: 'circle' },
  { type: 'drawable', name: 'splash_mark', dp: 288, layers: ['background', 'foreground'], view: 'layer' },
];

/**
 * The side of `output` at `density`, in pixels.
 * @example pixels(ICON_OUTPUTS[1], DENSITIES[4]) // 432: the 108 dp foreground at xxxhdpi
 */
export function pixels(output, density) {
  return Math.round(output.dp * density.scale);
}

/**
 * The file of `output` at `density`, from the res folder.
 * @example outputPath(ICON_OUTPUTS[5], DENSITIES[0]) // 'drawable-mdpi/splash_mark.png'
 */
export function outputPath(output, density) {
  return `${output.type}-${density.name}/${output.name}.png`;
}
