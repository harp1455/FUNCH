// What the event hub (scenes/EventScene.ts) writes on its rows and buttons, worked out from the
// views core/events.ts gives: which event it shows, each node's button and status line, each
// reward's button and what it gives, the bottom call to action, the phase chip, the tabs' counts
// and the toasts a claim shows. Pure: every time decision takes `now` (ctx.clock.now() in the
// game). No Phaser.
import { bannerEvent, eventList, eventPhase, type EventNodeView, type EventPhase, type RewardView } from './events';
import { eventPeriodText, kstYear, storyCount } from './eventViews';
import { formatCondition, formatNumber, runSummary } from './labels';
import { titleGainedText, titleShownText } from './titles';
import type { Progress } from './progress';
import type { ContentPack, EventDef, RunDef } from './types';

/** The hub's two tabs: the story nodes and the rewards. */
export type HubTab = 'story' | 'rewards';

/** The hub's tabs, in the order they stand. */
export const HUB_TABS: readonly HubTab[] = ['story', 'rewards'];

/** What each tab is called. */
export const HUB_TAB_NAMES: Readonly<Record<HubTab, string>> = { story: '이야기', rewards: '보상' };

/** What the phase chip says in each phase. */
export const PHASE_NAMES: Readonly<Record<EventPhase, string>> = {
  soon: '곧 시작', open: '진행 중', grace: '보상 기간', closed: '종료',
};

/** The hub's empty state: no event open or in its reward days, and none chosen. */
export const HUB_EMPTY_TEXT = '진행 중인 이벤트가 없어요';

/**
 * The event the hub shows: `eventId` when the pack has that event (whatever its phase: a past one
 * chosen from the list), else the lobby banner's (core/events.ts bannerEvent: the open event that
 * closes first, else the latest in its reward days), else null for the empty state.
 * @example const ev = hubEvent(ctx.pack, ctx.clock.now(), data.eventId);
 */
export function hubEvent(pack: ContentPack, now: number, eventId?: string): EventDef | null {
  const events = pack.events ?? {};
  if (eventId !== undefined && Object.hasOwn(events, eventId)) return events[eventId];
  return bannerEvent(pack, now);
}

/** A row's button: its label. A row without one (a locked node) shows a lock. */
export type RowButton = { label: string };

/**
 * A node row's button: a scene the player has seen '다시 보기' (also after the event, as a replay),
 * one he has not '보기'; a run whose quest is done '다시 토벌', else '출격'. A node that cannot be
 * started now has none: a locked one, and a hunt done once its event is over (no replay then).
 * @example nodeButton(view)?.label // '보기'
 */
export function nodeButton(n: EventNodeView): RowButton | null {
  if (!n.playable) return null;
  if (n.type === 'scene') return { label: n.limited ? '보기' : '다시 보기' };
  return { label: n.state === 'done' ? '다시 토벌' : '출격' };
}

/** A row's second line: what it says, and how (met, waiting, or still to do). */
export type RowLine = { text: string; tone: 'done' | 'locked' | 'open' };

/** What an open scene the player has not seen says on its second line (its kind is on the chip beside it). */
export const NODE_UNSEEN_TEXT = '아직 보지 않았어요';

/**
 * A node row's second line: '완료' for a node done (a scene seen, a run whose quest is done), the
 * first condition it still waits on for a locked one (core/events.ts gives EVENT_SHUT_TEXT when
 * only the period keeps it shut), else for a scene NODE_UNSEEN_TEXT and for a run what `run` is
 * made of (labels.ts runSummary; '토벌' without it).
 * @example nodeLine(view) // { text: '이야기: 송년회 준비 열람', tone: 'locked' }
 * @example nodeLine(runView, pack.runs[runView.ref]) // { text: '토벌 2판 · 판 사이 증강', tone: 'open' }
 */
export function nodeLine(n: EventNodeView, run?: Pick<RunDef, 'battles' | 'augmentChoices'>): RowLine {
  if (n.state === 'done' || (n.type === 'scene' && !n.limited)) return { text: '완료', tone: 'done' };
  if (n.state === 'locked') {
    const first = n.conditions.find((c) => !c.met);
    return { text: first ? formatCondition(first) : '잠김', tone: 'locked' };
  }
  if (n.type === 'run') return { text: run ? runSummary(run) : '토벌', tone: 'open' };
  return { text: NODE_UNSEEN_TEXT, tone: 'open' };
}

/**
 * True when node `n` is one to play next: the player can play it now and has not finished it
 * (state 'open' and not a seen scene). The hub's row lights its button for it, and the call to
 * action plays the first one (nextEventNode).
 * @example rowButton(label, { ready: isNextNode(n) })
 */
export function isNextNode(n: EventNodeView): boolean {
  return n.state === 'open' && n.playable && (n.type === 'run' || n.limited);
}

/**
 * The node the hub's call to action plays: the first one to play next (isNextNode), or null.
 * @example nextEventNode(eventNodes(ev, pack, p, now, statsOf))?.title
 */
export function nextEventNode(nodes: readonly EventNodeView[]): EventNodeView | null {
  return nodes.find(isNextNode) ?? null;
}

/** A reward row's button: its label and whether it takes a tap. */
export type RewardButton = { label: string; enabled: boolean };

/** What a reward's button says in each state; only a ready reward's takes a tap. */
export const REWARD_BUTTONS: Readonly<Record<RewardView['state'], RewardButton>> = {
  ready: { label: '받기', enabled: true },
  claimed: { label: '받음', enabled: false },
  locked: { label: '잠김', enabled: false },
  expired: { label: '기간 종료', enabled: false },
};

/** A currency amount as rows and toasts write it: "+1,200" (digits grouped, docs/ui/ui-direction.md §4.4). */
export const currencyText = (n: number): string => `+${formatNumber(n)}`;

/**
 * What a reward gives, as its row says it: "+1,200" for currency (digits grouped), "칭호 「…」"
 * for a title, both joined with " · ". Empty for a reward that gives neither.
 * @example rewardGives({ currency: 200, title: '눈길 개척자' }) // '+200 · 칭호 「눈길 개척자」'
 */
export function rewardGives(r: Pick<RewardView, 'currency' | 'title'>): string {
  const parts: string[] = [];
  if (r.currency !== undefined && r.currency > 0) parts.push(currencyText(r.currency));
  if (r.title !== undefined) parts.push(`칭호 「${r.title}」`);
  return parts.join(' · ');
}

/**
 * What a reward row says under what it gives, or null when its button says it all ('받기',
 * '받음', '기간 종료'): for a locked reward, the first condition it still waits on (before the
 * event opens: '이벤트가 열리면 받을 수 있어요'; '잠김' when every condition is met but the
 * reward still waits).
 * @example rewardLine(view, 'open') // { text: '퀘스트: 눈길 토벌 완료', tone: 'locked' }
 */
export function rewardLine(r: RewardView, phase: EventPhase): RowLine | null {
  if (r.state !== 'locked') return null;
  if (phase === 'soon') return { text: '이벤트가 열리면 받을 수 있어요', tone: 'locked' };
  const first = r.conditions.find((c) => !c.met);
  return { text: first ? formatCondition(first) : '잠김', tone: 'locked' };
}

/** How many of a tab's rows are finished, of how many. */
export type TabCount = { done: number; total: number };

/**
 * The 이야기 tab's count: nodes done (a seen scene, a run whose quest is done) of all; the 보상
 * tab's: rewards claimed of all.
 * @example tabCounts(nodes, rewards).story // { done: 1, total: 4 }
 */
export function tabCounts(nodes: readonly EventNodeView[], rewards: readonly RewardView[]): Record<HubTab, TabCount> {
  return {
    story: { done: nodes.filter((n) => n.state === 'done' || (n.type === 'scene' && !n.limited)).length, total: nodes.length },
    rewards: { done: rewards.filter((r) => r.state === 'claimed').length, total: rewards.length },
  };
}

/**
 * The hub's bottom call to action. `play`: the node it plays ("다음 — <title>"); `rewards`: it
 * opens the 보상 tab (rewards wait to be claimed and nothing is left to play); `none`: it is off,
 * with a word on why.
 */
export type HubCall =
  | { kind: 'play'; label: string; node: EventNodeView }
  | { kind: 'rewards'; label: string }
  | { kind: 'none'; label: string };

/**
 * What the call to action says while it is off: before the event opens (`soon`); in an open event
 * whose every row is done (`done`: every node done, every reward claimed); in an open event with
 * nothing to play or claim now but a row still waiting on its conditions (`locked`: a locked node
 * or reward; the row itself says which condition); after the event (`over`).
 */
export const HUB_CALL_OFF = {
  soon: '곧 시작해요', done: '모두 마쳤어요', locked: '조건을 채우면 열려요', over: '기간이 끝났어요',
} as const satisfies Record<string, string>;

/**
 * The call to action for an event in `phase`: while it is open, the next node to play
 * (nextEventNode, "다음 — <title>"); else, when rewards are ready (open or in the reward days),
 * '보상 받기'; else off (HUB_CALL_OFF): '곧 시작해요' before it opens; while it is open,
 * '조건을 채우면 열려요' when a node or a reward is still locked, and '모두 마쳤어요' only when
 * every node is done and every reward claimed; '기간이 끝났어요' after it.
 * @example hubCall('open', nodes, rewards) // { kind: 'play', label: '다음 — 송년회 준비', node }
 * @example hubCall('open', [lockedHunt], []) // { kind: 'none', label: '조건을 채우면 열려요' }
 */
export function hubCall(phase: EventPhase, nodes: readonly EventNodeView[], rewards: readonly RewardView[]): HubCall {
  const next = phase === 'open' ? nextEventNode(nodes) : null;
  if (next) return { kind: 'play', label: `다음 — ${next.title}`, node: next };
  if (rewards.some((r) => r.state === 'ready')) return { kind: 'rewards', label: '보상 받기' };
  switch (phase) {
    case 'soon': return { kind: 'none', label: HUB_CALL_OFF.soon };
    case 'open': {
      const waiting = nodes.some((n) => n.state === 'locked') || rewards.some((r) => r.state === 'locked');
      return { kind: 'none', label: waiting ? HUB_CALL_OFF.locked : HUB_CALL_OFF.done };
    }
    default: return { kind: 'none', label: HUB_CALL_OFF.over };
  }
}

/**
 * The toasts a claim shows, in order: the currency the claimed rewards add together ("+1,300"), when
 * any, then each title they give that the player did not have before (core/titles.ts
 * titleGainedText), or, for the title the claim put on his name plate (`shown`, core/titles.ts
 * titleAfterClaim), that it is there now (titleShownText). `had` is the player's titles before
 * the claim.
 * @example claimToasts(ev, ['r1', 'r2'], [], '눈길 개척자') // ['+300', '칭호 「눈길 개척자」를 얻어 이름판에 달았어요']
 */
export function claimToasts(ev: Pick<EventDef, 'rewards'>, claimed: readonly string[], had: readonly string[], shown: string | null = null): string[] {
  const rewards = (ev.rewards ?? []).filter((r) => claimed.includes(r.id));
  const sum = rewards.reduce((n, r) => n + (r.currency ?? 0), 0);
  const out: string[] = sum > 0 ? [currencyText(sum)] : [];
  const seen = new Set(had);
  for (const r of rewards) {
    if (r.title === undefined || seen.has(r.title)) continue;
    seen.add(r.title);
    out.push(r.title === shown ? titleShownText(r.title) : titleGainedText(r.title));
  }
  return out;
}

/** An event the hub's event list offers: an open one (other than the one shown) or a past one. */
export type ListedEvent = { event: EventDef; phase: EventPhase };

/**
 * The events the hub's 지난 이벤트 list offers besides `shownId` (whatever its phase): the other
 * open events (closing soonest first), then those in their reward days, then the closed ones
 * (each most recently closed first). Coming events are not listed: nothing in them can be played
 * yet.
 * @example hubEventList(pack, now, ev.id).map(e => e.event.title)
 */
export function hubEventList(pack: ContentPack, now: number, shownId: string | null): ListedEvent[] {
  const lists = eventList(pack, now);
  const of = (phase: EventPhase) => (event: EventDef): ListedEvent => ({ event, phase });
  return [...lists.open.map(of('open')), ...lists.grace.map(of('grace')), ...lists.closed.map(of('closed'))]
    .filter((e) => e.event.id !== shownId);
}

/** One row of the hub's event list: the event and its phase, its period as the row writes it, and how much of its story is done. */
export type ListRow = ListedEvent & { period: string; story: TabCount };

/**
 * The hub's event list (hubEventList) as its rows write it: each event's period in Korean time,
 * with the year where it is not the year of `now` (a past year's event, a rerun's original), and
 * on both ends of rows that would still read the same (same title and dates in the same year); and its
 * story done of all, counted as the hub's 이야기 tab counts it (eventViews.ts storyCount).
 * @example hubListRows(pack, p, now, ev.id).map(r => `${r.period} · 이야기 ${r.story.done}/${r.story.total}`)
 */
export function hubListRows(pack: ContentPack, p: Progress, now: number, shownId: string | null): ListRow[] {
  const list = hubEventList(pack, now, shownId);
  const periods = list.map((e) => eventPeriodText(e.event, { now }));
  const reads = list.map((e, i) => `${e.event.title}\n${periods[i]}`);
  return list.map((e, i) => {
    const twin = reads.some((r, j) => j !== i && r === reads[i]);
    return { ...e, period: twin ? eventPeriodText(e.event, 'always') : periods[i], story: storyCount(e.event, pack, p) };
  });
}

/**
 * A fingerprint of what the hub shows that time changes, other than the time-left texts it writes
 * again on every refresh: the event shown (hubEvent; the default one, when none was chosen, can
 * change as events open and close), the phase of every event of the pack — the shown one's, and
 * the others' that the hub also shows: the list behind 지난 이벤트 and whether that plate is on
 * (hubEventList), the empty state's coming card and its past-events line, the 기간 한정 tags of
 * the season's characters — and the year in Korean time, which decides where a period writes its
 * year (eventPeriodText). The hub rebuilds itself when it changes.
 * @example if (hubSignature(pack, now, id) !== this.sig) this.build();
 */
export function hubSignature(pack: ContentPack, now: number, eventId?: string): string {
  const shown = hubEvent(pack, now, eventId)?.id ?? '';
  const phases = Object.values(pack.events ?? {}).map((ev) => `${ev.id}:${eventPhase(ev, now)}`).join(',');
  return `${shown}|${phases}|${kstYear(now)}`;
}
