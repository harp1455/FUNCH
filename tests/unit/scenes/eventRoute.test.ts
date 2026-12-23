// The way back to the event hub (src/scenes/eventRoute.ts, spec D6): what a screen opened from the
// hub reads from its start data, and what it carries on to the next screen.
import { describe, expect, it } from 'vitest';
import { carry, eventReturnOf, hubData } from '../../../src/scenes/eventRoute';

describe('eventReturnOf', () => {
  it('reads the way back when the data says it came from the hub and names an event', () => {
    // Arrange
    const data = { sceneId: 'winter_story_1', from: 'Event', eventId: 'winter' };

    // Act
    const back = eventReturnOf(data);

    // Assert
    expect(back).toEqual({ eventId: 'winter' });
  });

  it('reads no way back from other screens, from no data, or without an event id', () => {
    // Arrange
    const others = [undefined, {}, { from: 'Lobby', eventId: 'winter' }, { from: 'Event' }, { from: 'Event', eventId: '' }, { from: 'Event', eventId: 7 }];

    // Act
    const backs = others.map(eventReturnOf);

    // Assert
    expect(backs).toEqual([null, null, null, null, null, null]);
  });
});

describe('carry and hubData', () => {
  it('carries the way back on to the next screen, and nothing without one', () => {
    // Act
    const on = carry({ eventId: 'winter' });
    const off = carry(null);

    // Assert
    expect(on).toEqual({ from: 'Event', eventId: 'winter' });
    expect(off).toEqual({});
    expect(eventReturnOf(on)).toEqual({ eventId: 'winter' });
  });

  it('opens the hub on the same event, on the story tab unless another is named', () => {
    // Act
    const story = hubData({ eventId: 'winter' });
    const rewards = hubData({ eventId: 'winter' }, 'rewards');

    // Assert
    expect(story).toEqual({ eventId: 'winter', tab: 'story' });
    expect(rewards).toEqual({ eventId: 'winter', tab: 'rewards' });
  });
});
