// What battle-sim.mjs and ult-sim.mjs share: the game's own core rules (src/core) loaded in plain
// Node (22.18+, no build; core-loader.mjs), the tuning with config values replaced (--set), the
// players, the augment policies and one hunt played start to end as the game plays it: startRun,
// the opening pick, startBattle with the run's perks, foughtBattle, onBattleEnd, restBetween.
// No Phaser, no browser.
import { register } from 'node:module';

register('./core-loader.mjs', import.meta.url);
const core = (p) => import(new URL(`../../src/core/${p}.ts`, import.meta.url).href);
const { makeRng } = await core('rng');
const { loadBasePack } = await core('content');
const { newProgress } = await core('progress');
const { tuningFrom } = await core('tuning');
const { startBattle, act, alive, canRally, canUltimate, canUse, intentOf, rally, skillsOf, ultimateOf, unitOf } = await core('battle');
const { autoAct, enemyTarget } = await core('battleAuto');
const { startRun, alliesFor, onBattleEnd, pickAugment, hpAfterBattle, ultAfterBattle, restBetween, foughtBattle } = await core('run');
const { battleTally, medalsOf } = await core('grade');
const { perksOf, stepsReached } = await core('perks');

/** data/config.json as the game reads it. */
export const config = (await import(new URL('../../data/config.json', import.meta.url).href)).default;

/** The base content pack (data/base). */
export const pack = loadBasePack();

/** `--name value` from the command line, else `fallback`. A `--name` with no value after it stops the run. */
export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  if (v === undefined || v.startsWith('--')) throw new Error(`--${name} needs a value`);
  return v;
}

/** True when `--name` is on the command line. */
export const flag = (name) => process.argv.includes(`--${name}`);

/** Every `--set k=v[,k=v]` on the command line, as { key: number }. Unknown keys or non-numbers stop the run. */
export function setsFromArgs() {
  const sets = {};
  process.argv.forEach((a, i) => {
    if (a !== '--set') return;
    for (const pair of (process.argv[i + 1] ?? '').split(',').filter(Boolean)) {
      const [k, v] = pair.split('=');
      if (k === 'meta' || !(k in config) || typeof config[k]?.value !== 'number') throw new Error(`--set: '${k}' is no number key of data/config.json`);
      if (v === undefined || v.trim() === '' || !Number.isFinite(Number(v))) throw new Error(`--set ${k}: '${v}' is no number`);
      sets[k] = Number(v);
    }
  });
  return sets;
}

/** The game's tuning (tuning.ts tuningFrom) with these data/config.json values replaced. */
export function tuningWith(sets = {}) {
  const cfg = { ...config };
  for (const [k, v] of Object.entries(sets)) cfg[k] = { ...config[k], value: v };
  return tuningFrom(cfg);
}

/** `sets` as `k=v,k=v`, '' when none. */
export const setsLabel = (sets) => Object.entries(sets).map(([k, v]) => `${k}=${v}`).join(',');

/**
 * `--levels a=n[,b=m]` from the command line: a level for each named character, as { id: level }
 * (the others of the party stay at `--level`); null without it. An unknown character or a level
 * that is no whole number from 1 stops the run.
 */
export function levelsFromArgs() {
  const raw = arg('levels', null);
  if (raw === null) return null;
  const levels = {};
  for (const pair of raw.split(',').filter(Boolean)) {
    const [id, v] = pair.split('=');
    if (!Object.hasOwn(pack.characters, id)) throw new Error(`--levels: unknown character '${id}' (one of ${Object.keys(pack.characters).join(', ')})`);
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1) throw new Error(`--levels ${id}: '${v}' is no level (a whole number from 1)`);
    levels[id] = n;
  }
  return levels;
}

/** Warns (on stderr, so the table stays the same) about each `--levels` character who is not in `party`: his level is not used. */
export function warnLevelsOutside(levels, party) {
  for (const id of Object.keys(levels ?? {})) {
    if (!party.includes(id)) console.error(`note: --levels ${id}=${levels[id]} is not used: ${id} is not in the party (${party.join(',')})`);
  }
}

/** Each party member's level as `id=n,id=n`: his `levels` entry, else `level`. */
export const levelsLabel = (party, levels, level) => party.map((c) => `${c}=${levels?.[c] ?? level}`).join(',');

/** A hand on the block button: 30% perfect, 45% good, else missed. Its dice are its own. */
const blockBy = (hand) => {
  const r = hand();
  return r < 0.3 ? 'perfect' : r < 0.75 ? 'good' : 'miss';
};

/** How good a finished (or cut off) battle is: won, then hp left. */
function score(s) {
  const hp = s.units.filter((u) => u.side === 'ally').reduce((sum, u) => sum + u.hp / u.stats.hp + (u.hp > 0 ? 0.5 : 0), 0);
  return (s.result === 'win' ? 100 : s.result === 'lose' ? -100 : 0) + hp * 10 - s.round * 0.5;
}

/**
 * The players under `tuning`, each `(state, rng, hand, seed) => state` for the turn at hand:
 *   basic  only ever presses the first skill, on the enemy with the least hp
 *   auto   the game's AUTO (core/battleAuto.ts); nothing blocked (with AUTO on the game shows no ring)
 *   tap    AUTO's choices by hand; blocks a gathered big attack 30% perfectly, 45% well enough
 *   good   AUTO's choices by hand; every gathered big attack met 'good' (menu 막기 판정 '자동')
 *   smart  tries every move to the end of the battle and takes the best; blocks like `tap` (slow)
 */
export function playersFor(tuning) {
  /** An enemy's turn; `block` is how the player met it (it counts only for a gathered big attack). */
  function enemyActs(s, rng, block) {
    const e = unitOf(s, s.turnQueue[0]);
    const { skill } = intentOf(s, e.uid, pack);
    return act(s, e.uid, skill, enemyTarget(s, e, pack.skills[skill]), pack, rng, tuning, block);
  }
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
  const enemyTurn = (s) => unitOf(s, s.turnQueue[0]).side === 'enemy';
  return {
    basic(s, rng) {
      const a = unitOf(s, s.turnQueue[0]);
      if (a.side === 'enemy') return enemyActs(s, rng, 'miss');
      const t = alive(s, 'enemy').reduce((b, u) => (u.hp < b.hp ? u : b));
      return act(s, a.uid, a.skills[0], t.uid, pack, rng, tuning);
    },
    auto: (s, rng) => autoAct(s, pack, rng, tuning),
    tap: (s, rng, hand) => (enemyTurn(s) ? enemyActs(s, rng, blockBy(hand)) : autoAct(s, pack, rng, tuning)),
    good: (s, rng) => (enemyTurn(s) ? enemyActs(s, rng, 'good') : autoAct(s, pack, rng, tuning)),
    smart(s, rng, hand, seed) {
      if (enemyTurn(s)) return enemyActs(s, rng, blockBy(hand));
      let best = null;
      for (const move of movesOf(s)) {
        const dice = makeRng(seed * 7919 + s.round);
        let end = move(s, dice);
        for (let i = 0; i < 60 && end.result === 'ongoing'; i++) {
          end = enemyTurn(end) ? enemyActs(end, dice, 'good') : autoAct(end, pack, dice, tuning);
          end.log = [];
        }
        const v = score(end);
        if (!best || v > best.v) best = { v, move };
      }
      return best.move(s, rng);
    },
  };
}

/** The player names, in the order battle-sim prints them by default. */
export const PLAYER_NAMES = ['basic', 'auto', 'tap', 'good', 'smart'];

/**
 * How a run takes its augments: `opening` (an augment id) is taken at the run's first pick whatever
 * was dealt (the opening pick: both shipped hunts have one), null to pick it like the rest; `rest`
 * 'pick' takes, at every other pick, a card that completes a set step, else the first dealt;
 * 'none' takes nothing there. The default { opening: null, rest: 'pick' } is the sim's old pick.
 */
export const DEFAULT_POLICY = Object.freeze({ opening: null, rest: 'pick' });

/** The policy's short name for headers and table rows. */
export function policyLabel(p) {
  if (p.opening === null) return p.rest === 'pick' ? '(dealt)' : '(none)';
  return p.rest === 'pick' ? `${p.opening} then dealt` : p.opening;
}

/** An augment id, checked against the pack. */
export function augmentId(id, flagName) {
  if (!Object.hasOwn(pack.augments, id)) throw new Error(`--${flagName}: unknown augment '${id}' (one of ${Object.keys(pack.augments).join(', ')})`);
  return id;
}

/** The augment a player takes from the offer: one that completes a set step, else the first dealt. */
const pickOf = (rs) => rs.offer.find((id) => stepsReached(rs.augments, id, pack).length > 0) ?? rs.offer[0];

/** The experience that makes `n` levels. */
const expFor = (n, tuning) => Array.from({ length: n - 1 }, (_, i) => tuning.levelExpBase + i * tuning.levelExpStep).reduce((a, b) => a + b, 0);

/**
 * One run of hunt `run` played to its end by `player` (a playersFor function) on `seed`, the party
 * at `level` (a new save's stats otherwise), a member named in `levels` (levelsFromArgs) at his own. One rng for the run (as the game), the `tap`/`smart`
 * hand its own. `onBattle(index, state, seed)` sees each battle as it ends.
 * Returns: status ('won'/'lost'), the run's tally (core/grade.ts: rounds, rallies, breaks, blocks,
 * fallen), ally turns, ultimates fired in each battle fought (by battle index), the party's mean
 * hp share after its last battle, medals earned, the battle (1-based) lost in or null, augments held.
 */
export function playRun({ run, party, level = 1, levels = null, seed, player, tuning, policy = DEFAULT_POLICY, onBattle }) {
  const [rng, hand] = [makeRng(seed), makeRng(seed + 100000)];
  const progress = newProgress(pack, tuning);
  for (const c of party) progress.exp[c] = expFor(levels?.[c] ?? level, tuning);
  let rs = startRun(run, party, pack, rng, tuning);
  let picks = 0, turns = 0, hpShare = 0, lostAt = null;
  const ults = [];
  while (rs.status === 'battle' || rs.status === 'pick') {
    if (rs.status === 'pick') {
      const first = picks++ === 0;
      if (first && policy.opening) rs = pickAugment({ ...rs, offer: [policy.opening] }, policy.opening, pack);
      else if (policy.rest === 'pick') rs = pickAugment(rs, pickOf(rs), pack);
      else rs = { ...rs, offer: [], status: 'battle' };
      continue;
    }
    const allies = alliesFor(rs, progress, pack, tuning);
    if (allies.length === 0) {
      rs = onBattleEnd(rs, 'lose', {}, pack, rng, undefined, tuning);
      break;
    }
    let s = startBattle(allies, pack.runs[run].battles[rs.index], pack, rng, tuning, perksOf(rs.augments, pack));
    for (let steps = 0; s.result === 'ongoing'; steps++) {
      if (steps > 100000) throw new Error(`seed ${seed}: battle ${rs.index} of ${run} did not end`);
      if (unitOf(s, s.turnQueue[0]).side === 'ally') turns++;
      s = player(s, rng, hand, seed);
    }
    ults[rs.index] = s.log.filter((e) => e.t === 'ultimate').length;
    onBattle?.(rs.index, s, seed);
    const units = s.units.filter((u) => u.side === 'ally');
    rs = foughtBattle(rs, {}, battleTally(s));
    if (s.result === 'lose') lostAt = rs.index + 1;
    rs = restBetween(onBattleEnd(rs, s.result, hpAfterBattle(rs, units), pack, rng, ultAfterBattle(rs, units), tuning), progress, pack, tuning);
    if (rs.status === 'won') hpShare = units.reduce((x, u) => x + u.hp / u.stats.hp, 0) / party.length;
  }
  return {
    status: rs.status, tally: rs.tally, turns, ults, hpShare, lostAt, augments: rs.augments,
    medals: medalsOf(rs, pack, tuning).filter((m) => m.earned).length,
  };
}

/**
 * `playRun` over seeds `lo`..`hi`, summed. Per run: wins, rounds, ally turns, breaks, rallies,
 * blocks, medals, ultimates, runs with an ultimate; per battle index the ultimates and battles
 * fought; hp share summed over won runs; `lostAt` battle (1-based) -> runs lost there.
 */
export function measure({ lo, hi, ...opts }) {
  const nBattles = pack.runs[opts.run].battles.length;
  const sum = { runs: 0, win: 0, rounds: 0, turns: 0, hp: 0, medals: 0, rallies: 0, breaks: 0, blocks: 0, ults: 0, ultRuns: 0, most: 0,
    ultAt: Array(nBattles).fill(0), foughtAt: Array(nBattles).fill(0), lostAt: {} };
  for (let seed = lo; seed <= hi; seed++) {
    const r = playRun({ ...opts, seed });
    const u = r.ults.reduce((a, b) => a + (b ?? 0), 0);
    sum.runs++;
    sum.win += r.status === 'won' ? 1 : 0;
    sum.hp += r.hpShare;
    sum.rounds += r.tally.rounds;
    sum.rallies += r.tally.rallies;
    sum.breaks += r.tally.breaks;
    sum.blocks += r.tally.blocks;
    sum.turns += r.turns;
    sum.medals += r.medals;
    sum.ults += u;
    sum.ultRuns += u > 0 ? 1 : 0;
    sum.most = Math.max(sum.most, ...r.ults.filter((x) => x !== undefined));
    r.ults.forEach((k, i) => { if (k !== undefined) { sum.ultAt[i] += k; sum.foughtAt[i]++; } });
    if (r.lostAt) sum.lostAt[r.lostAt] = (sum.lostAt[r.lostAt] ?? 0) + 1;
  }
  return sum;
}

/** Ultimates per battle fought at each index of the run, as 'b1/b2/b3' with two decimals. */
export const ultsByBattle = (m) => m.ultAt.map((x, i) => (m.foughtAt[i] ? x / m.foughtAt[i] : 0).toFixed(2)).join('/');

/** `--seeds lo-hi` (default 1-200). */
export function seedsFromArgs() {
  const [lo, hi] = arg('seeds', '1-200').split('-').map(Number);
  return { lo, hi: hi ?? lo };
}
