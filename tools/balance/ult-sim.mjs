// Ultimate gauge balance: plays a hunt on AUTO with the game's own core rules (src/core; no Phaser,
// no browser; the run loop of tools/balance/sim.mjs, the same as battle-sim.mjs) for many seeds and
// every party size, and counts the ultimates fired. Ruling R9 of the battle-ultimate plan picks
// ultMax / ultGainAct / ultGainHit with it: a five-member party should see an ultimate in at least
// 90% of runs, and a solo party about one per battle or fewer.
//
//   node tools/balance/ult-sim.mjs                     # data/config.json's values, seeds 1-200
//   node tools/balance/ult-sim.mjs --act 30 --hit 15   # try other values (also --max, --seeds 1-500,
//                                                      # or any config value: --set ultGainHit=8)
//   node tools/balance/ult-sim.mjs --party taeho,ijun # one party by character ids: the hunt's win rate
//   node tools/balance/ult-sim.mjs --sweep             # act/hit pairs (step 5, --step) that give the
//                                                      # full party its target, the solo's fewest first
//   --run ch1_mujin --level 2 another hunt or level; --player tap|good another player than AUTO.
//   --levels taeho=3,ijun=3,mujin=1  a level each for the characters named (the rest at --level).
//
// Each run plays as the game does (sim.mjs playRun): the base pack, a new save's stats (or
// --level), the party the first n characters in pack order (or --party, by ids), one seeded rng
// (core/rng.ts) for the whole run, the opening pick, at each pick a card that completes a set step
// else the first dealt, the run's perks in each battle, hp and gauges carried with hpAfterBattle /
// ultAfterBattle, the rest between battles (restBetween). battle-sim.mjs prints the same gauge
// numbers for any player, augment and config value.
import { arg, flag, levelsFromArgs, measure, pack, playersFor, seedsFromArgs, setsFromArgs, setsLabel, tuningWith, ultsByBattle, warnLevelsOutside } from './sim.mjs';

/** R9's targets: a five-member party's share of runs with an ultimate, a solo party's ultimates per battle. */
const TARGET_FULL_RUNS = 0.9;
const TARGET_SOLO_PER_BATTLE = 1;

const runId = arg('run', 'ch1_hunt1');
if (!Object.hasOwn(pack.runs, runId)) throw new Error(`--run: unknown run '${runId}'`);
const { lo, hi } = seedsFromArgs();
const level = Number(arg('level', 1));
const levels = levelsFromArgs();
const playerName = arg('player', 'auto');
const order = Object.keys(pack.characters);
const sets = setsFromArgs();
const base = tuningWith(sets);
/** The largest party: every character in pack order, at most partyMax. */
const fullSize = Math.min(order.length, base.partyMax);

/** The tuning with --set and the three gauge values replaced. */
const tuningOf = (max, act, hit) => tuningWith({ ...sets, ultMax: max, ultGainAct: act, ultGainHit: hit });

/**
 * One party (a size: the first n characters; or ids) over every seed: runs with an ultimate,
 * ultimates per run and per battle fought (also by battle of the run), the most in one battle, runs won.
 */
function gauge(tuning, sizeOrParty) {
  const party = Array.isArray(sizeOrParty) ? sizeOrParty : order.slice(0, sizeOrParty);
  const player = playersFor(tuning)[playerName];
  if (!player) throw new Error(`--player: unknown player '${playerName}'`);
  const m = measure({ lo, hi, run: runId, party, level, levels, player, tuning });
  const battles = m.foughtAt.reduce((a, b) => a + b, 0);
  return { size: party.length, party, runs: m.runs, withUlt: m.ultRuns, perRun: m.ults / m.runs, perBattle: m.ults / battles, byBattle: ultsByBattle(m), most: m.most, won: m.win };
}

/** `--party a,b` as character ids; null without it. Unknown ids stop the run. */
const partyArg = arg('party', null)?.split(',') ?? null;
for (const id of partyArg ?? []) if (!Object.hasOwn(pack.characters, id)) throw new Error(`--party: unknown character '${id}'`);
if (partyArg) warnLevelsOutside(levels, partyArg);

const pct = (n, d) => `${Math.round((100 * n) / d)}%`;
const levelWords = levels ? `level ${level}, ${Object.entries(levels).map(([c, n]) => `${c} ${n}`).join(', ')}` : `level ${level}`;
const who = `${playerName === 'auto' ? 'AUTO' : playerName}, ${levelWords}, seeds ${lo}-${hi}${Object.keys(sets).length ? `, set ${setsLabel(sets)}` : ''}`;

const max = Number(arg('max', base.ultMax));
const act = Number(arg('act', base.ultGainAct)), hit = Number(arg('hit', base.ultGainHit));
if (partyArg) {
  // The hunt as a new game plays it: this party, win rate over the seeds.
  const m = gauge(tuningOf(max, act, hit), partyArg);
  const last = pack.runs[runId].battles.at(-1).map((e) => `${e} hp ${pack.enemies[e].base.hp}`).join(', ');
  console.log(`${runId}, ${who}, party ${partyArg.join(',')}: won ${m.won}/${m.runs} (${pct(m.won, m.runs)}); ` +
    `ultimates ${m.perRun.toFixed(2)} per run (b1/b2/b3 ${m.byBattle}); last battle: ${last}`);
} else if (flag('sweep')) {
  // Observations only: the pairs that give the full party its target, the solo party's fewest first.
  const step = Number(arg('step', 5));
  const found = [];
  for (let a = 0; a <= max; a += step) {
    for (let h = 0; h <= max; h += step) {
      const t = tuningOf(max, a, h);
      const full = gauge(t, fullSize);
      if (full.withUlt / full.runs >= TARGET_FULL_RUNS) found.push({ act: a, hit: h, full, solo: gauge(t, 1) });
    }
  }
  found.sort((x, y) => x.solo.perBattle - y.solo.perBattle || x.full.perBattle - y.full.perBattle || x.act + x.hit - (y.act + y.hit));
  console.log(`${runId}, ${who}, ultMax ${max}, step ${step}: ${found.length} act/hit pairs give the ` +
    `full party an ultimate in ≥ ${100 * TARGET_FULL_RUNS}% of runs; the 15 with the fewest solo ultimates per battle (target: about ${TARGET_SOLO_PER_BATTLE} or fewer), then the full party's fewest`);
  console.log('| ultGainAct | ultGainHit | full party: runs with an ultimate | full party: per battle | solo: per battle | solo: most in a battle |');
  console.log('|---|---|---|---|---|---|');
  for (const f of found.slice(0, 15)) {
    console.log(`| ${f.act} | ${f.hit} | ${f.full.withUlt}/${f.full.runs} (${pct(f.full.withUlt, f.full.runs)}) | ${f.full.perBattle.toFixed(2)} | ${f.solo.perBattle.toFixed(2)} | ${f.solo.most} |`);
  }
} else {
  const t = tuningOf(max, act, hit);
  console.log(`${runId}, ${who}; ultMax ${max}, ultGainAct ${act}, ultGainHit ${hit}`);
  console.log('| party | runs with ≥1 ultimate | ultimates per run | ultimates per battle | by battle of the run | most in a battle | runs won |');
  console.log('|---|---|---|---|---|---|---|');
  const rows = [];
  for (let size = 1; size <= fullSize; size++) {
    const m = gauge(t, size);
    rows.push(m);
    console.log(`| ${size} (${m.party.join(', ')}) | ${m.withUlt}/${m.runs} (${pct(m.withUlt, m.runs)}) | ${m.perRun.toFixed(2)} | ` +
      `${m.perBattle.toFixed(2)} | ${m.byBattle.replaceAll('/', ' / ')} | ${m.most} | ${m.won}/${m.runs} |`);
  }
  const full = rows[rows.length - 1], solo = rows[0];
  console.log(`R9 targets: full party ${pct(full.withUlt, full.runs)} of runs with an ultimate (target ≥ ${100 * TARGET_FULL_RUNS}%); ` +
    `solo ${solo.perBattle.toFixed(2)} ultimates per battle (target: about ${TARGET_SOLO_PER_BATTLE} or fewer)`);
}
