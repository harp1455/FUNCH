# FUNCH 대본 편집 앱

폰에서 FUNCH 대본을 줄 단위로 다듬고, Claude와 md로 주고받고, 게임이 그 md를 읽을 수 있는지 검사하는 앱. 웹과 안드로이드 APK가 같은 코드다.

- 웹: https://harp1455.github.io/FUNCH/
- APK: 저장소 Releases의 `script-editor-latest` → `funch-script-editor.apk`, 앱 이름 "FUNCH 대본편집" (요청할 때만 갱신: Actions에서 script-editor 워크플로를 main으로 손으로 실행)
- 표기: [FORMAT.md](FORMAT.md) · 설계: `docs/superpowers/specs/2026-12-20-script-editor-design.md` · 계획: `docs/superpowers/plans/2026-12-20-script-editor.md`

대본은 기기 안(IndexedDB)에만 저장된다. 서버로 보내지 않는다. 브라우저 기록을 지우거나 앱을 지우면 사라지니 "전체 백업"을 가끔 받아 둔다.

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
| `src/ui/` | Preact 화면 |
| `src/vendor/game/` | 게임의 md 해석기 사본 ("게임 검사"와 꾸러미 JSON이 씀, 게임 쪽이 바뀌면 다시 복사) |

APK는 CI(`.github/workflows/script-editor.yml`)가 `npx cap add android`로 안드로이드 프로젝트를 만들어 빌드한다. `android/` 폴더는 커밋하지 않는다.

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
