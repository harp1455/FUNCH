# 게임에서 복사한 코드

게임이 대본 md를 읽는 해석기를 그대로 복사해 둔 곳. 앱의 "게임 검사"가 이 해석기로 md를 읽어 보고 게임이 못 읽는 줄을 알려 주며, 꾸러미용 JSON도 이 해석기의 출력이다(`src/core/game.ts`). 고치지 말고 게임 쪽이 바뀌면 다시 복사한다.

| 파일 | 원본 (게임) | 복사한 커밋 |
|---|---|---|
| `scriptMd.ts` | `src/core/scriptMd.ts` | `claude/project-thread-6xj7wx` (`[메모: …]`, `[효과음: …]`, `[음악: …]`은 화면에 안 나오고 비어도 됨, 장면 제목 `shown` 추가) |
| `types.ts` | `src/core/types.ts`의 `ScriptLine`만 | `claude/project-thread-qqqt1f` (`exit` 추가) |

`tests/unit/gameCheck.test.ts`가 챕터 1 초안이 이 해석기로 읽히는지 확인한다.
