# 05 앱(APK) 자동 업데이트

게임 앱이 켜질 때 새 버전이 있는지 확인하고, 있으면 받아서 안드로이드 설치 화면을 연다.
이 문서는 최신판을 올리는 방법, 처음 한 번 해야 하는 일, 그리고 저장소를 비공개로 바꿀 때 옮길 것을 적는다.

## 1. 어떻게 움직이나

1. **최신판 올리기 (사용자가 요청할 때만).** 사용자가 "최신판 올려 줘"라고 하면 Claude가 main에서 APK 워크플로(`.github/workflows/apk.yml`)를 손으로 실행한다.
   - `gh api -X POST repos/harp1455/FUNCH/actions/workflows/apk.yml/dispatches -f ref=main`
   - 빌드가 끝나면 `release` 작업이 APK가 FUNCH 키로 서명됐는지 확인한다. 아니면 멈추고 아무것도 올리지 않는다.
   - 확인되면 GitHub 릴리스 `game-latest`에 `funch-<빌드번호>.apk`와 `latest.json`을 올리고, 예전 APK 파일은 지운다.
   - 병합만으로는 최신판이 올라가지 않는다(사용자 규칙: 릴리스는 요청할 때만).
2. **앱이 켜질 때, 그리고 켜 둔 동안.** 앱은 `data/config.json`의 `meta.appUpdateUrl`(지금은 `game-latest`의 `latest.json`)을 읽는다.
   - 켜질 때 한 번 읽고, 켜 둔 동안 10분마다(`appCheckMs`), 그리고 다른 앱에 갔다가 게임으로 돌아올 때(마지막 확인에서 30초 넘게 지났으면, `resumeCheckGapMs`) 다시 읽는다.
   - 거기 적힌 빌드 번호가 설치된 앱보다 크면, 타이틀이나 홈 화면에 아무 창도 열려 있지 않을 때 "새 버전이 있습니다" 창이 뜨고 바로 받기 시작한다. 전투나 대사 중에는 띄우지 않고, 홈으로 돌아오면 띄운다. 기다리는 새 배포본(06 문서 5절)이 있으면 그 새로고침이 먼저다.
   - 다 받으면 파일의 SHA-256을 `latest.json`과 맞춰 보고, 맞을 때만 안드로이드 설치 화면을 연다. 받는 중인 파일은 따로 두었다가(`.part`) 맞을 때만 APK 자리로 옮기고, 새로 받기가 시작되면 앞서 받던 것은 멈춘다. 두 번 받아도 파일이 섞이지 않는다.
   - 플레이어는 설치 화면에서 **업데이트**를 누른다. 안드로이드는 확인 없이 앱을 바꾸지 않는다.
   - **나중에**를 누르면 창이 닫히고 게임이 이어진다. 같은 빌드는 다음에 켤 때 다시 묻고, 그보다 새 빌드가 올라오면 켜 둔 동안에도 바로 묻는다. 새 배포본 때문에 화면이 새로고침돼도 같은 빌드를 또 묻지 않는다.
   - 인터넷이 없거나 파일이 이상하면 아무 창도 뜨지 않고 게임이 그대로 시작한다.
3. **빌드 번호.** APK의 versionCode는 그 APK를 만든 워크플로 실행 번호다. 나중 빌드일수록 크다.
   타이틀 왼쪽 아래 `VER 0.1.0 (75)`의 괄호 안 숫자가 지금 설치된 빌드 번호다.

웹판에는 업데이트 창이 없다. 웹 페이지는 언제나 최신판이기 때문이다.

## 2. 처음 한 번 해야 하는 일

- **업데이트 기능이 든 첫 APK는 직접 설치한다.** 지금 폰에 있는 앱에는 이 기능이 없기 때문이다.
  최신판을 올린 뒤 [game-latest 릴리스](https://github.com/harp1455/FUNCH/releases/tag/game-latest)에서 `funch-<번호>.apk`를 받아 설치한다.
- 폰의 앱이 이미 FUNCH 키로 서명된 빌드라면 그 위에 설치되고 저장은 그대로 남는다.
  예전 임시 키 빌드라면 한 번 지우고 설치해야 한다(그때 저장이 지워진다, `android/signing/README.md`).
- 앱 안에서 처음 업데이트할 때 안드로이드가 "출처를 알 수 없는 앱" 설치를 막는다.
  창의 **설정 열기**를 눌러 FUNCH의 **이 출처 허용**을 켜고 돌아와 **설치**를 누른다. 한 번 켜 두면 다음부터는 묻지 않는다.
  폰이 그 설정 화면을 열지 못하면 창이 폰 설정의 어디에서 켜는지 알려 준다.

## 3. latest.json 형식

```json
{ "build": 75, "version": "0.1.0", "commit": "abc1234", "apk": "funch-75.apk", "sha256": "<64자리 소문자 16진수>", "size": 4200000 }
```

- `apk`는 `latest.json`과 같은 곳에 있는 파일 이름이다(경로 없이, `.apk`로 끝남).
- 형식이 하나라도 어긋나면 앱은 업데이트를 묻지 않는다(`src/core/appUpdate.ts` `parseLatest`).

## 4. 저장소를 비공개로 바꿀 때

GitHub 릴리스 파일은 저장소가 공개일 때만 로그인 없이 받을 수 있다. 비공개로 바꾸면 앱이 `latest.json`을 못 읽어 업데이트가 멈춘다(게임은 그대로 켜진다).
앱에 비공개 저장소 열쇠(토큰)를 넣는 방법은 쓰지 않는다(프로젝트 규칙). 대신:

1. 배포 서버에 같은 형식의 `latest.json`과 APK를 올린다.
2. `data/config.json`의 `meta.appUpdateUrl`을 그 `latest.json` 주소로 바꾼다.
3. 그 주소가 든 APK를 한 번 직접 설치한다. 그다음부터는 배포 서버에서 업데이트된다.

## 5. 안전장치

- 받는 주소는 https만 쓴다. APK는 SHA-256이 `latest.json`과 맞을 때만 설치 화면으로 간다.
- FUNCH 키가 아닌 APK는 릴리스되지 않는다. 설령 올라가도 안드로이드가 서명이 다른 APK의 설치를 거부한다.
- APK에는 저장소 내용만 들어 있다(수위 없는 더미). 성인 팩은 지금처럼 배포 서버의 콘텐츠 업데이트로만 받는다.

## 6. 코드 위치

| 파일 | 하는 일 |
|---|---|
| `src/core/appUpdate.ts` | `latest.json` 검사, 새 빌드인지 판단(순수 함수, 단위 시험 `tests/unit/update/appUpdate.test.ts`) |
| `src/platform/appUpdate.ts` | 안드로이드 플러그인 연결. 시험용 대역 `window.__funchUpdater` |
| `android/app/src/main/java/com/funch/game/AppUpdatePlugin.java` | 설치된 빌드 번호, 받기(SHA-256 확인), 설치 화면, 설정 열기 |
| `src/core/updateWatch.ts` | 켜 둔 동안 다시 확인하기, 빌드마다 한 번만 묻기(단위 시험 `tests/unit/update/updateWatch.test.ts`) |
| `src/scenes/updatePopup.ts`, `src/scenes/TitleScene.ts`, `src/scenes/LobbyScene.ts`, `src/scenes/contentWatch.ts` | 타이틀과 홈의 업데이트 창 (e2e `tests/integration/update.spec.ts`) |
| `.github/workflows/apk.yml` `release` 작업 | `game-latest` 릴리스에 올리기 |
