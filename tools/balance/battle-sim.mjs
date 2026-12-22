// Does it matter how you play? Plays each hunt with the game's own core rules (src/core; no Phaser,
// no browser) under four players and prints how often each wins, how long it takes and what the
// party has left (spec docs/superpowers/specs/2026-12-22-battle-break-design.md §8, the targets):
//
//   basic   only ever presses the first skill, on the enemy with the least hp
//   auto    the game's AUTO (core/battleAuto.ts); no 막기
//   tap     AUTO's choices by hand: he also blocks (30% perfectly, 45% well enough)
//   smart   tries every move he has to the end of the battle and takes the best; blocks like `tap`
//
//   node tools/balance/battle-sim.mjs                          # both hunts, a new save, seeds 1-200
//   node tools/balance/battle-sim.mjs --run ch1_mujin --level 3 --party taeho,ijun --seeds 1-100
//   node tools/balance/battle-sim.mjs --players auto,tap       # some players only (smart is slow)
import { register } from 'node:module';

register('./core-loader.mjs', import.meta.url);
const core = (p) => import(new URL(`../../src/core/${p}.ts`, import.meta.url).href);
const { makeRng } = await core('rng');
const { loadBasePack } = await core('content');
const { newProgress } = await core('progress');
const { defaultTuning: tuning } = await core('tuning');
const { startBattle, act, alive, canRally, canUltimate, canUse, intentOf, rally, skillsOf, ultimateOf, unitOf } = await core('battle');
const { autoAct, enemyTarget } = await core('battleAuto');
const { startRun, alliesFor, onBattleEnd, pickAugment, hpAfterBattle, ultAfterBattle, restBetween, foughtBattle } = await core('run');
const { battleTally, medalsOf } = await core('grade');
const { perksOf, stepsReached } = await core('perks');

/** `--name value` from the command line, else `fallback`. */
function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const pack = loadBasePack();
const [seedLo, seedHi] = arg('seeds', '1-200').split('-').map(Number);
const party = arg('party', 'taeho,ijun').split(',');
const level = Number(arg('level', 1));
const runs = arg('run', Object.keys(pack.runs).join(',')).split(',');
const players = arg('players', 'basic,auto,tap,smart').split(',');
const verbose = process.argv.includes('--verbose');

/** The experience that makes `n` levels. */
const expFor = (n) => Array.from({ length: n - 1 }, (_, i) => tuning.levelExpBase + i * tuning.levelExpStep).reduce((a, b) => a + b, 0);

/** An enemy's turn; `block` is how the player met it. */
function enemyActs(s, rng, block) {
  const e = unitOf(s, s.turnQueue[0]);
  const { skill } = intentOf(s, e.uid, pack);
  return act(s, e.uid, skill, enemyTarget(s, e, pack.skills[skill]), pack, rng, tuning, block);
}

/** A hand on the block button: 30% perfect, 45% good, else missed. Its dice are its own. */
const blockBy = (hand) => {
  const r = hand();
  return r < 0.3 ? 'perfect' : r < 0.75 ? 'good' : 'miss';
};

/** Every move the acting ally has, as functions of (state, rng). */
function movesOf(s) {
  const a = unitOf(s, s.turnQueue[0]);
  const ult = ultimateOf(a, pack);
  const ids = skillsOf(a, pack).filter((id) => canUse(s, a.uid, id, pack));
  if (ult && canUltimate(s, a.uid, pack, tuning)) ids.push(ult);
  const moves = ids.flatMap((id) => {
    const sk = pack.skills[id];
    const targets = sk.target === 'enemy' ? alive(s, 'enemy') : sk.target === 'ally' ? alive(s, 'ally') : [null];
    return targets.map((t) => (st, rng) => act(st, a.uid, id, t?.uid ?? null, pack, rng, tuning));
  });
  if (canRally(s)) moves.push((st) => rally(st, pack, tuning));
  return moves;
}

/** How good a finished (or cut off) battle is: won, then hp left. */
function score(s) {
  const hp = s.units.filter((u) => u.side === 'ally').reduce((sum, u) => sum + u.hp / u.stats.hp + (u.hp > 0 ? 0.5 : 0), 0);
  return (s.result === 'win' ? 100 : s.result === 'lose' ? -100 : 0) + hp * 10 - s.round * 0.5;
}

const PLAYERS = {
  basic(s, rng) {
    const a = unitOf(s, s.turnQueue[0]);
    if (a.side === 'enemy') return enemyActs(s, rng, 'miss');
    const t = alive(s, 'enemy').reduce((b, u) => (u.hp < b.hp ? u : b));
    return act(s, a.uid, a.skills[0], t.uid, pack, rng, tuning);
  },
  auto: (s, rng) => autoAct(s, pack, rng, tuning),
  tap(s, rng, hand) {
    return unitOf(s, s.turnQueue[0]).side === 'enemy' ? enemyActs(s, rng, blockBy(hand)) : autoAct(s, pack, rng, tuning);
  },
  smart(s, rng, hand, seed) {
    if (unitOf(s, s.turnQueue[0]).side === 'enemy') return enemyActs(s, rng, blockBy(hand));
    let best = null;
    for (const move of movesOf(s)) {
      const dice = makeRng(seed * 7919 + s.round);
      let end = move(s, dice);
      for (let i = 0; i < 60 && end.result === 'ongoing'; i++) {
        end = unitOf(end, end.turnQueue[0]).side === 'enemy' ? enemyActs(end, dice, 'good') : autoAct(end, pack, dice, tuning);
        end.log = [];
      }
      const v = score(end);
      if (!best || v > best.v) best = { v, move };
    }
    return best.move(s, rng);
  },
};

/** The augment a player takes: one that completes a set step, else the first dealt. */
const pickOf = (rs) => rs.offer.find((id) => stepsReached(rs.augments, id, pack).length > 0) ?? rs.offer[0];

for (const run of runs) {
  console.log(`\n${run}  party ${party.join('+')}  level ${level}  seeds ${seedLo}-${seedHi}`);
  for (const name of players) {
    const play = PLAYERS[name];
    const sum = { win: 0, rounds: 0, turns: 0, hp: 0, medals: 0, rallies: 0, breaks: 0, lostAt: {} };
    for (let seed = seedLo; seed <= seedHi; seed++) {
      const [rng, hand] = [makeRng(seed), makeRng(seed + 100000)];
      const progress = newProgress(pack, tuning);
      for (const c of party) progress.exp[c] = expFor(level);
      let rs = startRun(run, party, pack, rng, tuning);
      while (rs.status === 'battle' || rs.status === 'pick') {
        if (rs.status === 'pick') {
          rs = pickAugment(rs, pickOf(rs), pack);
          continue;
        }
        const foes = pack.runs[run].battles[rs.index];
        let s = startBattle(alliesFor(rs, progress, pack, tuning), foes, pack, rng, tuning, perksOf(rs.augments, pack));
        while (s.result === 'ongoing') {
          if (unitOf(s, s.turnQueue[0]).side === 'ally') sum.turns++;
          s = play(s, rng, hand, seed);
        }
        const allies = s.units.filter((u) => u.side === 'ally');
        if (verbose) console.log(seed, name, rs.index, s.result, 'rounds', s.round, allies.map((a) => `${a.defId} ${a.hp}/${a.stats.hp}`).join(' '));
        rs = foughtBattle(rs, {}, battleTally(s));
        if (s.result === 'lose') sum.lostAt[rs.index + 1] = (sum.lostAt[rs.index + 1] ?? 0) + 1;
        rs = restBetween(onBattleEnd(rs, s.result, hpAfterBattle(rs, allies), pack, rng, ultAfterBattle(rs, allies), tuning), progress, pack, tuning);
        if (rs.status === 'won') sum.hp += allies.reduce((x, u) => x + u.hp / u.stats.hp, 0) / party.length;
      }
      sum.win += rs.status === 'won' ? 1 : 0;
      sum.rounds += rs.tally.rounds;
      sum.rallies += rs.tally.rallies;
      sum.breaks += rs.tally.breaks;
      sum.medals += medalsOf(rs, pack, tuning).filter((m) => m.earned).length;
    }
    const n = seedHi - seedLo + 1;
    const f = (x, d = 1) => (x / n).toFixed(d);
    console.log(
      `  ${name.padEnd(6)} win ${String(Math.round((sum.win / n) * 100)).padStart(3)}%  hp left ${(sum.hp / Math.max(1, sum.win)).toFixed(2)}`
      + `  rounds ${f(sum.rounds)}  ally turns ${f(sum.turns)}  breaks ${f(sum.breaks)}  rallies ${f(sum.rallies)}  medals ${f(sum.medals)}  lost at ${JSON.stringify(sum.lostAt)}`,
    );
  }
}
