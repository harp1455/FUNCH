// Vitest: which installed picture stands behind a story page (src/ui/storyArt.ts, data/backdrops.json):
// every background the chapter 1 scripts name in words, the hours, and what is missing.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ScriptLine } from '../../../src/core/types';
import type { ArtResolver } from '../../../src/ui/art';
import { BACKDROP_KEYS, backdropArt, isStoryPicture, storyPictures } from '../../../src/ui/storyArt';

const all: ArtResolver = key => (BACKDROP_KEYS.includes(key) || key.startsWith('cg_') ? key : null);
const without = (...gone: string[]): ArtResolver => key => (gone.includes(key) ? null : all(key));

describe('backdropArt', () => {
  it('finds the picture of every place of the chapter 1 scripts', () => {
    const want: Record<string, string | null> = {
      '검은 화면': null,
      '검은 화면. 복도의 발소리': null,
      '밤의 도시 전경. 건물 사이로 붉은 아지랑이': 'bg_city_burning_night',
      '낡은 3층 건물 앞, 낮': 'bg_apartment_day',
      '지부장실. 서류 더미, 선풍기': 'bg_records_room_day',
      '숙소 별관 복도': 'bg_hallway_day',
      '숙소 공용실 겸 운동 공간': 'bg_penthouse_day',
      '지부 1층 사무실, 아침': 'bg_office_day',
      '재개발 구역 B블록, 오후': 'bg_redevelopment_day',
      '재개발 구역 B블록, 해 질 녘': 'bg_redevelopment_dusk',
      '숙소 공용실, 밤 11시': 'bg_penthouse_night',
      '숙소 훈련실': 'bg_highrise_gym_night',
      '숙소 훈련실, 밤': 'bg_highrise_gym_night',
      '훈련실 문 앞, 새벽': 'bg_boxing_gym_night',
      "중앙로 '머슬팩토리' 헬스장 앞, 저녁": 'bg_muscle_factory_night',
      '헬스장 내부. 붉은 아지랑이': 'bg_muscle_factory_heat',
      '헬스장 앞, 밤. 수습반 차량의 경광등': 'bg_muscle_factory_night',
      // …and the bridge scenes' gym (ch1-bridge-*.md)
      '헬스장 내부, 붉은 아지랑이': 'bg_muscle_factory_heat',
      '헬스장 앞, 밤': 'bg_muscle_factory_night',
      // …and the end of chapter 1 (ch1-05..08): the jjimjilbang and the ballpark at night, which
      // show their pictures once installed (no picture of them yet: the drawn places stand in)
      '찜질방 입구, 낮': 'bg_jjimjilbang',
      '찜질방 불가마 앞, 저녁': 'bg_jjimjilbang',
      '찜질방 휴게실, 저녁': 'bg_jjimjilbang',
      '숙소 공용실, 밤': 'bg_penthouse_night',
      '폐장한 야구장 앞, 밤': 'bg_ballpark_night',
      '야구장 관중석, 밤': 'bg_ballpark_night',
      '야구장 마운드, 새벽': 'bg_ballpark_night',
      '지부장실, 낮': 'bg_records_room_day',
      '숙소 공용실, 밤. 창밖으로 도시 야경': 'bg_penthouse_night',
      // …and the stories around the 전담 의뢰 (ch1-commission-*.md, 통합 14)
      '지부 사무실, 오후': 'bg_office_day',
      '지부 사무실, 저녁': 'bg_office_day',
      '무너진 건물 폐허, 해 질 녘': 'bg_redevelopment_dusk',
      '복싱 체육관 링 위, 밤': 'bg_boxing_gym_night',
      '깊은 숲속 오솔길, 밤': 'bg_forest_path_night',
    };
    for (const [words, key] of Object.entries(want)) expect(backdropArt(words, all), words).toBe(key);
    // …and no script of the folder names a place this list has not judged
    const dir = new URL('../../../design/narrative/scripts/', import.meta.url);
    const named = readdirSync(dir).filter(f => f !== 'README.md')
      .flatMap(f => [...readFileSync(new URL(f, dir), 'utf8').matchAll(/^\[배경: (.+)\]$/gm)].map(m => m[1]));
    expect(named.filter(words => !(words in want))).toEqual([]);
  });

  it('goes by the place the words start with, not by what they tell of it', () => {
    const want: Record<string, string | null> = {
      '숙소 거실, 밤. 창밖으로 도시 야경': 'bg_penthouse_night',
      '창밖으로 도시 야경이 보이는 거실, 밤': 'bg_penthouse_night',
      '밤, 숙소 거실': 'bg_penthouse_night',
      '태호의 아파트 거실, 밤': 'bg_penthouse_night',
      '지부 1층 사무실, 창밖으로 재개발 구역이 보인다': 'bg_office_day',
      '지부 1층 사무실. 책상 위 서류 더미': 'bg_office_day',
      '재개발 조합 사무실, 낮': 'bg_office_day',
      '아파트 단지, 오후': 'bg_apartment_day',
      '지부 건물 앞': 'bg_apartment_day',
      // inside or on top of a building is not its front
      '지부 건물 옥상, 밤': null,
      '지부 건물 지하 창고': null,
      '숙소 건물 계단': null,
      '아파트 옥상': null,
    };
    for (const [words, key] of Object.entries(want)) expect(backdropArt(words, all), words).toBe(key);
  });

  it('takes the hour from anywhere in the words, and no picture of the wrong hour outdoors', () => {
    const want: Record<string, string | null> = {
      '재개발 구역 B블록, 자정': 'bg_redevelopment_dusk',
      '재개발 구역, 심야': 'bg_redevelopment_dusk',
      '재개발 구역, 일몰': 'bg_redevelopment_dusk',
      '숙소 공용실, 자정': 'bg_penthouse_night',
      '도시 야경': 'bg_city_burning_night',
      '불타는 도시': 'bg_city_burning_night',
      '도시 전경, 아침': null,
      '맑은 아침의 도시 전경': null,
      '지부 옥상. 도시 전경이 내려다보인다, 낮': null,
      '지부 건물 앞, 밤': null,
    };
    for (const [words, key] of Object.entries(want)) expect(backdropArt(words, all), words).toBe(key);
  });

  it('keeps the drawn stage outside the intended lighting or without the picture', () => {
    expect(backdropArt('헬스장 앞, 낮', all)).toBeNull();
    expect(backdropArt('헬스장 내부, 낮', all)).toBeNull();
    expect(backdropArt('깊은 숲속 오솔길, 아침', all)).toBeNull();
    expect(backdropArt('헬스장 앞, 밤', without('bg_muscle_factory_night'))).toBeNull();
    expect(backdropArt('헬스장 내부. 붉은 아지랑이', without('bg_muscle_factory_heat'))).toBeNull();
    expect(backdropArt('깊은 숲속 오솔길, 밤', without('bg_forest_path_night'))).toBeNull();
  });

  it('shows the jjimjilbang at any hour and the ballpark only after dark, and neither before its picture is installed', () => {
    expect(backdropArt('한증막, 새벽', all)).toBe('bg_jjimjilbang');
    expect(backdropArt('사우나 복도', all)).toBe('bg_jjimjilbang');
    expect(backdropArt('구장 더그아웃, 야간', all)).toBe('bg_ballpark_night');
    expect(backdropArt('야구장 관중석, 낮', all)).toBeNull();
    expect(backdropArt('찜질방 입구, 낮', without('bg_jjimjilbang'))).toBeNull();
    expect(backdropArt('야구장 관중석, 밤', without('bg_ballpark_night'))).toBeNull();
  });

  it('keeps the ballpark picture off the other grounds and halls that end in 구장', () => {
    const want: Record<string, string | null> = {
      '문 닫은 구장 앞, 밤': 'bg_ballpark_night',
      '축구장, 밤': null,
      '축구장 관중석, 밤': null,
      '농구장, 밤': null,
      '배구장, 밤': null,
      '족구장, 밤': null,
      '동네 당구장, 밤': null,
      '탁구장, 저녁': null,
    };
    for (const [words, key] of Object.entries(want)) expect(backdropArt(words, all), words).toBe(key);
  });

  it('takes a picture the script names itself, whatever the table says', () => {
    expect(backdropArt('bg_office_day', all)).toBe('bg_office_day');
    expect(backdropArt('bg_village', key => key)).toBe('bg_village');
    expect(backdropArt('bg_village', all)).toBeNull();
  });

  it('shows the place at another hour while the picture of the hour is missing, never a later hour by day', () => {
    expect(backdropArt('숙소 공용실, 밤 11시', without('bg_penthouse_night'))).toBe('bg_penthouse_day');
    expect(backdropArt('숙소 공용실, 낮', without('bg_penthouse_day'))).toBeNull();
    expect(backdropArt('숙소 공용실, 밤 11시', () => null)).toBeNull();
  });
});

describe('story pictures', () => {
  it('are the CGs and the backgrounds of the table; the screens\' own pictures are not', () => {
    for (const key of ['cg_taeho_gym_01', 'bg_office_day']) expect(isStoryPicture(key), key).toBe(true);
    for (const key of ['bg_title', 'bg_lobby', 'bg_gym', 'bg_redevelopment', 'taeho_default_neutral', 'cutin_mujin', 'thumb_ch1_intro']) {
      expect(isStoryPicture(key), key).toBe(false);
    }
  });

  it('of a script are each listed once, without what is not installed or not a picture', () => {
    const lines: ScriptLine[] = [
      { text: 'a', bg: '검은 화면' }, { text: 'b', bg: '지부 1층 사무실, 아침' }, { text: 'c', cg: 'cg_taeho_gym_01' }, { text: 'd', cg: '' },
      { text: 'e', bg: '지부 1층 사무실, 밤' }, { text: 'f', bg: '' }, { text: 'g', cg: 'cg_gone' },
    ];
    expect(storyPictures(lines, without('cg_gone'))).toEqual(['bg_office_day', 'cg_taeho_gym_01']);
  });
});
