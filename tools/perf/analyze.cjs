// Battle frame-time analysis (tools/perf/README.md): turns one raw recording of battle-perf.cjs
// (window.__perf from instrument.js plus the driver's settings) into the summary numbers, and
// prints summaries side by side as a Markdown table. Pure functions of the recording; observations,
// not verdicts.
//
//   node tools/perf/analyze.cjs <raw.json>...             summary of each recording
//   node tools/perf/analyze.cjs --table <summary.json>...  the Markdown before/after table
'use strict';
const fs = require('fs');

/** Frame thresholds (ms): a frame over one 30 fps period, and over 50 ms (three 60 Hz frames). */
const OVER_A = 33.4, OVER_B = 50;

const sorted = a => [...a].sort((x, y) => x - y);
const quantile = (s, p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN);
const round = (x, k = 1) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);

/** n, p50, p95, max, and how many are over 33.4 ms and over 50 ms. */
function stats(values) {
  const s = sorted(values);
  return {
    n: s.length, p50: round(quantile(s, 0.5)), p95: round(quantile(s, 0.95)), max: round(s[s.length - 1]),
    o33: s.filter(x => x > OVER_A).length, o50: s.filter(x => x > OVER_B).length,
  };
}

/** A gap between Phaser steps longer than this (ms) is slow: one and a half 60 Hz frames (the in-game meter's line). */
const SLOW_GAP = 25;

/**
 * The game's own pace (F-01): the gaps between consecutive Phaser steps (prestep start to prestep
 * start) that both start inside the same one of `windows` (all steps when none are given) — steps
 * per second (the gaps over the time they cover, 1000 / the mean gap), p50 / p95 / p99 / max, and
 * the percent of gaps over 25 ms. The rAF frame rows measure the browser's callbacks; a game that
 * steps on every other or every fourth callback shows only here. Review F-04: the time between two
 * windows (between two fights) is never a gap, and both ends of a window count alike.
 */
function stepPace(steps, windows) {
  const starts = steps.map(s => s[0]);
  const windowOf = t => (windows ? windows.findIndex(([a, b]) => t >= a && t <= b) : 0);
  const gaps = [];
  for (let i = 1; i < starts.length; i++) {
    const w = windowOf(starts[i]);
    if (w >= 0 && windowOf(starts[i - 1]) === w) gaps.push(starts[i] - starts[i - 1]);
  }
  const covered = gaps.reduce((sum, g) => sum + g, 0);
  const s = sorted(gaps);
  return {
    n: gaps.length, perSec: covered > 0 ? round((1000 * gaps.length) / covered) : null,
    p50: round(quantile(s, 0.5)), p95: round(quantile(s, 0.95)), p99: round(quantile(s, 0.99)), max: round(s[s.length - 1]),
    slowPct: gaps.length ? round((100 * gaps.filter(g => g > SLOW_GAP).length) / gaps.length) : null,
  };
}

/** Index of the first rAF timestamp after `t`: the frame that `t`'s work was shown in. */
function frameAfter(frames, t) {
  let lo = 0, hi = frames.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (frames[mid] > t) hi = mid; else lo = mid + 1; }
  return lo;
}

/** The duration (ms) of the displayed frame that ran the work at `t`. */
function frameMsAt(frames, t) {
  const i = frameAfter(frames, t);
  return i > 0 ? frames[i] - frames[i - 1] : NaN;
}

/** The fight windows: each 전투 개시 band to its 승리 / 패배 band. */
function fightWindows(marks) {
  const out = [];
  let open = null;
  for (const m of marks) {
    if (m.n !== 'fx.banner') continue;
    if (m.a === '전투 개시') open = m.t;
    if ((m.a === '승리' || m.a === '패배') && open !== null) { out.push([open, m.t]); open = null; }
  }
  return out;
}

/**
 * The augment openings: each 승리 band to the driver's `-augment` phase (the pick has dealt and
 * waited 500 ms). Covers the band, building the pick over the won battle and its entrance.
 */
function augmentWindows(marks) {
  const out = [];
  let open = null;
  for (const m of marks) {
    if (m.n === 'fx.banner' && m.a === '승리') open = m.t;
    if (m.n === 'phase' && /-augment$/.test(m.a || '') && open !== null) { out.push([open, m.t]); open = null; }
  }
  return out;
}

/**
 * The ultimate cut-ins: each cut-in starting (Battle.cutin) to its hit having landed — the
 * ultimate's impact plus `tailMs` (its hit-stop and shake). Older builds have none.
 */
function cutinWindows(marks, tailMs = 400) {
  const out = [];
  let open = null;
  for (const m of marks) {
    if (m.n === 'Battle.cutin') open = m.t;
    if (m.n === 'Battle.impact' && m.a === 'ultimate' && open !== null) { out.push([open, m.t + tailMs]); open = null; }
  }
  return out;
}

/** Frame durations (and whether a driver poll ran in the frame) inside the windows. */
function framesIn(d, windows) {
  const polls = d.marks.filter(m => m.n === 'driver.poll').map(m => m.t);
  const out = [];
  for (const [a, b] of windows) {
    const f = d.frames.filter(t => t >= a && t <= b);
    for (let i = 1; i < f.length; i++) out.push({ ms: f[i] - f[i - 1], poll: polls.some(t => t >= f[i - 1] && t < f[i]) });
  }
  return out;
}

/** Each distinct frame that ran a mark matching `pred`: its duration (one entry per frame). */
function momentFrames(d, pred) {
  const seen = new Set(), out = [];
  for (const m of d.marks) {
    if (!pred(m)) continue;
    const i = frameAfter(d.frames, m.t);
    if (i <= 0 || seen.has(i)) continue;
    seen.add(i);
    out.push(d.frames[i] - d.frames[i - 1]);
  }
  return out;
}

/**
 * Enemy turns: from the turn passing to the enemies (turnBand 'enemy') to control coming back to
 * the allies — the player's turn opening (awaiting.on), an ally acting (AUTO), or the battle
 * ending. Each turn's total ms and the enemy actions in it.
 */
function enemyTurns(marks) {
  const out = [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m.n !== 'Battle.turnBand' || m.a !== 'enemy') continue;
    let hits = 0, end = null;
    for (let j = i + 1; j < marks.length; j++) {
      const k = marks[j];
      if (k.n === 'Battle.play' && k.a === 'enemy') hits++;
      if (k.n === 'awaiting.on' || (k.n === 'Battle.play' && k.a === 'ally') || k.n === 'Battle.finish') { end = k; break; }
    }
    if (end && end.n !== 'Battle.finish' && hits > 0) out.push({ ms: end.t - m.t, hits });
  }
  return out;
}

/** AUTO ally cadence: ms between one ally action and the next when nothing else came between. */
function autoAllyGaps(marks) {
  const out = [];
  let last = null;
  for (const m of marks) {
    if (!/-auto$/.test(m.ph || '')) { last = null; continue; }
    if (m.n === 'Battle.turnBand' || m.n === 'Battle.finish' || (m.n === 'Battle.play' && m.a === 'enemy')) { last = null; continue; }
    if (m.n === 'Battle.play' && m.a === 'ally') { if (last !== null) out.push(m.t - last); last = m.t; }
  }
  return out;
}

/**
 * Popups: how far a number popup already is along its whole path on its first visible frame (0 =
 * it shows where it was made; high = it appears already risen), and the largest single-frame
 * step of its path (a teleport mid-way), both as a percent of its whole travel. A popup is followed
 * from the frame it was made (alpha 0 included) by its depth and text.
 */
function popupSteps(track) {
  const series = {};
  for (const [t, sc, depth, , x, y, alpha, text] of track) {
    if (sc !== 'Battle' || depth < 50 || depth >= 60 || !/\d/.test(text)) continue;
    (series[`${depth}|${text}`] = series[`${depth}|${text}`] || []).push([t, x, y, alpha]);
  }
  const first = [], max = [];
  for (const s of Object.values(series)) {
    let run = [s[0]];
    const runs = [];
    for (let i = 1; i < s.length; i++) { if (s[i][0] - s[i - 1][0] > 120 || Math.hypot(s[i][1] - s[i - 1][1], s[i][2] - s[i - 1][2]) > 200) { runs.push(run); run = []; } run.push(s[i]); }
    runs.push(run);
    for (const r of runs) {
      const shown = r.findIndex(p => p[3] > 0);
      if (r.length < 3 || shown < 0) continue;
      const steps = r.map((p, i) => (i ? Math.hypot(p[1] - r[i - 1][1], p[2] - r[i - 1][2]) : 0));
      const total = steps.reduce((a, b) => a + b, 0);
      if (total <= 0) continue;
      first.push((100 * steps.slice(0, shown + 1).reduce((a, b) => a + b, 0)) / total);
      max.push((100 * Math.max(...steps.slice(shown + 1))) / total);
    }
  }
  return { first, max };
}

/** Object churn per action (one Battle.play to the next). */
function churnPerAction(marks) {
  const plays = marks.filter(m => m.n === 'Battle.play' || m.n === 'Battle.finish');
  const per = [];
  for (let i = 0; i < plays.length - 1; i++) {
    if (plays[i].n !== 'Battle.play') continue;
    const a = plays[i].t, b = plays[i + 1].t;
    const c = n => marks.filter(m => m.t >= a && m.t < b && m.n === n).length;
    per.push({ text: c('add.text'), graphics: c('add.graphics'), destroy: c('GameObject.destroy'), updateText: c('Text.updateText'), upload: c('gl.texImage2D') });
  }
  if (!per.length) return null;
  const avg = k => round(per.reduce((s, p) => s + p[k], 0) / per.length);
  return { n: per.length, text: avg('text'), graphics: avg('graphics'), destroy: avg('destroy'), updateText: avg('updateText'), upload: avg('upload') };
}

/**
 * The summary numbers of one raw recording. Throws when the recording has no Phaser steps: the
 * instrument never hooked the game (F-02), and the rAF rows alone would look like a smooth game.
 */
function summarize(d) {
  if (!d.steps || d.steps.length === 0) {
    throw new Error('no Phaser steps in this recording: instrument.js never hooked the game (inject it before the game starts, or into a build that sets window.__phaserGame; tools/perf/README.md)');
  }
  const ph = d.marks.filter(m => m.n === 'phase');
  const start = (ph.find(m => /^b1-enter/.test(m.a)) || ph[0]).t;
  const marks = d.marks.filter(m => m.t >= start);
  const fights = framesIn(d, fightWindows(marks));
  const at = pred => stats(momentFrames({ ...d, marks }, pred));
  const idlePh = new Set(ph.filter(m => /-wait$/.test(m.a)).map(m => m.a));
  const idleSteps = d.steps.filter((s, i) => { const p = ph.filter(m => m.t <= s[0]).pop(); return p && idlePh.has(p.a); }).map(s => s[1] - s[0]);
  const idleFrames = [], idleWindows = [];
  for (let i = 0; i < ph.length; i++) {
    if (!idlePh.has(ph[i].a)) continue;
    const a = ph[i].t, b = ph[i + 1] ? ph[i + 1].t : Infinity;
    idleWindows.push([a, Number.isFinite(b) ? b : d.frames[d.frames.length - 1]]);
    const f = d.frames.filter(t => t >= a && t < b);
    for (let j = 1; j < f.length; j++) idleFrames.push(f[j] - f[j - 1]);
  }
  const js = d.steps.filter(s => s[0] >= start).map(s => s[1] - s[0]);
  const et = enemyTurns(marks);
  const opening = framesIn(d, augmentWindows(marks)), quiet = opening.filter(f => !f.poll).map(f => f.ms);
  const cs = d.cmdSamples.filter(c => c.t >= start && /Battle/.test(c.scenes));
  const cut = framesIn(d, cutinWindows(marks)), cutQuiet = cut.filter(f => !f.poll).map(f => f.ms);
  return {
    label: d.label, rate: d.rate, clamp: d.clamp, vp: d.vp, build: d.build, battles: d.battles, allies: d.allies ?? null, renderer: d.renderer,
    fightSteps: stepPace(d.steps, fightWindows(marks)),
    idleSteps: stepPace(d.steps, idleWindows),
    fight: { ...stats(fights.map(f => f.ms)), o33NoPoll: fights.filter(f => !f.poll && f.ms > OVER_A).length, o50NoPoll: fights.filter(f => !f.poll && f.ms > OVER_B).length },
    js: stats(js),
    impact: at(m => m.n === 'fx.popup'),
    skillTap: at(m => m.n === 'Battle.tapSkill'),
    play: at(m => m.n === 'Battle.play'),
    turnBand: at(m => m.n === 'Battle.turnBand'),
    battleCreate: at(m => m.n === 'Battle.create'),
    augment: at(m => m.n === 'Augment.create'),
    cutinStart: at(m => m.n === 'Battle.cutin'),
    cutinLand: at(m => m.n === 'Battle.impact' && m.a === 'ultimate'),
    cutin: { ...stats(cut.map(f => f.ms)), o33NoPoll: cutQuiet.filter(x => x > OVER_A).length, o50NoPoll: cutQuiet.filter(x => x > OVER_B).length, skipped: marks.filter(m => m.n === 'cutin.end' && m.a === 'skipped').length },
    augmentOpen: { ...stats(opening.map(f => f.ms)), o33NoPoll: quiet.filter(x => x > OVER_A).length, o50NoPoll: quiet.filter(x => x > OVER_B).length, maxNoPoll: round(Math.max(...quiet)) },
    idle: { jsP50: round(quantile(sorted(idleSteps), 0.5), 2), jsP95: round(quantile(sorted(idleSteps), 0.95), 2), raf: stats(idleFrames) },
    enemyTurn: { n: et.length, msP50: round(quantile(sorted(et.map(e => e.ms)), 0.5), 0), perHitP50: round(quantile(sorted(et.map(e => e.ms / e.hits)), 0.5), 0) },
    autoAlly: { n: autoAllyGaps(marks).length, msP50: round(quantile(sorted(autoAllyGaps(marks)), 0.5), 0) },
    popupFirstPct: stats(popupSteps(d.track || []).first),
    popupMaxStepPct: stats(popupSteps(d.track || []).max),
    churn: churnPerAction(marks),
    census: cs.length ? { cmdsMax: Math.max(...cs.map(c => c.cmds)), objsMax: Math.max(...cs.map(c => c.objs)), textsMax: Math.max(...cs.map(c => c.texts)) } : null,
    errors: (d.errors || []).filter(e => !/GPU stall/.test(e)),
  };
}

/** The before/after Markdown table of summaries (one column per summary). */
function table(sums) {
  const v = (x, f) => (x === null || x === undefined || Number.isNaN(x) ? '-' : f ? f(x) : String(x));
  const rows = [
    ['CPU throttle', s => `${s.rate}x`],
    ['canvas (GPU-light clamp) / allies in battle', s => `${s.clamp > 1 ? `1/${s.clamp} per axis` : 'full size'} / ${v(s.allies)}`],
    ['fight steps per second', s => (s.fightSteps ? v(s.fightSteps.perSec) : '-')],
    ['fight step gap p50 / p95 / p99 / max (ms)', s => (s.fightSteps ? `${v(s.fightSteps.p50)} / ${v(s.fightSteps.p95)} / ${v(s.fightSteps.p99)} / ${v(s.fightSteps.max)}` : '-')],
    ['fight step gaps over 25 ms (%)', s => (s.fightSteps ? v(s.fightSteps.slowPct) : '-')],
    ['idle step gap p95 / max (ms)', s => (s.idleSteps ? `${v(s.idleSteps.p95)} / ${v(s.idleSteps.max)}` : '-')],
    ['fight frames (n)', s => v(s.fight.n)],
    ['fight frames >33 ms / >50 ms', s => `${s.fight.o33} / ${s.fight.o50}`],
    ['  same, without driver-poll frames', s => `${s.fight.o33NoPoll} / ${s.fight.o50NoPoll}`],
    ['fight rAF p95 / max (ms)', s => `${v(s.fight.p95)} / ${v(s.fight.max)}`],
    ['impact frame p50 / max (ms)', s => `${v(s.impact.p50)} / ${v(s.impact.max)}`],
    ['impact frames >33 / >50 (of n)', s => `${s.impact.o33} / ${s.impact.o50} (of ${s.impact.n})`],
    ['skill-tap frame p50 / max (ms)', s => `${v(s.skillTap.p50)} / ${v(s.skillTap.max)}`],
    ['action-start frame p50 / max (ms)', s => `${v(s.play.p50)} / ${v(s.play.max)}`],
    ['turn-band frame p50 / max (ms)', s => `${v(s.turnBand.p50)} / ${v(s.turnBand.max)}`],
    ['augment-over-battle frame (ms, max)', s => v(s.augment.max)],
    ['augment opening frames (n)', s => (s.augmentOpen ? v(s.augmentOpen.n) : '-')],
    ['augment opening frames >33 / >50 ms', s => (s.augmentOpen ? `${s.augmentOpen.o33} / ${s.augmentOpen.o50}` : '-')],
    ['  same, without driver-poll frames', s => (s.augmentOpen ? `${s.augmentOpen.o33NoPoll} / ${s.augmentOpen.o50NoPoll}` : '-')],
    ['augment opening frame max / without poll (ms)', s => (s.augmentOpen ? `${v(s.augmentOpen.max)} / ${v(s.augmentOpen.maxNoPoll)}` : '-')],
    ['cut-ins (n, start to hit landed)', s => (s.cutinStart ? v(s.cutinStart.n) : '-')],
    ['cut-in start frame p50 / max (ms)', s => (s.cutinStart ? `${v(s.cutinStart.p50)} / ${v(s.cutinStart.max)}` : '-')],
    ['cut-in land frame p50 / max (ms)', s => (s.cutinLand ? `${v(s.cutinLand.p50)} / ${v(s.cutinLand.max)}` : '-')],
    ['cut-in frames >33 / >50 ms (of n)', s => (s.cutin ? `${s.cutin.o33} / ${s.cutin.o50} (of ${s.cutin.n})` : '-')],
    ['  same, without driver-poll frames', s => (s.cutin ? `${s.cutin.o33NoPoll} / ${s.cutin.o50NoPoll}` : '-')],
    ['cut-in frame p95 / max (ms)', s => (s.cutin ? `${v(s.cutin.p95)} / ${v(s.cutin.max)}` : '-')],
    ['idle JS/step p50 / p95 (ms)', s => `${v(s.idle.jsP50)} / ${v(s.idle.jsP95)}`],
    ['enemy turn p50 (ms, band to control back)', s => v(s.enemyTurn.msP50)],
    ['enemy turn per enemy hit p50 (ms)', s => v(s.enemyTurn.perHitP50)],
    ['AUTO ally action p50 (ms)', s => v(s.autoAlly.msP50)],
    ['popup risen on 1st visible frame p50 / max (% of travel)', s => `${v(s.popupFirstPct.p50)} / ${v(s.popupFirstPct.max)}`],
    ['popup largest frame step p50 / max (% of travel)', s => `${v(s.popupMaxStepPct.p50)} / ${v(s.popupMaxStepPct.max)}`],
    ['per action: Text made / re-rendered / uploads', s => (s.churn ? `${s.churn.text} / ${s.churn.updateText} / ${s.churn.upload}` : '-')],
    ['Graphics commands (max)', s => (s.census ? v(s.census.cmdsMax) : '-')],
  ];
  const head = `| metric | ${sums.map(s => s.label).join(' | ')} |`;
  const sep = `|---|${sums.map(() => '---').join('|')}|`;
  return [head, sep, ...rows.map(([name, f]) => `| ${name} | ${sums.map(s => f(s)).join(' | ')} |`)].join('\n');
}

module.exports = { stats, stepPace, frameAfter, frameMsAt, fightWindows, augmentWindows, cutinWindows, enemyTurns, autoAllyGaps, popupSteps, summarize, table };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === '--table') {
    console.log(table(args.slice(1).map(f => JSON.parse(fs.readFileSync(f, 'utf8')))));
  } else {
    for (const f of args) console.log(JSON.stringify(summarize(JSON.parse(fs.readFileSync(f, 'utf8'))), null, 2));
  }
}
