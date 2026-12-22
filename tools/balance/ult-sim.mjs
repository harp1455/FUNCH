// Ultimate gauge balance: plays a hunt on AUTO with the game's own core rules (src/core; no Phaser,
// no browser) for many seeds and every party size, and counts the ultimates fired. Ruling R9 of the
// battle-ultimate plan picks ultMax / ultGainAct / ultGainHit with it: a five-member party should
// see an ultimate in at least 90% of runs, and a solo party about one per battle or fewer.
//
//   node tools/balance/ult-sim.mjs                     # data/config.json's values, seeds 1-200
//   node tools/balance/ult-sim.mjs --act 30 --hit 15   # try other values (also --max, --seeds 1-500)
//   node tools/balance/ult-sim.mjs --party taeho,ijun # one party by character ids: the hunt's win rate
//   node tools/balance/ult-sim.mjs --sweep             # act/hit pairs (step 5, --step) that give the
//                                                      # full party its target, the solo's fewest first
//
// Each run plays as the game does on AUTO: the base pack, a new save's base stats, the party the
// first n characters in pack order (or --party, by ids), one seeded rng (core/rng.ts) for the
// whole run, autoAct until each battle ends, the first augment on offer taken, hp and gauges
// carried with hpAfterBattle / ultAfterBattle.
import { register } from 'node:module';

register('./core-loader.mjs', import.meta.url);
const core = (p) => import(new URL(`../../src/core/${p}.ts`, import.meta.url).href);
const { makeRng } = await core('rng');
const { loadBasePack } = await core('content');
const { newProgress } = await core('progress');
const { tuningFrom } = await core('tuning');
const { startBattle } = await core('battle');
const { autoAct } = await core('battleAuto');
const { startRun, alliesFor, onBattleEnd, pickAugment, hpAfterBattle, ultAfterBattle } = await core('run');
const config = (await import(new URL('../../data/config.json', import.meta.url).href)).default;

/** R9's targets: a five-member party's share of runs with an ultimate, a solo party's ultimates per battle. */
const TARGET_FULL_RUNS = 0.9;
const TARGET_SOLO_PER_BATTLE = 1;

/** `--name value` from the command line, else `fallback`. */
function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const pack = loadBasePack();
const runId = arg('run', 'ch1_hunt1');
const [seedLo, seedHi] = arg('seeds', '1-200').split('-').map(Number);
const order = Object.keys(pack.characters);
/** The largest party: every character in pack order, at most partyMax. */
const fullSize = Math.min(order.length, config.partyMax.value);

/** The game's tuning with the three gauge values replaced. */
function tuningWith(max, act, hit) {
  return tuningFrom({ ...config, ultMax: { value: max }, ultGainAct: { value: act }, ultGainHit: { value: hit } });
}

/** Plays one run on AUTO; returns its result and the ultimates fired in each battle it fought. */
function playRun(tuning, party, seed) {
  const rng = makeRng(seed);
  const progress = newProgress(pack, tuning);
  let rs = startRun(runId, party, pack, rng, tuning);
  const perBattle = [];
  while (rs.status === 'battle') {
    const allies = alliesFor(rs, progress, pack);
    if (allies.length === 0) {
      rs = onBattleEnd(rs, 'lose', {}, pack, rng);
      break;
    }
    let s = startBattle(allies, pack.runs[runId].battles[rs.index], pack, rng, tuning);
    for (let steps = 0; s.result === 'ongoing'; steps++) {
      if (steps > 10000) throw new Error(`seed ${seed}: battle ${rs.index} did not end`);
      s = autoAct(s, pack, rng, tuning);
    }
    perBattle.push(s.log.filter((e) => e.t === 'ultimate').length);
    const units = s.units.filter((u) => u.side === 'ally');
    rs = onBattleEnd(rs, s.result === 'win' ? 'win' : 'lose', hpAfterBattle(rs, units), pack, rng, ultAfterBattle(rs, units));
    if (rs.status === 'pick') rs = pickAugment(rs, rs.offer[0], pack);
  }
  return { won: rs.status === 'won', perBattle };
}

/**
 * One party size over every seed: runs with an ultimate, ultimates per run and per battle fought
 * (also by battle of the run), the most in one battle, runs won.
 */
function measure(tuning, sizeOrParty) {
  const party = Array.isArray(sizeOrParty) ? sizeOrParty : order.slice(0, sizeOrParty);
  const size = party.length;
  const nth = pack.runs[runId].battles.map(() => ({ ults: 0, fought: 0 }));
  let withUlt = 0, ults = 0, battles = 0, most = 0, won = 0;
  for (let seed = seedLo; seed <= seedHi; seed++) {
    const r = playRun(tuning, party, seed);
    const n = r.perBattle.reduce((a, b) => a + b, 0);
    if (n > 0) withUlt += 1;
    ults += n;
    battles += r.perBattle.length;
    r.perBattle.forEach((k, i) => { nth[i].ults += k; nth[i].fought += 1; });
    most = Math.max(most, ...r.perBattle);
    if (r.won) won += 1;
  }
  const runs = seedHi - seedLo + 1;
  const byBattle = nth.map((b) => (b.fought > 0 ? b.ults / b.fought : 0));
  return { size, party, runs, withUlt, perRun: ults / runs, perBattle: ults / battles, byBattle, most, won };
}

/** `--party a,b` as character ids; null without it. Unknown ids stop the run. */
const partyArg = arg('party', null)?.split(',') ?? null;
for (const id of partyArg ?? []) if (!(id in pack.characters)) throw new Error(`--party: unknown character '${id}'`);

const pct = (n, d) => `${Math.round((100 * n) / d)}%`;

const max = Number(arg('max', config.ultMax.value));
if (partyArg) {
  // The shipped hunt as a new game plays it: this party on AUTO, win rate over the seeds.
  const t = tuningWith(max, Number(arg('act', config.ultGainAct.value)), Number(arg('hit', config.ultGainHit.value)));
  const m = measure(t, partyArg);
  const last = pack.runs[runId].battles.at(-1).map((e) => `${e} hp ${pack.enemies[e].base.hp}`).join(', ');
  console.log(`${runId}, AUTO, seeds ${seedLo}-${seedHi}, party ${partyArg.join(',')}: won ${m.won}/${m.runs} (${pct(m.won, m.runs)}); last battle: ${last}`);
} else if (process.argv.includes('--sweep')) {
  // Observations only: the pairs that give the full party its target, the solo party's fewest first.
  const step = Number(arg('step', 5));
  const found = [];
  for (let act = 0; act <= max; act += step) {
    for (let hit = 0; hit <= max; hit += step) {
      const t = tuningWith(max, act, hit);
      const full = measure(t, fullSize);
      if (full.withUlt / full.runs >= TARGET_FULL_RUNS) found.push({ act, hit, full, solo: measure(t, 1) });
    }
  }
  found.sort((a, b) => a.solo.perBattle - b.solo.perBattle || a.full.perBattle - b.full.perBattle || a.act + a.hit - (b.act + b.hit));
  console.log(`${runId}, AUTO, seeds ${seedLo}-${seedHi}, ultMax ${max}, step ${step}: ${found.length} act/hit pairs give the ` +
    `full party an ultimate in ≥ ${100 * TARGET_FULL_RUNS}% of runs; the 15 with the fewest solo ultimates per battle (target: about ${TARGET_SOLO_PER_BATTLE} or fewer), then the full party's fewest`);
  console.log('| ultGainAct | ultGainHit | full party: runs with an ultimate | full party: per battle | solo: per battle | solo: most in a battle |');
  console.log('|---|---|---|---|---|---|');
  for (const f of found.slice(0, 15)) {
    console.log(`| ${f.act} | ${f.hit} | ${f.full.withUlt}/${f.full.runs} (${pct(f.full.withUlt, f.full.runs)}) | ${f.full.perBattle.toFixed(2)} | ${f.solo.perBattle.toFixed(2)} | ${f.solo.most} |`);
  }
} else {
  const act = Number(arg('act', config.ultGainAct.value)), hit = Number(arg('hit', config.ultGainHit.value));
  const t = tuningWith(max, act, hit);
  console.log(`${runId}, AUTO, seeds ${seedLo}-${seedHi}; ultMax ${max}, ultGainAct ${act}, ultGainHit ${hit}`);
  console.log('| party | runs with ≥1 ultimate | ultimates per run | ultimates per battle | by battle of the run | most in a battle | runs won |');
  console.log('|---|---|---|---|---|---|---|');
  const rows = [];
  for (let size = 1; size <= fullSize; size++) {
    const m = measure(t, size);
    rows.push(m);
    console.log(`| ${size} (${m.party.join(', ')}) | ${m.withUlt}/${m.runs} (${pct(m.withUlt, m.runs)}) | ${m.perRun.toFixed(2)} | ` +
      `${m.perBattle.toFixed(2)} | ${m.byBattle.map((x) => x.toFixed(2)).join(' / ')} | ${m.most} | ${m.won}/${m.runs} |`);
  }
  const full = rows[rows.length - 1], solo = rows[0];
  console.log(`R9 targets: full party ${pct(full.withUlt, full.runs)} of runs with an ultimate (target ≥ ${100 * TARGET_FULL_RUNS}%); ` +
    `solo ${solo.perBattle.toFixed(2)} ultimates per battle (target: about ${TARGET_SOLO_PER_BATTLE} or fewer)`);
}
