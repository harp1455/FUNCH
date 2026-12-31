# FUNCH 대본 편집 앱

폰에서 FUNCH 대본을 줄 단위로 다듬고, Claude와 md로 주고받고, 게임이 그 md를 읽을 수 있는지 검사하는 앱. 웹과 안드로이드 APK가 같은 코드다.

- 웹: https://harp1455.github.io/FUNCH/
- APK: 저장소 Releases의 `script-editor-latest` → `funch-script-editor.apk`, 앱 이름 "FUNCH 대본편집" (요청할 때만 갱신: Actions에서 script-editor 워크플로를 main으로 손으로 실행)
- 표기: [FORMAT.md](FORMAT.md) · 설계: `docs/superpowers/specs/2026-12-20-script-editor-design.md` · 계획: `docs/superpowers/plans/2026-12-20-script-editor.md`

대본은 기기 안(IndexedDB)에 저장된다. 설정에서 **대본 서버**에 연결하면 R2의 대본(`funch/upload/scripts/*.md`)을 바로 열고, 고친 글은 기기에 임시 저장했다가 **수정 완료**(이 대본)나 **모두 올리기**(임시 저장된 대본 전부)로 서버에 올리고 게임 팩 배포를 시작한다. 연결하지 않으면 아무것도 서버로 보내지 않는다. 브라우저 기록을 지우거나 앱을 지우면 기기 안 글은 사라지니 "전체 백업"을 가끔 받아 둔다.

## 쓰는 손길 (설계 `docs/superpowers/specs/2026-12-31-script-editor-polish-design.md`)

- **지시문**: 아래 막대의 `배경`은 배경 고르기, `지시`는 지시문 종류(배경·등장·퇴장·모습·CG·효과음·음악·화면·연출·시스템·메모)를 연다. 고르기 창은 이 기기 대본에서 쓴 값, 게임 표(배경 그림이 있는 곳, 소리표의 이름), 연결된 서버의 그림·소리 이름(서버 `GET /assets`, 기기에 남겨 두고 창을 열 때 10분 지났으면 새로 받음)을 보여 주고, 입력 칸에 직접 적어도 된다. 등장·퇴장은 이름을 켜고 끄고, 모습은 사람과 모습을 고른다. 지시문 줄의 이름표를 누르면 그 창이 열리고 `종류 바꾸기`도 거기 있다. 고를 목록이 있는 종류는 줄의 글을 눌러도 창이 열린다.
- **줄 지우기**: 줄을 고치는 동안 막대 위 띠의 `지우기`, 빈 줄에서 지우기 키(그 위 줄이 열림), 글을 비우고 나가기(`[메모]` `[효과음]` `[음악]`은 빈 채로 남음). 여러 줄은 한 줄을 길게 누른 뒤 다른 줄을 눌러 함께 고르고 `삭제`(되돌리기 한 번에 모두 살아남).
- **선택지 뒤 대사**: 갈래가 빈 선택지의 마지막 선택지에서 Enter를 누르면 1번 갈래 첫 줄로, 갈래의 빈 줄에서 Enter를 누르면 다음 갈래로, 마지막 갈래 뒤에는, 어느 길이 합류에 닿고 그 선택지 뒤에 줄이 없으면(다음 대본과의 경계 `---`만 있어도) 합류 다음 새 줄로 가고, 아니면 칸이 닫힌다. 갈래 첫 줄은 선택지 앞에서 마지막으로 말한 사람의 대사다. 띠의 이름(최근 화자 넷), `🅄`, `지문`을 누르면 쓰던 줄의 화자가 바뀐다.
- 배경 예시(`src/core/places.ts`)와 소리표 사본(`src/vendor/game/sounds.json`)은 게임 단위 시험 `tests/unit/ui/scriptEditorTables.test.ts`가 게임 표와 맞는지 본다.

## 틀(✎) 채우기

아직 쓰지 않은 줄에 `✎`(U+270E)와 방향이 적힌 대본("틀", 표기는 [FORMAT.md](FORMAT.md))을 열면 그 줄과 선택지가 금빛 막대로 표시된다. `[메모]`·`[효과음]`·`[음악]` 줄의 `✎`는 메모라 세지 않는다.

- 편집 화면 위의 **✎N**(남은 줄 수)을 누르면 지금 줄 다음의 ✎ 줄이 열린다(끝에서는 처음으로). ✎ 줄은 글 전체가 선택된 채 열려, 그대로 치면 방향 글이 새 글로 바뀐다(선택지의 따옴표는 남는다).
- 내 대본·서버 대본 목록(받은 대본만)에 "✎ N줄 남음", 내보내기 검사에 "✎ 남은 줄 N개", 수정 완료 알림에 "· ✎ N줄 남음"이 붙는다. ✎ 줄이 남아도 올리는 것은 막지 않는다.
- 코드: `src/core/docs.ts`의 `isFrameText`, `isFrameItem`, `frameSlots`, `nextFrame`.

## 대본 서버 (R2)

- 서버: `tools/script-server` (Cloudflare Worker `funch-scripts`). 버킷 열쇠와 GitHub 토큰은 서버에만 있고, 앱에는 사용자가 설정에 넣은 **서버 주소와 편집 열쇠**만 있다. 둘 다 기기 안 `kv`에만 두고 백업 파일에 넣지 않는다.
- 주소: Cloudflare 대시보드 → Workers & Pages → funch-scripts. 편집 열쇠: GitHub 비밀값 `SCRIPT_SERVER_TOKEN`과 같은 값.
- 서버 대본마다 "연결 기록"(`kv['link:<문서 id>']`: 파일 이름, 받은 판 etag, 그때 글)을 둔다. 글이 기록과 다르면 **임시 저장**, 서버 etag가 다르면 **서버 바뀜**.
- 올릴 때는 받은 판 위에만 쓴다. 다른 기기가 먼저 올렸으면 "서버 것 받기"(내 글은 판 기록에 남김) / "내 것으로 덮어쓰기"를 고른다. 게임 검사에서 막히는 대본은 올리지 않는다.
- 이 기기에서 만든 대본은 처음 올릴 때 첫 스크립트 ID로 이름이 정해진다(`ch2_intro.md`). 새 대본의 자리 ID `new_script`로는 올라가지 않는다. 머리말에서 ID를 정해야 한다.
- 서버 대본 줄 옆 휴지통은 그 대본을 서버와 게임에서 뺀다(목록에서 본 판일 때만). 글은 이 기기에 남아 다시 올릴 수 있다. 편집 화면의 "대본 지우기"는 이 기기의 글만 지운다.
- 새로 들어온 스크립트 ID를 서버의 다른 파일이 이미 쓰고 있으면 올리지 않고 어느 파일인지 알려 준다. 같은 ID가 두 파일에 있으면 모든 대본의 배포가 멈추기 때문이다.
- 게임 반영 상태(목록 아래 한 줄)는 이 앱이 마지막으로 시작한 배포를 끝날 때까지 15초마다 다시 묻는다(`src/server/publishWatch.ts`).
- 설계: `docs/superpowers/specs/2026-12-21-script-server-design.md`.

## 개발

```bash
npm ci            # Node 22.12+ (CI는 24)
npm run dev       # 개발 서버
npm run test:unit # Vitest: md 왕복, 편집, 게임 내보내기, 저장, 미리보기
npm run test:e2e  # 빌드 + Playwright(390×844): 화면 시험, 스크린샷은 production/qa/evidence/script-editor/
```

| 폴더 | 내용 |
|---|---|
| `src/core/` | md 파싱·쓰기(`parse`, `serialize`), 글자 수, 편집 연산, 게임 내보내기, 미리보기 커서 |
| `src/store/` | IndexedDB 저장, 판, 백업 (복원은 한 번에 다 되거나 하나도 안 됨), 실패한 저장 다시 시도 |
| `src/io/` | 파일 열기·내려받기·공유·복사 (웹 / Capacitor) |
| `src/server/` | 대본 서버 요청(`client`), 기기 글과 서버 판 맞추기(`sync`), 시작한 배포 지켜보기(`publishWatch`) |
| `src/ui/` | Preact 화면 |
| `src/vendor/game/` | 게임의 md 해석기 사본 ("게임 검사"와 꾸러미 JSON이 씀, 게임 쪽이 바뀌면 다시 복사) |

APK는 CI(`.github/workflows/script-editor.yml`)가 `npx cap sync android`로 웹 빌드를 `android/`에 넣고 빌드한다. `android/` 폴더는 커밋한다(앱 업데이트 플러그인 `AppUpdatePlugin.java`가 들어 있다). Capacitor를 올리면 `npx cap add android`로 새로 만든 뒤 플러그인, `MainActivity`의 등록 줄, 매니페스트의 `REQUEST_INSTALL_PACKAGES`, `app/build.gradle`의 빌드 번호 줄을 다시 옮긴다. 로컬의 Capacitor CLI는 Node 24 이상이 필요하다.

## 앱 업데이트

- APK의 versionCode는 워크플로 실행 번호(`SCRIPT_EDITOR_BUILD_NUMBER`)다. 손으로 실행한 빌드는 릴리스 `script-editor-latest`에 `funch-script-editor-<빌드>.apk`, 고정 링크 `funch-script-editor.apk`, `latest.json`(빌드, 버전, 커밋, APK 이름, SHA-256, 크기)을 올리고 옛 번호 APK를 지운다.
- 앱은 켜질 때(그리고 30분 넘게 다른 앱에 있다 돌아올 때) `latest.json`을 읽어 더 새 빌드면 "새 버전이 있습니다" 창을 띄운다. 업데이트 → 받기(SHA-256 확인) → 안드로이드 설치 화면. 처음 한 번은 "출처를 알 수 없는 앱 설치"를 허용해야 한다. 받는 중에 **나중에**를 누르면 그 업데이트는 거기서 끝난다(나중에 다 받아져도 설치 화면이 열리지 않는다). 설정의 "앱"에서 지금 빌드와 "업데이트 확인"을 볼 수 있다. 웹에서는 아무것도 하지 않는다.
- 이 기능이 없는 옛 APK(빌드 번호 1)에서는 새 APK를 한 번 손으로 덮어 설치해야 한다. 그다음부터 앱이 알아서 권한다.
- 코드: `src/update/latest.ts`(latest.json 읽기, 게임과 같은 규칙), `src/update/updater.ts`(안드로이드 플러그인 연결, 시험용 `window.__editorUpdater`), `src/ui/AppUpdate.tsx`(창과 설정 칸).

## APK 서명

- 공개된 APK는 비공개 키 하나로만 서명한다(별칭 `funch-scripts`, 인증서 SHA-256 `96:BE:38:B6:…:45:84:88`). 같은 키로 서명돼야 폰이 덮어 설치를 받아 주고, 대본이 남는다.
- 키는 저장소에 없다. GitHub 비밀값 두 개에만 있다: `SCRIPT_EDITOR_KEYSTORE_B64`(키 파일을 base64로), `SCRIPT_EDITOR_KEYSTORE_PASSWORD`. 백업은 사용자가 따로 가지고 있다. 키를 잃으면 새 키로 앱을 다시 옮겨야 한다.
- 손으로 실행한 빌드만 이 키로 서명하고 공개한다. 비밀값이 없거나 다른 키면 멈춘다. push 빌드는 그 자리에서 만든 버리는 키로 서명해 같은 단계를 시험하고, 결과물은 공개하지 않는다.
- 처음에는 저장소에 올려 둔 공개 디버그 키로 서명했다(옛 앱 `com.funch.scripteditor`, "FUNCH 대본"). 그 키는 누구나 볼 수 있어 버렸고(GPT 검수 A-01), 앱 ID를 `com.funch.scripts`로 바꿔 새 앱으로 깔린다.

### 옛 앱에서 옮기기 (한 번만)

1. 옛 앱 "FUNCH 대본"에서 전체 백업을 받아 둔다(`funch-scripts-backup-YYYYMMDD.json`).
2. 새 APK를 설치한다. "FUNCH 대본편집"이 옛 앱 옆에 따로 생긴다.
3. 새 앱에서 백업 되살리기로 1의 파일을 연다.
4. 대본이 다 들어왔는지 확인한 뒤 옛 앱을 지운다.
