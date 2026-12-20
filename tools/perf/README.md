# tools/perf — battle frame-time measurement

Plays the same hunt in the single-file build at several CPU throttles and records every displayed
frame, Phaser's per-step JS time and the battle's moments (impact, skill tap, turn band, augment
overlay, the player's turn opening). It prints the numbers the battle feel pass is judged by.

Run it (one browser per throttle; about a minute at 1×, two to three at 6×):

```sh
npm run build:single
node tools/perf/battle-perf.cjs --label after --rates 1,4,6
```

To compare two builds, measure each with the same settings and print the summaries side by side:

```sh
cp dist-single/index.html /tmp/base.html          # the build before the change
node tools/perf/battle-perf.cjs --label base --build /tmp/base.html
node tools/perf/analyze.cjs --table tools/perf/out/base-6x.summary.json tools/perf/out/after-6x.summary.json
```

Recordings go to `tools/perf/out/` (git-ignored): `<label>-<rate>x.json` is the raw recording,
`<label>-<rate>x.summary.json` its summary. `node tools/perf/analyze.cjs <raw.json>` re-summarises a
recording.

## What it does

- `instrument.js` is injected before the game bundle. It logs every rAF frame, Phaser's
  prestep → postrender time, WebGL texture uploads, game-object creation and destruction, Text
  re-renders, and wraps the battle scene's methods (`play`, `turnBand`, `tapSkill`, `refresh`, …)
  and the effects (`fx.popup`, `fx.banner`, …). A method that does not exist is skipped, so old and
  new builds are measured the same way. Paste it into a device's DevTools console
  (debug APK → `chrome://inspect`) before a battle to get the same counters there.
- `battle-perf.cjs` drives the game: a save with five characters in the party (`--party <n>`: the
  first n), `?seed=1`, 출격 → 출격 → 다음 전투, then in each battle three player turns (wait 600 ms,
  tap the first usable skill, then the first living enemy; `--manual <n>`) and, once the last of
  them has played out, AUTO at 1× (`--speed 2`: at 2×), the first augment card between battles.
  AUTO stays on into the next battle (the run keeps it). The seed fixes every roll, so every build
  and throttle plays the same fight.
- The ultimate cut-in: the five-member party wins before any gauge is full, so measure it with
  `--party 1` (kai alone; AUTO uses the full gauge's ultimate in the longer fights):

  ```sh
  node tools/perf/battle-perf.cjs --label ult --rates 6 --party 1
  node tools/perf/battle-perf.cjs --label ult-auto2x --rates 6 --party 1 --manual 0 --speed 2
  ```
- Defaults: phone viewport (CSS 923×415 at DPR 2.6 with touch, a 2400×1080 phone), CDP
  `Emulation.setCPUThrottlingRate` 1, 4 and 6 from the lobby on, and the GPU-light mode
  `?perfclamp=4`: the canvas backing store is 1/4 per axis while Phaser sees its own size, so
  software WebGL (SwiftShader) is not the bottleneck and the frame pacing shows main-thread cost.
  `--clamp 0` measures full resolution (SwiftShader fill-bound: not a phone).
- The browser is `--browser`, else `PAGE_SHOT_BROWSER`, else what `.claude/scripts/page-shot.sh
  --which` finds. Use the same browser for both sides of a comparison.

## Reading the summary

| row | meaning |
|---|---|
| fight frames >33 / >50 | displayed frames longer than 33.4 / 50 ms between each 전투 개시 band and its 승리 band |
| … without driver-poll frames | the same, leaving out frames in which the driver read `window.game.state` (harness cost) |
| impact frame | the frame that ran the first number popup of each hit (one per frame) |
| augment-over-battle frame | the frame that ran `Augment.create`, with the won battle in view |
| augment opening frames | every displayed frame from the 승리 band to the pick dealt and waiting (the driver's `-augment` phase, 500 ms after the pick is ready): the band, building the pick and its entrance; also without the driver's poll frames |
| cut-in start / land frame | the frame that started an ultimate's cut-in (`Battle.cutin`), and the frame its hit landed in (`Battle.impact` marked `ultimate`) |
| cut-in frames | every displayed frame from a cut-in starting to 400 ms after its hit landed (the hit-stop and the big shake); also without the driver's poll frames |
| idle JS/step | Phaser's step time while the board waits for the player's tap (nothing animating) |
| enemy turn | from 적의 차례 starting to the player being able to act again; per enemy hit = divided by the enemy actions in it |
| AUTO ally action | from one ally action starting to the next when nothing else comes between |
| popup risen on 1st visible frame | how far along its path a number popup already is on its first visible frame (0 = it shows where it was made) |
| popup largest frame step | the longest single-frame jump of a popup, as a share of its whole path |

CDP throttling slows the page's main thread only, not the GPU or the compositor; how 4× and 6×
map to a phone is a judgment (a mid-range phone in a WebView is roughly 3–5× slower than a
desktop core, a low-end one 6–10×). The numbers are observations; read them against each other.
