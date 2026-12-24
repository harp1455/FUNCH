// The way back to the event hub (EventScene, spec D6). A story or a hunt opened from the hub carries
// `{ from: 'Event', eventId }` from screen to screen — story → (a chained story) → party → run →
// result — so the last one returns to the hub showing the same event. A hunt keeps it in its run
// session (runSession.ts RunSession.back), as the battle and augment screens start with no data.
import type { HubTab } from '../core/eventHub';

/** What the event hub starts with: the event to show (default: the lobby banner's) and the tab. */
export type EventData = { eventId?: string; tab?: HubTab };

/** The way back to the hub that a screen opened from it carries: the event it showed. */
export type EventReturn = { eventId: string };

/**
 * The way back to the hub in a screen's start data: `{ eventId }` when it says `from: 'Event'` and
 * names an event, else null (the screen goes back where it always did).
 * @example const back = eventReturnOf(data); this.go(back ? 'Event' : 'Lobby', back ? hubData(back) : undefined);
 */
export function eventReturnOf(data: { from?: unknown; eventId?: unknown } | undefined): EventReturn | null {
  return data?.from === 'Event' && typeof data.eventId === 'string' && data.eventId !== '' ? { eventId: data.eventId } : null;
}

/**
 * The start data that carries `back` on to the next screen (`{}` without one).
 * @example wipeTo(this, theme, 'Run', { runId, ...carry(back) });
 */
export function carry(back: EventReturn | null): { from?: 'Event'; eventId?: string } {
  return back ? { from: 'Event', eventId: back.eventId } : {};
}

/**
 * The hub's start data for going back: the same event, on `tab`.
 * @example wipeTo(this, theme, 'Event', hubData(back));
 */
export function hubData(back: EventReturn, tab: HubTab = 'story'): EventData {
  return { eventId: back.eventId, tab };
}
