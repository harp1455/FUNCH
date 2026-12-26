// Vitest: which drawn place stands behind a story page (src/ui/stagePaint.ts placeOf): the words of
// the script's background note pick it, and a place there is no drawing of gets none.
import { describe, expect, it } from 'vitest';
import { STAGE_NAMES, isDark, placeOf } from '../../../src/ui/stagePaint';

describe('placeOf', () => {
  it('reads the place out of the note', () => {
    expect(placeOf('재개발 구역 B블록, 해 질 녘')).toBe('redevelopment');
    expect(placeOf('헬스장 내부. 붉은 아지랑이')).toBe('gym');
    expect(placeOf('숙소 훈련실')).toBe('gym');
    expect(placeOf('숙소 공용실, 밤 11시')).toBe('dorm');
    expect(placeOf('지부 1층 사무실, 아침')).toBe('dorm');
    for (const words of ['재개발 구역', '헬스장', '숙소']) expect(STAGE_NAMES).toContain(placeOf(words));
  });

  it('reads the bathhouse and the ballpark of the chapter 1 hunts', () => {
    expect(placeOf('찜질방 불가마 앞, 밤')).toBe('sauna');
    expect(placeOf('찜질방 휴게실')).toBe('sauna');
    expect(placeOf('사우나 탈의실')).toBe('sauna');
    expect(placeOf('한증막 안')).toBe('sauna');
    expect(placeOf('폐장한 야구장, 밤')).toBe('ballpark');
    expect(placeOf('구장 관중석')).toBe('ballpark');
    expect(placeOf('더그아웃 안')).toBe('ballpark');
    expect(placeOf('마운드 위, 조명탑 불빛')).toBe('ballpark');
    for (const words of ['찜질방', '야구장']) expect(STAGE_NAMES).toContain(placeOf(words));
  });

  it('shows no drawing of a place it does not have', () => {
    for (const words of ['검은 화면', '낡은 3층 건물 앞, 낮', "중앙로 '머슬팩토리' 헬스장 앞, 저녁", 'bg_village']) expect(placeOf(words)).toBeNull();
  });

  it('tells darkness from a place', () => {
    for (const words of ['검은 화면', '검은 화면, 빗소리', '암전']) expect(isDark(words)).toBe(true);
    for (const words of ['재개발 구역', '검은 정장의 남자들이 선 복도', 'bg_village']) expect(isDark(words)).toBe(false);
  });
});
