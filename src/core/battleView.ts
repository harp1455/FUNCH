// What the battle screen reads off the core battle state (docs/ui/ui-direction.md §3.8): the
// enemy intent badge (its next skill, targets and predicted damage), one number popup per event
// (normal / crit / heal / reflect), and how much damage each ally dealt (the result screen puts
// the one who dealt the most in the middle). Pure: no Phaser; the rules stay in battle.ts.
import { gathering, intentOf, previewDamage, unitOf, type BattleEvent, type BattleState, type Unit } from './battle';
import { defaultTuning, type Tuning } from './tuning';
import type { ContentPack, Element, TraitDef } from './types';

/** What an enemy's next action looks like on its badge: an attack, a shield, a cross, or strength being gathered. */
export type IntentKind = 'attack' | 'guard' | 'heal' | 'charge';

/** An enemy's next action as its badge shows it. */
export type IntentView = {
  uid: string;
  skill: string;
  skillName: string;
  kind: IntentKind;
  /** The units it would hit or affect, in the current state. */
  targets: string[];
  /** Predicted damage to the first target (attacks only; no crit), else null. */
  damage: number | null;
  /** What the attack is made of, whether it reaches every ally, and whether it is the big one it gathered for. */
  element?: Element;
  all: boolean;
  big: boolean;
};

/**
 * The intent badge of enemy `uid`: `intentOf` plus the skill's kind and predicted damage.
 * @throws Error on a non-enemy uid.
 * @example intentView(state, 'e0', pack) // { kind: 'attack', targets: ['a0'], damage: 7, … }
 */
export function intentView(s: BattleState, uid: string, pack: ContentPack, tuning: Tuning = defaultTuning): IntentView {
  const { skill, targets } = intentOf(s, uid, pack);
  const sk = pack.skills[skill];
  const kind: IntentKind = sk.kind === 'damage' ? 'attack' : sk.kind === 'heal' || sk.kind === 'charge' ? sk.kind : 'guard';
  const damage = kind === 'attack' && targets.length > 0 ? previewDamage(s, uid, targets[0], skill, pack, tuning) : null;
  const big = kind === 'attack' && gathering(unitOf(s, uid), pack);
  return { uid, skill, skillName: sk.name, kind, targets, damage, all: sk.target === 'allEnemies', big, ...(sk.element && { element: sk.element }) };
}

/** The popup looks of §3.8: plain damage, a crit, a heal, damage struck back (reflected or countered). */
export type PopupStyle = 'normal' | 'crit' | 'heal' | 'reflect';

/**
 * One number popup over unit `dst`. `weak`: the hit struck a weakness and took 자세. `eased`: part of
 * it was turned away (막기, a resistance), so it reads smaller.
 */
export type Popup = { dst: string; amount: number; style: PopupStyle; weak?: true; eased?: true };

/**
 * One popup per damage, reflect, counter and heal event, in log order; a damage event followed by
 * its `crit` event is a crit popup. Amounts are the events' own (a heal's is what it restored, R27;
 * a heal of 0 shows nothing).
 * @example popupsOf(next.log.slice(prev.log.length))
 */
export function popupsOf(events: readonly BattleEvent[]): Popup[] {
  const out: Popup[] = [];
  events.forEach((e, i) => {
    if (e.dst === undefined || e.amount === undefined) return;
    if (e.t === 'damage') {
      // What the rules logged about this hit, up to the next one.
      const about = new Set<BattleEvent['t']>();
      for (let k = i + 1; k < events.length && events[k].t !== 'damage' && events[k].t !== 'turn'; k++) {
        if (events[k].src === e.src && events[k].dst === e.dst) about.add(events[k].t);
      }
      out.push({
        dst: e.dst, amount: e.amount, style: about.has('crit') ? 'crit' : 'normal',
        ...(about.has('weak') && { weak: true as const }),
        ...((about.has('block') || about.has('resist')) && { eased: true as const }),
      });
    } else if (e.t === 'heal') {
      if (e.amount > 0) out.push({ dst: e.dst, amount: e.amount, style: 'heal' });
    } else if (e.t === 'reflect' || e.t === 'counter') {
      out.push({ dst: e.dst, amount: e.amount, style: 'reflect' });
    }
  });
  return out;
}

/** `amount` as the `hits` blows of one skill: whole numbers that add up to it, the last one the largest. */
export function splitHits(amount: number, hits: number): number[] {
  const n = Math.max(1, Math.min(Math.floor(hits), amount));
  const each = Math.floor(amount / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? amount - each * (n - 1) : each));
}

/** A word over unit `uid`: what a rule just did, in the player's terms (spec 2026-12-22-battle-break §9). */
export type WordView = { uid: string; word: string; tone: 'good' | 'bad' | 'plain'; big: boolean };

/**
 * The words an action's events put over the units, in log order (the numbers are popupsOf's). A
 * resistance says its trait's name when the pack knows one.
 */
export function wordsOf(events: readonly BattleEvent[], units: readonly Unit[], pack: ContentPack): WordView[] {
  const out: WordView[] = [];
  const say = (uid: string | undefined, word: string, tone: WordView['tone'], big = false): void => {
    if (uid !== undefined) out.push({ uid, word, tone, big });
  };
  for (const e of events) {
    if (e.t === 'break') say(e.dst, '자세 붕괴!', 'good', true);
    else if (e.t === 'block') say(e.dst, e.amount === 2 ? '완벽한 막기!' : '막기', 'good', e.amount === 2);
    else if (e.t === 'cover') say(e.src, '대신 맞기', 'good');
    else if (e.t === 'counter') say(e.src, '되받아치기', 'good');
    else if (e.t === 'endure') say(e.src, '버티기', 'good', true);
    else if (e.t === 'charge') say(e.src, '힘을 모은다', 'bad');
    else if (e.t === 'rage') say(e.src, '광폭화', 'bad', true);
    else if (e.t === 'recover') say(e.src, '다시 일어선다', 'bad');
    else if (e.t === 'resist') say(e.dst, resistWord(e, units, pack), 'good');
  }
  return out;
}

/**
 * The trait of the struck ally that turned the hit away: his resistance to its element, or his
 * firstHit. Only what he has learned counts (a run's augment can give the same without the trait).
 */
function resistWord(e: BattleEvent, units: readonly Unit[], pack: ContentPack): string {
  const unit = units.find((u) => u.uid === e.dst);
  const learned = e.element ? (unit?.resist[e.element] ?? 0) > 0 : (unit?.perks.firstHit ?? 0) > 0;
  const trait = learned
    ? sayableTraits(pack, unit!.defId).find((t) => (e.element ? (t.resist?.[e.element] ?? 0) > 0 : (t.perks?.firstHit ?? 0) > 0))
    : undefined;
  return trait?.name ?? '저항';
}

/**
 * The traits of character `defId` whose name a battle can say: only a resist word names a trait
 * (an element resistance or firstHit), so the battle screen builds words for these alone.
 * @example sayableTraits(pack, 'taeho').map(t => t.name) // ['내화']
 */
export function sayableTraits(pack: ContentPack, defId: string): TraitDef[] {
  return (pack.characters[defId]?.traits ?? [])
    .filter((t) => Object.values(t.resist ?? {}).some((v) => (v ?? 0) > 0) || (t.perks?.firstHit ?? 0) > 0);
}

/**
 * The damage each ally dealt in `events` (hits and reflected damage), by character id; every
 * ally of `units` is listed, 0 when it dealt none.
 * @example damageBySource(state.log, state.units) // { kai: 120, ren: 34 }
 */
export function damageBySource(events: readonly BattleEvent[], units: readonly Unit[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of units) if (u.side === 'ally') out[u.defId] = 0;
  for (const e of events) {
    if ((e.t !== 'damage' && e.t !== 'reflect' && e.t !== 'counter') || e.amount === undefined) continue;
    const src = units.find((u) => u.uid === e.src);
    if (src?.side === 'ally') out[src.defId] += e.amount;
  }
  return out;
}
