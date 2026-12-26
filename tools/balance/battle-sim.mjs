// Does it matter how you play? Plays each hunt with the game's own core rules (src/core; no Phaser,
// no browser; tools/balance/sim.mjs) under five players and prints how often each wins, how long it
// takes, what the party has left, and how many 막기 and ultimates it saw (spec
// docs/superpowers/specs/2026-12-22-battle-break-design.md §8, the targets):
//
//   basic   only ever presses the first skill, on the enemy with the least hp
//   auto    the game's AUTO (core/battleAuto.ts); no 막기 (with AUTO on the game shows no ring)
//   tap     AUTO's choices by hand: he also blocks (30% perfectly, 45% well enough)
//   good    AUTO's choices by hand, every gathered big attack met 'good': the menu's 막기 판정 '자동'
//   smart   tries every move he has to the end of the battle and takes the best; blocks like `tap`
//
//   node tools/balance/battle-sim.mjs                          # every hunt, a new save, seeds 1-200
//   node tools/balance/battle-sim.mjs --run ch1_mujin --level 3 --party taeho,ijun --seeds 1-100
//   node tools/balance/battle-sim.mjs --run ch1_sauna --levels taeho=3,ijun=3,mujin=1   # a level each;
//                                                              # without --party the party is the named ones
//   node tools/balance/battle-sim.mjs --players auto,tap       # some players only (smart is slow)
//   node tools/balance/battle-sim.mjs --set ultGainAct=30,ultGainHit=8   # data/config.json values replaced
//   node tools/balance/battle-sim.mjs --augment none           # take no augment at all
//   node tools/balance/battle-sim.mjs --augment blood_up       # blood_up as the opening pick, nothing else
//   node tools/balance/battle-sim.mjs --opening blood_up       # blood_up as the opening pick, then as usual
//   node tools/balance/battle-sim.mjs --run ch1_mujin --level 2 --augment all   # one row per augment
//                                                              # (--opening all too; players auto,tap,good)
//   --verbose prints every battle.
//
// Augments by default: at each pick a card that completes a set step, else the first card dealt.
import {
  arg, augmentId, DEFAULT_POLICY, flag, levelsFromArgs, levelsLabel, measure, pack, PLAYER_NAMES, playersFor, policyLabel, seedsFromArgs,
  setsFromArgs, setsLabel, tuningWith, ultsByBattle, warnLevelsOutside,
} from './sim.mjs';

const { lo, hi } = seedsFromArgs();
const levels = levelsFromArgs();
const party = arg('party', levels ? Object.keys(levels).join(',') : 'taeho,ijun').split(',');
const level = Number(arg('level', 1));
const runs = arg('run', Object.keys(pack.runs).join(',')).split(',');
const verbose = flag('verbose');
const sets = setsFromArgs();
const tuning = tuningWith(sets);
const PLAYERS = playersFor(tuning);

for (const c of party) if (!Object.hasOwn(pack.characters, c)) throw new Error(`--party: unknown character '${c}' (one of ${Object.keys(pack.characters).join(', ')})`);
warnLevelsOutside(levels, party);
for (const r of runs) if (!Object.hasOwn(pack.runs, r)) throw new Error(`--run: unknown run '${r}' (one of ${Object.keys(pack.runs).join(', ')})`);

const augmentArg = arg('augment', null), openingArg = arg('opening', null);
if (augmentArg && openingArg) throw new Error('--augment and --opening do not go together');
const all = augmentArg === 'all' || openingArg === 'all';
const players = arg('players', all ? 'auto,tap,good' : PLAYER_NAMES.join(',')).split(',');
for (const p of players) if (!PLAYERS[p]) throw new Error(`--players: unknown player '${p}' (one of ${PLAYER_NAMES.join(', ')})`);
if (all && players.includes('smart')) console.error('note: smart plays every move out; with all augments this takes long');

/** The augment policies to play (sim.mjs DEFAULT_POLICY): one, or with `all` a reference row or two and one per augment. */
function policies() {
  const ids = Object.keys(pack.augments);
  if (augmentArg === 'all') return [DEFAULT_POLICY, { opening: null, rest: 'none' }, ...ids.map((id) => ({ opening: id, rest: 'none' }))];
  if (openingArg === 'all') return [DEFAULT_POLICY, ...ids.map((id) => ({ opening: id, rest: 'pick' }))];
  if (augmentArg === 'none') return [{ opening: null, rest: 'none' }];
  if (augmentArg) return [{ opening: augmentId(augmentArg, 'augment'), rest: 'none' }];
  if (openingArg) return [{ opening: augmentId(openingArg, 'opening'), rest: 'pick' }];
  return [DEFAULT_POLICY];
}

/** Player `name`'s numbers on `run` over the seeds. */
function play(run, name, policy) {
  const onBattle = verbose
    ? (index, s, seed) => console.log(seed, name, index, s.result, 'rounds', s.round, s.units.filter((u) => u.side === 'ally').map((a) => `${a.defId} ${a.hp}/${a.stats.hp}`).join(' '))
    : undefined;
  return measure({ lo, hi, run, party, level, levels, player: PLAYERS[name], tuning, policy, onBattle });
}

const pct = (m) => String(Math.round((100 * m.win) / m.runs));
const per = (m, x, d = 1) => (x / m.runs).toFixed(d);

for (const run of runs) {
  const list = policies();
  const extra = `${list.length === 1 && list[0] !== DEFAULT_POLICY ? `  augments ${policyLabel(list[0])}` : ''}${Object.keys(sets).length ? `  set ${setsLabel(sets)}` : ''}`;
  const lv = levels ? `levels ${levelsLabel(party, levels, level)}` : `level ${level}`;
  console.log(`\n${run}  party ${party.join('+')}  ${lv}  seeds ${lo}-${hi}${extra}`);
  if (all) {
    // One row per augment policy: the win rate and the ultimates per run of each player.
    console.log(`| augments | tags | rarity | ${players.map((p) => `${p} win %`).join(' | ')} | ${players.map((p) => `${p} ults/run`).join(' | ')} |`);
    console.log(`|---|---|---|${players.map(() => '---:').join('|')}|${players.map(() => '---:').join('|')}|`);
    for (const policy of list) {
      const ms = players.map((p) => play(run, p, policy));
      const a = policy.opening ? pack.augments[policy.opening] : null;
      console.log(`| ${policyLabel(policy)} | ${a ? a.tags.join('+') : ''} | ${a ? a.rarity : ''} | ${ms.map(pct).join(' | ')} | ${ms.map((m) => per(m, m.ults, 2)).join(' | ')} |`);
    }
    continue;
  }
  for (const name of players) {
    const m = play(run, name, list[0]);
    console.log(
      `  ${name.padEnd(6)} win ${pct(m).padStart(3)}%  hp left ${(m.hp / Math.max(1, m.win)).toFixed(2)}`
      + `  rounds ${per(m, m.rounds)}  ally turns ${per(m, m.turns)}  breaks ${per(m, m.breaks)}  rallies ${per(m, m.rallies)}`
      + `  blocks ${per(m, m.blocks)}  ults ${per(m, m.ults, 2)} (b1/b2/b3 ${ultsByBattle(m)})`
      + `  medals ${per(m, m.medals)}  lost at ${JSON.stringify(m.lostAt)}`,
    );
  }
}
