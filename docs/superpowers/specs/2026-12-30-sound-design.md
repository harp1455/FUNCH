# 소리 (통합 할 일 13)

- 요청: 사용자 2026-12-30 "12번부터 다시 재개해주세요!" (통합 9~15번은 검토 문서의 추천안으로 먼저 만들기).
- 검토 문서: Claude Doc 「FUNCH 통합 할 일 9~15번 검토」 13번 줄. 남은 일: 소리 켜기와 음량 설정, 소리 파일을 콘텐츠로 받기, 대본 태그 재생, 대본용 화면 효과 `[화면: 흔들림]` 같은 명령, 전투·결과 효과음. 추천안: mp3·ogg·m4a, 음량은 끄기/작게/보통, 소리 파일은 R2 `funch/upload/sound/`에만(저장소에는 넣지 않음). "소리 파일이 오기 전까지는 틀과 설정까지."
- 지금 R2 `funch/upload/sound/`는 비어 있다. 그래서 이 일은 틀, 설정, 받는 길, 재생 자리까지다. 파일이 없으면 게임은 지금처럼 조용하고, 소리 장치도 만들지 않으며, 오류도 경고도 내지 않는다.
- 소리 이름(키), 음량 값, 화면 효과의 세기는 임시다. 사용자가 듣고 고친다.

## 규칙

1. 메뉴에 「소리」 줄을 맨 끝(9번째)에 더한다: 끄기 / 작게 / 보통. 처음 값은 보통. 줄 순서는 그대로 두고 끝에만 붙인다(검토 문서: 줄 순서는 한 번 정해 두고 지킨다). 줄이 9개라 메뉴가 넘겨진다.
2. 음량 하나가 음악과 효과음을 함께 정한다. 끄기면 소리 장치를 만들지 않고, 이미 있으면 멈춰 둔다(닫지 않음). 끈 동안에도 "지금 틀어야 할 음악"은 기억해서, 다시 켜면 그 곡부터 나온다. 끈 동안 청한 효과음은 버린다(켤 때 한꺼번에 나지 않게).
3. 소리 파일은 사용자가 R2 `funch/upload/sound/<이름>.<mp3|ogg|m4a>`에 손으로 올린다(그림과 같음). 이름은 그림 이름 규칙(영문 소문자·숫자를 `_`로 잇기), 확장자는 소문자이고, `raw_`로 시작하면 받지 않는다.
4. 콘텐츠 배포가 소리를 그림처럼 `funch/live/sound/<sha 앞 12자>/<이름>.<형식>`에 올리고 manifest에 싣는다. 한 파일이 8 MiB를 넘거나 형식과 내용이 맞지 않으면(파일 머리 검사) 그 파일만 빼고 개수만 기록한다. 배포 전체를 막지 않는다. 검사를 먼저 하고, 통과한 것 중에서 이름마다 하나만 mp3, m4a, ogg 차례로 고른다. 8 MiB는 휴대폰이 받을 때 파일을 메모리에 여러 벌 들고 있기 때문이다(앱의 32 MiB 거절선과 별개).
5. 소리는 쓸 때 읽는다(이야기 그림처럼). 부팅 때는 이름과 크기만 안다.
   - 음악은 압축된 채로 재생한다(`<audio>`를 blob 주소로 열어 Web Audio 음량에 잇기). 다 풀면 3분짜리가 약 66 MB라서다. 최근 곡의 파일은 기억해 두어(압축 크기 한도) 화면을 오갈 때 다시 읽지 않는다.
   - 효과음은 풀어서 기억한다. 한도는 푼 크기(샘플 수 × 채널 × 4바이트)로 세고, 오래 안 쓴 것부터 버린다. 크기가 효과음 한도(manifest 크기로 판단)를 넘는 파일은 효과음으로 풀지 않는다.
   - 화면은 들어올 때 쓸 효과음을 미리 준비시킨다(`prepare`). 아직 준비 안 된 효과음은 늦게 내지 않고 버린다(늦은 타격음, 건너뛴 뒤 나는 소리가 없게). 소리 끄기에서 준비시킨 목록은 기억했다가 소리를 다시 켜면 그때 준비한다(이야기 메뉴에서 소리를 켠 뒤 첫 효과음이 빠지지 않게). 화면의 목록은 마지막으로 준비시킨 화면의 것이다. 부팅 때 Boot가 맡긴 모든 일의 효과음 목록(`keep`)은 화면의 목록이 바꾸지 않고 따로 두어, 끄기에서 켤 때마다 화면의 목록과 함께 아직 풀리지 않은 것을 푼다(끄기로 부팅해 이야기에서 켠 뒤 소탕·토벌 포기로 온 결과 화면의 띠가 빠지지 않게).
   - 음악 요청마다 순번을 매겨, 늦게 읽힌 옛 요청은 틀지 않는다.
6. 앱이 뒤로 가면 소리를 멈추고, 돌아오면 다시 낸다(끄기면 다시 내지 않음). 웹에서는 `visibilitychange`(`visibilityState`)와 문서의 `pause`/`resume` 이벤트, 안드로이드에서는 그와 함께 `@capacitor/app`의 pause/resume을 본다. 이유마다 따로 표시해 두고 모두 풀렸을 때만 다시 낸다.
7. 모든 화면에 음악이 정해져 있다(`data/sounds.json`의 `music`). 그 화면에 들어오면 그 곡을 청한다. 같은 곡이면 끊지 않고 잇고, 그 이름의 파일이 없으면 음악을 끈다. 그래서 어떤 길로 왔든 화면의 음악은 같다.
   - title: `bgm_title`; greet, lobby, party, gallery, album, event: `bgm_lobby`; care: `bgm_care`; run, battle: `bgm_battle`; result: `bgm_result`; story: `bgm_story`.
   - 증강 고르기(전투 위에 뜨는 화면)와 UiKit은 음악을 청하지 않는다.
8. 대본 `[음악: 이름]`은 그 줄부터 그 곡, `[음악: 끄기]`는 음악 끄기. `[효과음: 이름]`은 그 줄이 나올 때 한 번. 값의 첫 낱말이 소리 이름 꼴일 때만 소리다. 그 뒤 글은 메모(`[효과음: sfx_door 문 여는 소리]`). 비었거나 한글 설명, ✎ 메모만 있으면 지금처럼 아무것도 하지 않는다. 이름의 파일이 없어도 오류가 아니다.
9. 대본의 소리 표시는 줄을 만들지 않고 다음 줄에 붙는다. 다음 줄 대신 붙는 곳: 선택지 머리(`> **선택지**`) 앞이면 선택지를 단 그 줄, 한 줄로 끝나는 `[장면 끝]` 앞이면(`(합류)` 뒤라도 그 합류에 한 갈래만 왔으면) 그 끝 줄. 그 밖에 같은 길에 붙을 줄이 없으면(`(N 선택)`·`(합류)` 앞, 여러 갈래가 함께 끝나는 장면 끝 앞, 장면 끝 뒤, 대본 맨 끝) 버린다. 대본 검사는 소리 때문에 더 엄격해지지 않는다.
10. 이야기의 음악은 지금까지 읽은 길에서 마지막 `[음악: …]`로 정한다(배경·CG와 같음). 그래서 건너뛰기, 다시 보기, 갈래에서도 맞다. 이야기가 열릴 때 시작 줄의 음악(없으면 표의 `story`)을 청한다. 건너뛰기(빨리 보기 포함) 동안 넘긴 쪽, 건너뛰기가 멈춘 그 쪽은 효과음과 화면 효과를 내지 않고, 음악은 건너뛰기가 멈춘 뒤 맞춘다.
11. `[화면: 흔들림]`은 화면 전체를 짧게 흔들고, `[화면: 번쩍]`은 화면을 하얗게 한 번 번쩍인다. 메뉴의 「화면 흔들림」을 끄면 이야기의 흔들림도 없다(번쩍은 그대로). 모르는 낱말(`[화면: 어두워짐]`)은 지금처럼 화면 설명 글로 나온다.
12. 전투·결과·증강·버튼에 효과음 자리를 둔다(`data/sounds.json`의 `sfx`). 같은 소리는 짧은 간격 안에 다시 내지 않고, 동시에 나는 효과음 수에 한도를 둔다. 건너뛰면(컷인, 협공, 결과 화면) 아직 안 난 소리는 내지 않고, 컷인·협공의 울리던 소리는 짧게 줄여 멈춘다.

## 옛 APK와 옛 대본

- 옛 APK도 manifest의 소리 파일을 받아서 검사하고 보관만 한다(03 §8.3). 쓰지는 않는다. 소리를 처음 실은 배포 한 번은 소리 크기가 받기 크기에 들어가 "크게 받을까요?" 물음(8 MiB)이 날 수 있고, 같은 배포의 대본도 그 받기와 함께 온다. 그 뒤 배포는 이미 받은 소리를 다시 받지 않는다.
- `appVersion`(0.1.0)과 `PROGRESS_VERSION`은 올리지 않는다. 설정 `sound`는 옛 APK가 모르는 칸이라 버린다(새 APK로만 가므로 문제없음).
- 대본 줄의 새 칸(`music`, `sfx`, `screen`)은 소리 이름 꼴이나 아는 화면 낱말이 있을 때만 생긴다. 지금 저장소와 R2 대본에는 그런 표시가 없다. 대본 지문(`scriptHash`)은 이 세 칸을 빼고 계산해서, 사용자가 R2 대본에 소리만 채워도 지문이 그대로다(새 APK). 옛 APK는 모든 칸으로 지문을 내므로, 소리를 채운 대본은 옛 APK의 대체 부팅(받은 팩을 못 읽을 때)에서 잠긴다(지금 대사를 고친 대본과 같음).
- 옛 APK의 검사(`validatePack`)는 모르는 칸을 무시한다. 새 APK도 이 칸들이 틀리면 그 칸만 무시하고 팩을 버리지 않는다(`scriptTeasers`와 같음).
- `[화면: 흔들림]`은 지금 화면 설명 글("화면: 흔들림")이다. 새 해석기는 아는 낱말을 `screen` 칸으로 옮긴다. 새 해석기로 만든 팩을 받은 옛 APK는 아무것도 보여 주지 않는다(글보다 낫다).
- 대본 편집 앱은 게임 해석기를 그대로 복사해 쓴다(`tools/script-editor/src/vendor/game/`). 그래서 해석기는 계속 types 밖의 것을 들여오지 않고, 소리 이름 규칙(`SOUND_NAME`, `soundKey`, 끄기 낱말)은 해석기 안에 두고 `src/core/sound.ts`가 거기서 가져온다. 해석기를 바꾸면 같은 PR에서 다시 복사한다. 폰의 편집 앱은 다시 빌드할 때까지 옛 해석을 보여 준다(검사는 더 엄격해지지 않으므로 막히지 않음).

## 코드

### PR 1: 소리 설정과 소리 파일 받기, 화면 음악

- `src/core/settings.ts`: `Sound = 'off' | 'low' | 'normal'`, `Settings.sound`(필수, 기본 `'normal'`; 메뉴는 `settings[key] === id`로 고른 칸을 칠하므로 필수), `SOUNDS` 이름표(끄기/작게/보통), 너그러운 읽기. `applySettings`는 바꾸지 않는다(음량은 Tuning이 아님). 머리 설명의 줄 목록도 고친다. `care.test.ts`의 통째 비교 7개에 `sound: 'normal'`을 넣고, 읽기 경우(없음, 틀림, low, off)를 더한다.
- `data/config.json`: `volume`(보통, 지금 0.5를 그대로 씀), `volumeLow` 0.2, `musicVolume` 0.6, `sfxVolume` 1, `musicFadeMs` 600, `musicCacheMb` 24(압축 파일), `sfxCacheMb` 32(푼 샘플), `sfxMaxKb` 1024, `sfxGapMs` 60, `sfxVoices` 6, `bigFileKb` 2048(받기 아래). `tuning.ts`가 `sound` 묶음으로 읽는다.
- `data/sounds.json`(APK 기본 데이터, 팩 아님): `music`(화면 → 이름, 규칙 7), `sfx`(일 → 이름; PR 3에서 채움). 이 표가 사용자가 올릴 파일 이름 목록이다.
- `src/core/distribution.ts`: `SOUND_TYPES`(mp3, m4a, ogg 차례; m4a에 숫자가 있으니 `[a-z0-9]+`로 읽음), `SOUND_PATH`(`sound/<12 hex>/<이름>.<형식>`), `SOUND_MAX_BYTES` 8 MiB, `buildRelease`의 소리 갈래(이름·raw_·형식, 크기, 머리 검사 뒤 형식 순위), `packSound(manifest)`, `installedSound(store, packId, want)`. `Release.refused`에 빠진 소리 개수(이유별, 이름 없이).
- `src/core/update.ts stageUpdate`: manifest 크기가 `bigFileKb`를 넘는 파일은 다른 파일 뒤에 하나씩 받는다(첫 받기의 병렬 3에서도). 휴대폰이 큰 파일 여러 벌을 동시에 메모리에 들지 않게.
- `android/.../AppUpdatePlugin.java fetchBytes`: `Throwable`을 잡아 메모리가 모자란 받기는 앱이 꺼지지 않고 그 받기만 실패하게. `MainActivity.onCreate`: `setVolumeControlStream(AudioManager.STREAM_MUSIC)`(소리가 잠깐 없을 때도 음량 버튼이 벨소리가 아닌 게임 소리를 바꾸게).
- `tools/content/publish.mjs`: 요약 줄에 소리 개수, 빠진 소리는 이유별 개수만 경고(이름은 공개 기록에 쓰지 않음).
- `.github/workflows/content.yml`: `sound` 폴더를 pack.json·manifest보다 먼저 1년 캐시로 올림(경로가 내용으로 정해져 안전), 연결 검사와 마지막 검사에 소리 개수.
- `.gitignore`: `*.mp3`, `*.ogg`, `*.wav`, `*.m4a`, `*.aac`, `*.opus`, `*.flac`(소리 파일이 실수로 저장소에 들어가지 않게).
- `src/core/sound.ts`(순수): 음량 계산(`levelGain`), 소리 표(`SOUND_TABLE`, `MusicScreen`), 효과음 간격·동시 수(`SfxGate`), 크기 한도 기억(`SoundCache`).
- `src/platform/sound.ts`: `SoundPlayer`. Phaser 소리 관리자를 쓰지 않는다(`main.ts`의 `noAudio: true`는 그대로). 필요한 것은 만들 때 받는다: `makeContext`(Boot가 `hook.ts audioContext()`를 넘김, 시험이 가짜를 넣는 자리), `makeMedia`(음악용 `<audio>`), 설치된 소리의 이름·크기와 읽기, `publish(state)`(Boot가 `publishGlobalState`로 `window.game.state.sound`에), 시계. `src/scenes`와 `hook.ts`를 들여오지 않는다(단위 시험이 Node에서 돌게). 상태 규칙:
  - 장치는 한 번만, 끄기가 아니고 설치된 소리를 처음 청할 때 만든다. 웹에서 손대기 전이면 막힌 채로 생기고, 문서 단위 `pointerup`, `touchend`, `mousedown`, `keydown`(Escape 빼고)에서 `resume()`한 뒤 그 귀를 뗀다.
  - 끄기: 음량을 0으로 줄이고 효과음을 멈추고 `suspend()`(닫지 않음). 켜기: `resume()` 뒤 기억한 음악.
  - 장치가 `running`이 아니면 효과음은 버린다.
  - `resume`, `suspend`, `decodeAudioData`, `play()`는 모두 잡아서 이름마다 `console.warn` 한 번(시험이 `console.error`와 처리 안 된 거절을 실패로 봄). 풀지 못한 이름은 다시 쓰지 않는다.
  - 음악: 곡마다 `<audio loop>` 하나를 blob 주소(형식에 맞는 MIME)로 열고 `createMediaElementSource`로 음악 음량에 잇는다. 바꿀 때 `musicFadeMs`로 엇갈려 줄이고 키운다. 뒤로 가면 `pause()`, 돌아오면 `play()`. blob 주소는 그 곡을 버릴 때만 푼다.
  - 상태 내기: 음량, 장치 상태(`none`, `suspended`, `running`), 청한 음악, 나는 음악, 이름별 시작 횟수.
- `src/scenes/ctx.ts`: `GameCtx.sound`(`SoundPlayer`, `import type`만). `commitSettings`가 새 음량을 알린다(설정을 바꾸는 곳이 여섯 화면이라 한곳에서).
- `src/scenes/BootScene.ts`: 설치된 manifest의 소리 이름과 크기를 모아 플레이어를 만든다(바이트는 읽지 않음). 앱 복귀와 숨김 감시를 붙인다.
- 화면 음악: 규칙 7의 화면이 `create`에서 표의 곡을 청한다(Story는 표의 `story`; PR 2에서 시작 줄의 음악으로 바뀜).
- `GameMenu.ts ROWS` 끝에 `sound` 줄, 머리 설명의 줄 목록.
- 시험 장치: `tests/integration/contentServer.ts`의 `release()`가 소리 파일(코드로 만든 머리 + 채움 바이트, 저장소 파일 아님)을 `sound/<sha12>/`에 싣는다.
- 문서: `design/game-structure.md`(메뉴 줄, 소리 절), `docs/handoff/06-distribution.md`(버킷 배치, 올리는 규칙, 처음 소리 배포의 받기 물음), `docs/handoff/03-content-pack-format.md` §8.3, `content.yml` 머리 설명.

### PR 2: 대본 `[음악:]` `[효과음:]` `[화면:]`

- `src/core/types.ts ScriptLine`(그리고 편집 앱의 복사본): `music?: string`(이름, `''`는 끄기), `sfx?: string[]`, `screen?: ('shake' | 'flash')[]`.
- `src/core/scriptMd.ts`: `SOUND_NAME`, `soundKey`, `MUSIC_OFF`를 여기에 두고 내보낸다(`sound.ts`는 여기서 가져옴). 소리 표시는 `waiting()`에 들지 않는 따로 둔 대기열에 넣어 `push`가 다음 줄에 붙이고, 규칙 9의 자리에서는 앞 줄에 붙이거나 버린다. `[화면: 흔들림|번쩍]`은 지금의 설명 글 자리(`waiting()` 안)에서 `screen`으로 간다(지금 대본이 이미 지키는 규칙이라 더 엄격해지지 않음). 편집 앱의 복사본과 README 줄, `FORMAT.md`, `design/narrative/scripts/README.md`(버리는 자리 목록 포함)를 함께 고친다.
- `src/core/standIn.ts scriptHash`: `music`, `sfx`, `screen`을 빼고 계산(이 칸이 없는 줄은 지금과 같은 값).
- `src/core/story.ts`: `musicAt(cursor, pack)`(읽은 길의 마지막 음악; 없으면 undefined), 팩의 틀린 값을 거르는 `lineSfx`·`lineScreen`, 미리 읽을 효과음 `scriptSfx`.
- `src/scenes/StoryScene.ts`: `create`에서 `musicAt(시작) ?? 표의 story`를 청하고 대본의 효과음을 `prepare`. `showLine`은 `show()` 전에 읽은 건너뛰기 값으로, 건너뛰기가 아니면 그 줄의 `sfx`와 `screen`을 내고 음악이 바뀌었으면 청한다. `watch()`에서 건너뛰기가 켜짐에서 꺼짐으로 바뀌면 `musicAt`으로 음악을 맞추고, 건너뛰기가 어떤 쪽(선택지, 마지막 쪽)에 와서 멈추면 `showLine`이 바로 맞춘다(한 프레임 안에 켜졌다 멈춰 `watch()`가 켜진 것을 못 본 때도). 흔들림은 `cameras.main.shake`, 번쩍은 `cameras.main.flash`, 길이와 세기는 config(`storyShakeMs`, `storyShakeIntensity`, `storyFlashMs`), 「화면 흔들림」 끄기면 흔들림을 건너뜀.

### PR 3: 전투·결과 효과음과 버튼 소리

- `data/sounds.json sfx`: 일(키) → 소리 이름. 키는 `src/core/sound.ts SFX_KEYS`(`SfxKey`)에만 있고 표와 같아야 한다(단위 시험). 여러 키가 한 파일을 가리켜도 된다(두 차례 띠). 이름은 임시다.

  | 키 | 언제 | 이름 |
  |---|---|---|
  | `battle.start` | 「전투 개시」 띠 | `sfx_battle_start` |
  | `battle.turn.ally`, `battle.turn.enemy` | 「아군의 차례」「적의 차례」 띠 | `sfx_turn` |
  | `battle.hit.normal` | 보통 타격(되받아친 피해 포함) | `sfx_hit` |
  | `battle.hit.crit` | 치명타 | `sfx_hit_crit` |
  | `battle.hit.weak` | 약점(자세를 깎은 타격) | `sfx_hit_weak` |
  | `battle.hit.rush` | 돌진(연타 기술, 협공의 연타 줄) | `sfx_hit_rush` |
  | `battle.hit.block` | 막기 | `sfx_block` |
  | `battle.hit.perfect` | 완벽한 막기 | `sfx_block_perfect` |
  | `battle.hit.finish` | 마무리(필살기의 마지막 타격, 협공의 마지막 타격) | `sfx_hit_finish` |
  | `battle.ring` | 막기 고리가 좁혀지기 시작(연습의 「한 번 더」도) | `sfx_ring` |
  | `battle.ring.miss` | 막기 실패(고리가 실패로 끝날 때) | `sfx_block_miss` |
  | `battle.ult` | 필살기 컷인 | `sfx_cutin` |
  | `battle.ult.out` | 컷인의 돌진(`cues.out`) | `sfx_cutin_strike` |
  | `battle.rally` | 전원 협공 컷 | `sfx_rally` |
  | `battle.break` | 자세 붕괴(행동마다 한 번) | `sfx_break` |
  | `battle.ko` | 쓰러짐(한 번에 여럿이 쓰러져도 한 번) | `sfx_down` |
  | `battle.win`, `battle.lose` | 「승리」「패배」 띠 | `sfx_win`, `sfx_lose` |
  | `result.win`, `result.lose` | 결과 화면의 띠(토벌·소탕 완료 / 토벌 실패) | `sfx_result_win`, `sfx_result_lose` |
  | `result.levelup` | 경험 막대가 처음 다음 레벨을 넘을 때(동료마다 한 번) | `sfx_levelup` |
  | `result.medal` | 딴 메달이 켜질 때 | `sfx_medal` |
  | `result.unlock` | 해금 카드가 나올 때 | `sfx_unlock` |
  | `augment.deal` | 증강 카드가 한 장씩 올라올 때 | `sfx_card_deal` |
  | `augment.take` | 증강을 얻을 때(획득, 고른 카드를 한 번 더) | `sfx_card_take` |
  | `ui.tap` | 버튼 탭 | `sfx_tap` |

- 길: `src/ui/soundCue.ts soundCue(scene, key)`가 게임 이벤트(`SOUND_CUE`)를 내고, Boot가 한 번 듣고 `SoundPlayer.cue(key)`에 넘긴다(표에서 이름을 찾아 `sfx`). 이벤트는 동기라 효과음의 멈춤 손잡이를 바로 돌려받는다. `src/ui` 부품(버튼)과 화면 모두 이 길을 쓴다(`.claude/rules/ui-code.md`). 화면 음악(PR 1)과 대본 표시(PR 2)는 장면이 플레이어에 이름으로 청한다. 플레이어는 키마다 청한 횟수를 낸다(`state.sound.cues`, 소리가 났든 안 났든: 파일이 없어도 시험이 길을 본다).
- 준비: Boot가 모든 키의 소리를 `keep`으로 맡긴다: 소리가 켜져 있으면 바로, 끄기면 소리를 켤 때 읽고 푼다(첫 「전투 개시」, 결과의 띠, 첫 증강 카드가 준비되게; 효과음은 짧아 풀어도 작다). 화면마다 제 묶음을 다시 `prepare`한다(`cueNames(묶음)`, 버튼 탭이 늘 들어감): 전투는 `battle`·`augment`, 증강은 `augment`, 결과는 `result`, 이야기는 대본의 효과음. 그래서 끄기에서 소리를 켜면 그 화면의 효과음과 버튼 탭, 그리고 Boot가 맡긴 모든 키의 효과음이 풀린다.
- 버튼(`src/ui/Button.ts`): 탭이 끝나면(위험 버튼은 길게 눌러 채웠을 때) 그 일을 한 다음 `ui.tap`. 일 다음이라, 소리 끄기를 고르는 탭은 조용하고 보통에서 작게를 고르는 탭은 새 음량으로 난다. 끄기에서 소리를 켜는 탭도 조용하다(장치가 아직 깨는 중이거나 효과음을 아직 풀지 않아, 준비 안 된 효과음은 버리므로). `cue: null`이면 내지 않는다(제 소리를 내는 증강의 획득). 뒤로 가기 버튼(`activate`)은 탭이 아니라 내지 않는다. 버튼이 아닌 탭 자리(증강 카드 고르기 같은 카드·칸)는 화면이 그 탭을 받아들인 뒤 `ui.tap`. 대사 넘기기 탭, 컷인·협공 건너뛰기, 막기 고리 탭은 내지 않는다(제 소리가 있거나 줄마다 나서).
- 전투:
  - 띠: 「전투 개시」, 차례 띠, 「승리」「패배」는 띠를 부를 때.
  - 타격 소리는 흔들림(`fx.shake`)이 아니라 보이는 타격과 협공의 매 타격이 모두 지나는 곳에서, 불꽃 수가 0이어도(BattleFx.hit의 이른 돌아감 전에) 그 종류로 낸다. 흔들림을 꺼도 소리는 난다. 종류는 완벽한 막기, 막기, 마무리, 치명, 약점, 돌진, 보통 차례로 처음 맞는 것이다. 한 행동의 여러 대상이 같은 순간에 맞으면 같은 소리는 간격(`sfxGapMs`)이 하나로 줄인다.
  - 컷인·협공: 컷인 소리는 `CutIn.play`에서, 컷인의 돌진은 `cues.out`에서, 협공 컷은 `RallyCut.play`에서 내고 손잡이를 쥔다. 건너뛰면(컷인 `end(true)`, 협공의 건너뛰기 탭) 그 손잡이들을 `sfxCutMs`(80 ms)로 줄여 멈춘다. 저절로 끝나면 멈추지 않는다. 전투 화면이 끝날 때(결과로, 토벌 포기) 쥔 손잡이를 모두 멈춘다.
  - 탭: 기술 칸과 필살기 버튼은 고르는 탭(그 기술을 들어 올림)이 받아들여졌을 때 `ui.tap`. 고른 기술을 다시 탭해 쓰거나 대상을 탭하는 것, 「전원 협공」은 행동의 소리가 대신해 탭 소리가 없다. 토벌의 증강 줄 탭은 목록이 열릴 때 `ui.tap`. 「일시정지」 판은 `cue: null`이고 실제로 멈추거나 이어 갈 때만 `ui.tap`(전투가 끝나 「승리」「패배」 띠가 도는 동안의 탭은 조용함). 뒤로 가기와 앱이 뒤로 갈 때의 일시 정지는 소리가 없다. 안내 카드의 「안내 끄기」도 `cue: null`이고 카드가 뜬 뒤 `skipGuard` 안의 탭은 조용하다. 카드를 닫는 아무 데나 탭은 소리가 없다(전투·케어방).
  - 토벌 포기나 규칙 실패로 나가는 중(`leaving`)에는 이미 걸린 타격·쓰러짐이 와도 소리를 내지 않는다(「승리」「패배」 띠는 나간다고 정하기 전에 난다). 일시 정지는 지금 행동의 소리를 막지 않는다(보이는 타격과 맞게).
- 결과 화면: 단계(부분)를 끝내는 타이머는 장면 시계가 아니라 트윈 시계(`tweens.addCounter`)로 잰다. 느린 프레임에서 장면 시계가 트윈보다 빨리 가 뒤 단계의 `onStart`가 오기 전에 부분을 끝내면 그 소리가 빠지기 때문이다(그림은 마무리로 맞춰져 전에는 티가 안 났음). 띠는 띠 단계 트윈의 `onStart`. 레벨 업 소리는 경험 세기 트윈의 `onUpdate`에서 그 동료의 레벨이 처음 넘는 순간에만(여러 레벨을 넘어도 한 번) 낸다. 건너뛰기가 돌리는 마무리(`finals`)와 `onComplete`, `onStop`은 어떤 소리도 내지 않는다. 메달(딴 것만)·해금 소리는 그 단계 트윈의 `onStart`(건너뛰면 `onStop`만 오므로 나지 않음).
- 증강: 카드가 모두 올라오기 시작한 뒤에야 탭을 받고 준비를 알린다. 그 시간(마지막 카드가 내려앉을 때까지, 적어도 `skipGuard`)은 결과 화면처럼 트윈 시계(`tweens.addCounter`)로 잰다: 장면 시계로 재면 느린 프레임에서 마지막 카드의 `augment.deal`보다 먼저 탭을 받았고, 그 탭이 남은 카드의 올라오는 트윈을 끊어 그 카드가 그려지지 않았다. 카드마다 올라오는 트윈의 `onStart`(그 카드를 그린 뒤)에 `augment.deal`, 얻을 때 `augment.take`(획득 버튼은 `cue: null`), 카드를 처음 고르는 탭은 그 탭을 받아들였을 때 `ui.tap`. 화면이 받지 않는 탭(카드가 아직 올라오는 중, 보유 증강이 열림, 카드를 얻어 떠나는 중)은 조용하다. 「다시 뽑기」·「누구의 몸에」·「보유 증강 보기」도 `cue: null`로 두고 화면이 받은 탭만 낸다(이미 고른 동료를 다시 고르는 탭은 조용함).

## 시험

- 시험에는 진짜 소리 파일을 쓰지 않는다(저장소에 넣지 않음). 받는 길은 코드로 만든 가짜 바이트로, 재생은 `window.GAME_AUDIO`에 넣은 가짜 AudioContext(무엇을 몇 번 틀었는지 기록)와 `HTMLMediaElement.play`를 바꿔 둔 페이지로 본다.
- 단위: 설정 읽기, `buildRelease` 소리 갈래(형식 순위와 차례 무관, 한도와 그 경계, 머리 검사, 빠진 mp3 대신 ogg, m4a, 그림과 같은 이름), `packSound`·`installedSound`, `stageUpdate`의 큰 파일 하나씩, `sound.ts` 계산(푼 크기로 세기, 나는 것은 버리지 않기), `SoundPlayer`(가짜 장치: 파일이 없거나 끄기면 장치를 만들지 않음, 같은 곡은 잇기, 없는 파일은 음악 끄기, 늦은 옛 요청은 안 틀기, 준비 안 된 효과음은 버리기, 풀기 실패는 경고 한 번, 숨김·pause에 멈춤과 끄기 중 복귀에 안 냄), 해석기(소리 표시가 다음 줄·앞 줄에 붙음, 버려지는 자리, 빈 값·한글·✎은 칸 없음, `[음악: 끄기]`, `[화면: 흔들림]`), `scriptHash`, `musicAt`, 효과음 표(키가 `SFX_KEYS`와 같음, `cueNames`), `SoundPlayer.cue`(표에 없는 키, 물려받은 이름), 끄기 부팅 뒤 켤 때 `keep` 목록과 마지막 화면 목록을 모두 풀기(`keep` 목록은 한 번만 읽기), 타격 종류 고르기(`hitCue`·`rallyCue`·`ringEndCue`), 결과 화면 레벨 업 걸쇠(동료마다 처음 넘을 때 한 번).
- 화면: 메뉴의 소리 줄(넘겨서 찾기)과 증거 스크린샷, 소리 파일을 실은 시험 배포로 로비 음악이 시작되고 끄기에 멈추고 앱 숨김에 멈춤, 대본 표시의 재생, 전투 소리 기록(띠·타격·막기 고리·컷인과 그 건너뛰기·자세 붕괴와 쓰러짐은 한 번·토벌 포기 뒤 조용함·기술 칸을 고르는 탭, 받지 않는 탭(안내 카드가 뜬 직후의 「안내 끄기」, 띠 동안의 「일시정지」)은 조용함), 결과 화면(띠·레벨 업·메달·해금, 건너뛰기에서 레벨 업 안 남, 장면 시계를 트윈보다 빨리 돌려도 레벨 업·메달·해금 소리가 모두 난 뒤에야 준비를 알림), 증강과 버튼 아닌 탭 자리(받지 않는 탭은 조용함; 장면 시계를 트윈보다 빨리 돌려도 모든 카드의 소리가 난 뒤에야 탭을 받고 준비를 알림). 소리가 없는 지금 배포에서 장치를 만들지 않음.

## 사용자가 할 일 (13번)

- 게임에 써도 되는 무료 배경음과 효과음을 골라 `data/sounds.json`의 이름으로 R2 `funch/upload/sound/`에 올리기. 대본에서 쓸 소리는 표에 없는 이름이어도 되지만 그림 이름 규칙(영문 소문자·숫자를 `_`로 잇고 `raw_`로 시작하지 않기, 예: `sfx_door`)으로 올리고 `[효과음: 그 이름]`·`[음악: 그 이름]`으로 적기(다른 이름은 배포에서 빠지고 대본에서도 소리가 나지 않음). 배경음은 3분 안팎의 반복 곡, 128~192 kbps면 충분하다(한 파일 8 MiB까지).
- 콘텐츠 배포를 돌리고, 소리를 듣고 싶으면 새 APK 릴리스를 요청하기(소리를 내는 코드는 APK에 들어 있음). 소리를 처음 실은 배포는 폰마다 한 번 "크게 받을까요?"가 뜰 수 있다.
- 폰에서 확인할 것: 처음 탭 전에 소리가 나는지, 앱을 내리면 멈추는지, 음량 버튼이 게임 소리를 바꾸는지.
