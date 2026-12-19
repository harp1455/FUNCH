// What the battle screen reads off the core battle state (docs/ui/ui-direction.md §3.8): the
// enemy intent badge (its next skill, targets and predicted damage), one number popup per event
// (normal / crit / heal / reflect), and how much damage each ally dealt (the result screen puts
// the one who dealt the most in the middle). Pure: no Phaser; the rules stay in battle.ts.
import { intentOf, previewDamage, type BattleEvent, type BattleState, type Unit } from './battle';
import { defaultTuning, type Tuning } from './tuning';
import type { ContentPack } from './types';

/** What an enemy's next action looks like on its badge: a sword, a shield or a cross. */
export type IntentKind = 'attack' | 'guard' | 'heal';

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
};

/**
 * The intent badge of enemy `uid`: `intentOf` plus the skill's kind and predicted damage.
 * @throws Error on a non-enemy uid.
 * @example intentView(state, 'e0', pack) // { kind: 'attack', targets: ['a0'], damage: 7, … }
 */
export function intentView(s: BattleState, uid: string, pack: ContentPack, tuning: Tuning = defaultTuning): IntentView {
  const { skill, targets } = intentOf(s, uid, pack);
  const sk = pack.skills[skill];
  const kind: IntentKind = sk.kind === 'damage' ? 'attack' : sk.kind === 'heal' ? 'heal' : 'guard';
  const damage = kind === 'attack' && targets.length > 0 ? previewDamage(s, uid, targets[0], skill, pack, tuning) : null;
  return { uid, skill, skillName: sk.name, kind, targets, damage };
}

/** The four popup looks of §3.8: plain damage, a crit, a heal, damage reflected back. */
export type PopupStyle = 'normal' | 'crit' | 'heal' | 'reflect';

/** One number popup over unit `dst`. */
export type Popup = { dst: string; amount: number; style: PopupStyle };

/**
 * One popup per damage, reflect and heal event, in log order; a damage event followed by its
 * `crit` event is a crit popup. Amounts are the events' own (a heal's is what it restored, R27).
 * @example popupsOf(next.log.slice(prev.log.length))
 */
export function popupsOf(events: readonly BattleEvent[]): Popup[] {
  const out: Popup[] = [];
  events.forEach((e, i) => {
    if (e.dst === undefined || e.amount === undefined) return;
    if (e.t === 'damage') {
      const n = events[i + 1];
      const crit = n?.t === 'crit' && n.src === e.src && n.dst === e.dst;
      out.push({ dst: e.dst, amount: e.amount, style: crit ? 'crit' : 'normal' });
    } else if (e.t === 'heal' || e.t === 'reflect') {
      out.push({ dst: e.dst, amount: e.amount, style: e.t });
    }
  });
  return out;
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
    if ((e.t !== 'damage' && e.t !== 'reflect') || e.amount === undefined) continue;
    const src = units.find((u) => u.uid === e.src);
    if (src?.side === 'ally') out[src.defId] += e.amount;
  }
  return out;
}
