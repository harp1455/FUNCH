// Words for `[배경: …]` that the game turns into each of its background pictures (the game's
// data/backdrops.json, read by src/ui/storyArt.ts backdropArt). One example per row of that table,
// in its order; the game's unit test tests/unit/ui/scriptEditorTables.test.ts checks that each still
// gives its picture and that every row has one, so a change to the table shows up there.
// Spec: docs/superpowers/specs/2026-12-31-script-editor-polish-design.md §2.4

/** A background's words and the picture the game shows for them. */
export type Place = { words: string; key: string };

/** One example per row of the game's backdrop table, in the table's order. */
export const PLACES: readonly Place[] = [
  { words: '찜질방', key: 'bg_jjimjilbang' },
  { words: '야구장, 밤', key: 'bg_ballpark_night' },
  { words: '헬스장 앞, 저녁', key: 'bg_muscle_factory_night' },
  { words: '헬스장 내부, 붉은 아지랑이', key: 'bg_muscle_factory_heat' },
  { words: '깊은 숲속 오솔길, 밤', key: 'bg_forest_path_night' },
  { words: '복도', key: 'bg_hallway_day' },
  { words: '복싱 체육관, 밤', key: 'bg_boxing_gym_night' },
  { words: '훈련실, 밤', key: 'bg_highrise_gym_night' },
  { words: '자료실', key: 'bg_records_room_day' },
  { words: '사무실', key: 'bg_office_day' },
  { words: '숙소 공용실, 밤', key: 'bg_penthouse_night' },
  { words: '숙소 공용실, 낮', key: 'bg_penthouse_day' },
  { words: '재개발 구역, 해 질 녘', key: 'bg_redevelopment_dusk' },
  { words: '재개발 구역, 낮', key: 'bg_redevelopment_day' },
  { words: '숙소 건물 앞, 낮', key: 'bg_apartment_day' },
  { words: '불타는 도시, 밤', key: 'bg_city_burning_night' },
];
