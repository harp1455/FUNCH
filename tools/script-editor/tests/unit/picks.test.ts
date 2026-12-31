// The directive picker's lists and how a pick changes a value (spec 2026-12-31-script-editor-polish §2).
import { describe, expect, it } from 'vitest';
import { parse } from '../../src/core/parse';
import { castName, filterGroups, namesOnly, soundFilter, groupsFor, isOn, isPicked, looksFor, lookParts, toggleName, usedValues, withLook, withSound, type Used } from '../../src/core/picks';
import { PLACES } from '../../src/core/places';
import { DEFAULT_SETTINGS } from '../../src/core/settings';

const doc = (body: string) => parse(`# 시험\n\n- 스크립트 ID: \`t\`\n\n---\n\n${body}\n[장면 끝]\n`);
const labels = (tag: string, ...a: Parameters<typeof groupsFor> extends [string, ...infer R] ? R : never) =>
  groupsFor(tag, ...a).map(g => [g.title, g.picks.map(p => p.label)]);
const S = DEFAULT_SETTINGS;

describe('usedValues', () => {
  it('reads every directive value of the docs by tag, the last written first, the first doc first', () => {
    const a = doc('[배경: 사무실]\n지문.\n[CG: cg_a_01]\n[배경: 숙소 공용실, 밤]\n지문.\n[CG: 닫기]\n[메모: 그림 요청]');
    const b = doc('[배경: 사무실]\n[등장: 태호, 이준]\n**태호:** 응.\n[퇴장: 모두]');
    const u = usedValues([a, b]);
    expect(u.get('배경')).toEqual(['숙소 공용실, 밤', '사무실']);
    expect(u.get('CG')).toEqual(['닫기', 'cg_a_01']);
    expect(u.get('메모')).toEqual(['그림 요청']);
    expect(u.get('등장')).toEqual(['태호', '이준']);
    expect(u.get('퇴장')).toEqual(['모두']);
  });

  it('keeps only the sound name of a cue, and none for a cue without one', () => {
    const u = usedValues([doc('[효과음: sfx_door 문 여는 소리]\n지문.\n[효과음: ✎ 소리]\n[효과음: ]\n[음악: 끄기 장면 끝]\n[음악: bgm_story]\n지문.')]);
    expect(u.get('효과음')).toEqual(['sfx_door']);
    expect(u.get('음악')).toEqual(['bgm_story', '끄기']);
  });

  it('reads the lines inside branches', () => {
    const u = usedValues([doc('지문.\n> **선택지**\n> 1. 가\n> 2. 나\n\n**(1 선택)**\n[CG: cg_in_01]\n지문.\n\n**(2 선택)**\n지문.\n\n**(합류)**\n지문.')]);
    expect(u.get('CG')).toEqual(['cg_in_01']);
  });
});

describe('groupsFor', () => {
  const assets = { art: ['bg_office_day', 'cg_taeho_gym_01', 'mujin_beast_smile', 'taeho_default_neutral'], sound: ['bgm_story', 'sfx_door', 'door_creak'] };

  it('offers backgrounds the scripts use, the game picture examples, then the server background keys', () => {
    const g = labels('배경', new Map([['배경', ['사무실', '폐허, 밤']]]), assets);
    expect(g[0]).toEqual(['대본에서 쓴 곳', ['사무실', '폐허, 밤']]);
    // a used value shows once, in the first group
    expect(g[1][1]).toEqual(PLACES.map(p => p.words).filter(w => w !== '사무실'));
    expect(g[2]).toEqual(['서버의 배경 그림 (키를 그대로 씀)', ['bg_office_day']]);
  });

  it('says which place pictures the server lacks once its list is known', () => {
    const key = PLACES[0].key;
    const places = (a: Parameters<typeof groupsFor>[2]) => groupsFor('배경', new Map(), a).find(g => g.title === '그림이 있는 곳')!.picks;
    const known = places({ art: [key], sound: [] });
    expect(known[0].note).toBe(key);
    expect(known[1].note).toBe(`${PLACES[1].key} · 서버에 아직 없음`);
    expect(places(null)[1].note).toBe(PLACES[1].key);
  });

  it('says which background the scripts use the server lacks: a key as it is, a place word by its picture', () => {
    const used = new Map([['배경', ['bg_gone_day', 'bg_office_day', '사무실', '찜질방', '폐허, 밤']]]);
    const notes = (a: Parameters<typeof groupsFor>[2]) => groupsFor('배경', used, a).find(x => x.title === '대본에서 쓴 곳')!.picks.map(p => [p.label, p.note]);
    expect(notes({ art: ['bg_office_day'], sound: [] })).toEqual([
      ['bg_gone_day', '서버에 아직 없음'], ['bg_office_day', undefined], ['사무실', 'bg_office_day'], ['찜질방', 'bg_jjimjilbang · 서버에 아직 없음'], ['폐허, 밤', undefined],
    ]);
    // before the server's list is known, nothing is said to be missing
    expect(notes(null).map(n => n[1])).toEqual([undefined, undefined, 'bg_office_day', 'bg_jjimjilbang', undefined]);
  });

  it('offers 닫기, the server CGs, then used CGs, saying which the server lacks', () => {
    const g = groupsFor('CG', new Map([['CG', ['cg_old_01', 'cg_taeho_gym_01', '닫기']]]), assets);
    expect(g.map(x => x.picks.map(p => p.label))).toEqual([['닫기'], ['cg_taeho_gym_01'], ['cg_old_01']]);
    expect(g[2].picks[0].note).toBe('서버에 아직 없음');
    expect(groupsFor('CG', new Map([['CG', ['cg_old_01']]]), null)[1].picks[0].note).toBeUndefined();
  });

  it('splits the server sounds into music (bgm_) and the rest, and adds the game sound table', () => {
    const fx = groupsFor('효과음', new Map(), assets);
    expect(fx[0].picks.map(p => p.label)).toEqual(['sfx_door', 'door_creak']);
    expect(fx[fx.length - 1].title).toBe('게임 효과음 표');
    expect(fx[fx.length - 1].picks.map(p => p.label)).toContain('sfx_tap');
    const music = groupsFor('음악', new Map(), assets);
    expect(music.map(g => g.title)).toEqual(['음악 끄기', '서버의 음악', '게임 음악 표']);
    expect(music[1].picks.map(p => p.label)).toEqual(['bgm_story']);
    expect(music[2].picks.map(p => p.label)).not.toContain('bgm_story');
  });

  it('offers the screen words, and the used values for a text kind', () => {
    expect(labels('화면', new Map(), null)).toEqual([['화면 효과', ['흔들림', '번쩍']]]);
    expect(labels('연출', new Map([['연출', ['경보음']]]), null)).toEqual([['대본에서 쓴 글', ['경보음']]]);
    expect(groupsFor('시스템', new Map(), null)).toEqual([]);
  });

  it('filters by what is typed, in the label or the note', () => {
    const g = filterGroups(groupsFor('배경', new Map(), null), 'penthouse');
    expect(g.flatMap(x => x.picks.map(p => p.label))).toEqual(['숙소 공용실, 밤', '숙소 공용실, 낮']);
    expect(filterGroups(g, ' ')).toBe(g);
  });
});

describe('picking a value', () => {
  it('offers only CG keys the game reads from the scripts', () => {
    const used: Used = new Map([['CG', ['cg_taeho_gym_01', '태호 웃는 그림', '닫기']]]);
    const g = groupsFor('CG', used, null).find(x => x.title === '대본에서 쓴 CG')!;
    expect(g.picks.map(p => p.value)).toEqual(['cg_taeho_gym_01']);
  });

  it('puts the sound name first and keeps the note after it', () => {
    expect(withSound('', 'sfx_door')).toBe('sfx_door');
    expect(withSound('sfx_door 문 여는 소리', 'sfx_bell')).toBe('sfx_bell 문 여는 소리');
    expect(withSound('문 여는 소리', 'sfx_door')).toBe('sfx_door 문 여는 소리');
    expect(withSound('✎ 문 여는 소리', 'sfx_door')).toBe('sfx_door 문 여는 소리');
    expect(withSound('끄기 여기서', 'bgm_story')).toBe('bgm_story 여기서');
  });

  it('filters a sound list by a first word that is part of a name or of 끄기, not by a description', () => {
    expect(soundFilter('sfx_')).toBe('sfx_');
    expect(soundFilter('hit 세게')).toBe('hit');
    // a phone keyboard that capitalizes the first letter still filters, and the word still goes
    expect(soundFilter('Hit 세게')).toBe('hit');
    expect(withSound('Hit', 'sfx_hit', soundFilter('Hit') !== '')).toBe('sfx_hit');
    expect(soundFilter('끄')).toBe('끄');
    expect(soundFilter(' 문 여는 소리')).toBe('');
    expect(soundFilter('문 여는 소리')).toBe('');
    expect(soundFilter('')).toBe('');
  });

  it('drops the word typed to filter the list, keeping the words after it as the note', () => {
    expect(withSound('sfx_', 'sfx_hit', true)).toBe('sfx_hit');
    expect(withSound('끄', '끄기', true)).toBe('끄기');
    expect(withSound('hit 세게', 'sfx_hit', true)).toBe('sfx_hit 세게');
    expect(withSound('sfx_', 'sfx_hit')).toBe('sfx_hit sfx_');
  });

  it('switches cast names of 등장 and 퇴장 on and off, by any of their names', () => {
    expect(toggleName(S, '', '태호')).toBe('태호');
    expect(toggleName(S, '태호', '이준')).toBe('태호, 이준');
    expect(toggleName(S, '강태호, 이준', '태호')).toBe('이준');
    expect(isOn(S, '강태호, 이준', '태호')).toBe(true);
    expect(isOn(S, '강태호, 이준', '무진')).toBe(false);
    expect(toggleName(S, '태호, 이준', '모두')).toBe('모두');
    expect(toggleName(S, '모두', '태호')).toBe('태호');
    expect(toggleName(S, '전원', '모두')).toBe('');
    // a value carried over by 종류 바꾸기 keeps only the cast names (and 모두 for 퇴장)
    expect(namesOnly(S, '숙소 공용실, 밤', '등장')).toBe('');
    expect(namesOnly(S, '태호 등장', '등장')).toBe('');
    expect(namesOnly(S, '강태호, 사무실, 이준', '등장')).toBe('강태호, 이준');
    expect(namesOnly(S, '모두', '등장')).toBe('');
    expect(namesOnly(S, '모두, 밤', '퇴장')).toBe('모두');
    expect(isOn(S, '전원', '모두')).toBe(true);
  });

  it('offers the game looks, then a character server pictures as <pose>_<expression>', () => {
    const assets = { art: ['mujin_beast_smile', 'mujin_x', 'taeho_default_neutral', 'cg_mujin_01'], sound: [] };
    expect(looksFor(S, '무진', assets)).toEqual(['기본', '수인', 'beast_smile']);
    expect(looksFor(S, '강태호', assets)).toEqual(['기본', '수인', 'default_neutral']);
    expect(looksFor(S, '???', assets)).toEqual(['기본', '수인']);
    expect(lookParts('무진 수인')).toEqual({ name: '무진', look: '수인' });
    expect(lookParts('무진')).toEqual({ name: '무진', look: null });
  });

  it('reads a cast member only from a cast name, by its first name', () => {
    expect(castName(S, '강태호')).toBe('태호');
    expect(castName(S, '무진')).toBe('무진');
    expect(castName(S, '사무실')).toBeNull();
    expect(castName(S, '태호, 이준')).toBeNull();
    expect(castName(S, null)).toBeNull();
  });

  it('changes one person look and keeps the other people of the value', () => {
    expect(withLook(S, '', '무진', '수인')).toBe('무진 수인');
    expect(withLook(S, '무진 기본', '무진', '수인')).toBe('무진 수인');
    expect(withLook(S, '무진 수인, 강태호 기본', '태호', '수인')).toBe('무진 수인, 태호 수인');
    expect(withLook(S, '무진 수인', '태호', '기본')).toBe('무진 수인, 태호 기본');
    expect(withLook(S, '숙소 공용실, 밤', '이준', '기본')).toBe('이준 기본');
    // a name with no look means nothing in [모습] (the game refuses it), so it goes too
    expect(withLook(S, '태호, 이준', '태호', '기본')).toBe('태호 기본');
  });

  it('knows which kinds have a list to pick from', () => {
    expect(['배경', ' CG ', '효과음', '음악', '화면', '등장', '퇴장', '모습'].every(isPicked)).toBe(true);
    expect(['연출', '시스템', '메모', '이름'].some(isPicked)).toBe(false);
  });
});
