// Vitest: which drawn place stands behind a story page (src/ui/stagePaint.ts placeOf): the words of
// the script's background note pick it, and a place there is no drawing of gets none.
import { describe, expect, it } from 'vitest';
import { STAGE_NAMES, placeOf } from '../../../src/ui/stagePaint';

describe('placeOf', () => {
  it('reads the place out of the note', () => {
    expect(placeOf('재개발 구역 B블록, 해 질 녘')).toBe('redevelopment');
    expect(placeOf('헬스장 내부. 붉은 아지랑이')).toBe('gym');
    expect(placeOf('숙소 훈련실')).toBe('gym');
    expect(placeOf('숙소 공용실, 밤 11시')).toBe('dorm');
    expect(placeOf('지부 1층 사무실, 아침')).toBe('dorm');
    for (const words of ['재개발 구역', '헬스장', '숙소']) expect(STAGE_NAMES).toContain(placeOf(words));
  });

  it('shows no drawing of a place it does not have', () => {
    for (const words of ['검은 화면', '낡은 3층 건물 앞, 낮', "중앙로 '머슬팩토리' 헬스장 앞, 저녁", 'bg_village']) expect(placeOf(words)).toBeNull();
  });
});
