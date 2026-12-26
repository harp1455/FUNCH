// The 19+ question on Boot's card (critique 45): asked before anything is fetched, until the
// player says yes once on this device (src/core/adultCheck.ts keeps the answer). 아니요 says the
// game is not for them and offers the way back to the question; the game cannot close itself.
import type { BootCard, CardView } from './bootCard';

/** What Boot publishes while the question is up (window.game.state.boot). */
export type AdultGateView = { step: 'adult'; phase: 'ask' | 'refused'; card: CardView | null };

/** The question's words. */
export const ADULT_COPY = {
  title: '성인 확인',
  ask: 'FUNCH는 성인을 위한 게임입니다. 19세 이상입니까?',
  refused: '19세 미만은 이용할 수 없습니다.',
  yes: '예',
  no: '아니요',
  back: '처음으로',
} as const;

/**
 * Asks on `card` and resolves once the player has said yes (the card stays up, its buttons off,
 * until the caller clears it: the answer is still to be written). `publish` is called with every
 * state shown.
 * @example await askAdult(card, view => publishState(this, 'boot', view)); await confirmAdult(store); card.clear();
 */
export function askAdult(card: BootCard, publish: (view: AdultGateView) => void): Promise<void> {
  return new Promise<void>((resolve) => {
    let answered = false;
    const ask = (): void => {
      card.show({
        title: ADULT_COPY.title, body: ADULT_COPY.ask,
        buttons: [
          { name: 'adult-no', label: ADULT_COPY.no, onTap: refuse },
          { name: 'adult-yes', label: ADULT_COPY.yes, primary: true, onTap: yes },
        ],
      });
      publish({ step: 'adult', phase: 'ask', card: card.view() });
    };
    const refuse = (): void => {
      if (answered) return;
      card.show({
        title: ADULT_COPY.title, body: ADULT_COPY.refused,
        buttons: [{ name: 'adult-back', label: ADULT_COPY.back, onTap: () => { if (!answered) ask(); } }],
      });
      publish({ step: 'adult', phase: 'refused', card: card.view() });
    };
    const yes = (): void => {
      if (answered) return;
      answered = true;
      resolve();
    };
    ask();
  });
}
