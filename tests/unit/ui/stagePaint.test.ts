// Vitest: which drawn place stands behind a story page (src/ui/stagePaint.ts placeOf): the words of
// the script's background note pick it, and a place there is no drawing of gets none.
import { describe, expect, it } from 'vitest';
import { STAGE_NAMES, isDark, placeOf, stageLook } from '../../../src/ui/stagePaint';
import { loadBasePack } from '../../../src/core/content';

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

  it('shows no inside drawing outside a building, and keeps it for what stands inside', () => {
    // Outside: the street shows (StoryStage falls back to it when placeOf has nothing).
    for (const words of ['숙소 입구', '숙소 앞, 밤', '지부 건물 앞', '헬스장 정문', '낡은 건물 밖']) {
      expect(placeOf(words), words).toBeNull();
    }
    // Inside, even with 앞 in the note.
    expect(placeOf('찜질방 불가마 앞, 밤')).toBe('sauna');
    expect(placeOf('야구장 더그아웃 앞')).toBe('ballpark');
    expect(placeOf('훈련실 문 앞, 새벽')).toBe('gym');
  });

  it('draws the jjimjilbang and the ballpark whole, their front and entrance too, as their story pictures stand for all of them', () => {
    // data/backdrops.json bg_jjimjilbang and bg_ballpark_night take these notes; until they are installed the drawing does.
    for (const words of ['찜질방 입구, 낮', '찜질방 앞', '사우나 건물 앞', '한증막 밖']) expect(placeOf(words), words).toBe('sauna');
    for (const words of ['폐장한 야구장 앞, 밤', '야구장 입구', '구장 정문']) expect(placeOf(words), words).toBe('ballpark');
    // Not a court that only ends in 구장.
    expect(placeOf('축구장 앞, 밤')).toBeNull();
  });

  it('takes 구장 alone for a ballpark, but not the other courts and fields that end in it', () => {
    expect(placeOf('구장 관중석')).toBe('ballpark');
    expect(placeOf('텅 빈 구장, 밤')).toBe('ballpark');
    for (const words of ['축구장, 밤', '농구장 옆', '배구장', '족구장 앞']) expect(placeOf(words), words).toBeNull();
  });

  it('leaves out of the ballpark the same courts and halls the story picture leaves out (data/backdrops.json bg_ballpark_night)', () => {
    // The backdrops row's place starts ^(?!.*[축농배족탁당피정]구장): a note naming one of them anywhere is no ballpark.
    for (const words of ['축구장', '축구장 관중석, 밤', '당구장', '동네 당구장, 밤', '탁구장', '탁구장 안', '피구장', '정구장 관중석']) {
      expect(placeOf(words), words).not.toBe('ballpark');
    }
    expect(placeOf('문 닫은 구장, 밤')).toBe('ballpark');
    expect(placeOf('야구장 관중석, 밤')).toBe('ballpark');
  });

  it('draws a rooftop as the open city of the street', () => {
    for (const words of ['옥상, 밤', '숙소 옥상, 밤', '지부 건물 옥상']) expect(placeOf(words), words).toBe('redevelopment');
  });

  it('shows no drawing of a place it does not have', () => {
    for (const words of ['검은 화면', '낡은 3층 건물 앞, 낮', "중앙로 '머슬팩토리' 헬스장 앞, 저녁", 'bg_village']) expect(placeOf(words)).toBeNull();
  });

  it('tells darkness from a place', () => {
    for (const words of ['검은 화면', '검은 화면, 빗소리', '암전']) expect(isDark(words)).toBe(true);
    for (const words of ['재개발 구역', '검은 정장의 남자들이 선 복도', 'bg_village']) expect(isDark(words)).toBe(false);
  });
});

describe('stageLook', () => {
  it('draws a hunt stage as itself, the 전담 의뢰 ring as the gym, and any other place as the street', () => {
    expect(stageLook('gym')).toBe('gym');
    expect(stageLook('sauna')).toBe('sauna');
    expect(stageLook('old_ring')).toBe('gym');
    expect(stageLook('rescue_site')).toBe('redevelopment');
    expect(stageLook('nowhere')).toBe('redevelopment');
  });

  it('has a drawing for the stage of every base pack hunt', () => {
    const stages = Object.values(loadBasePack().runs).map((r) => r.stage ?? 'redevelopment');
    for (const s of stages) expect(STAGE_NAMES, s).toContain(stageLook(s));
  });
});
