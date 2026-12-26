# 10 앱 아이콘과 시작 화면 그림

폰 홈 화면의 FUNCH 아이콘과, 앱을 누른 직후 잠깐 보이는 시작 화면의 그림을 바꾸는 방법이다.
지금 아이콘은 **태호**다. 흰 테두리를 두른 태호(원본 11828, 내려다보는 얼굴과 코 반창고)가 주황과 남색으로 비스듬히 나뉜 판 위에 있다.
사용자가 2026-12-26에 시안 가운데 이것을 골랐다(검토 페이지 "FUNCH 아이콘 2차 시안 · 태호"의 3번). 한 색 테마 아이콘은 태호 상반신 실루엣, 시작 화면은 아이콘을 원으로 보여 준다.
설계: `docs/superpowers/specs/2026-12-26-first-run-and-content-download-design.md` 3.1, 3.2.

## 1. 목적

- 원본은 `tools/icon/src/`의 층 파일 세 장이다(적응형 아이콘의 세 층). 이것만 바꾸고 `npm run icon`을 돌리면 Android가 쓰는 PNG 30장이 모두 다시 그려진다. 시작 화면 그림도 이 층에서 그린다.
- PNG를 손으로 만들거나 고치지 않는다. 다음에 `npm run icon`을 돌리면 덮어쓰인다.
- CI에는 그림을 그리는 단계가 없다. 그래서 만든 PNG를 저장소에 커밋한다.

## 2. 어떤 AI에 맡기면 좋은지

| 일 | 누가 |
|---|---|
| 아이콘 시안(모양, 색) | 사용자가 고른다. 모양은 GPT나 Claude가 SVG로 그리고, 캐릭터 아이콘은 사용자의 캐릭터 그림을 잘라 1024 그림으로 만든다 |
| 층 파일 넣기, `npm run icon`, 검사, 커밋 | Claude(또는 저장소에서 일하는 AI) |
| 폰에서 실제 모습 보기(6절) | 사용자 |

## 3. 입력: 층 파일 세 장

모두 `tools/icon/src/`에 있고, Android 적응형 아이콘의 층 하나씩이다.
어느 파일이 어느 층인지는 `tools/icon/outputs.mjs`의 `LAYERS` 표에 있다. 파일 이름(확장자 포함)을 바꾸면 그 표도 고친다. 표에 없는 파일이 폴더에 남아 있으면 시험이 실패한다.

| 층 | 지금 파일 | 무엇 | 지킬 것 |
|---|---|---|---|
| `background` | `background.svg` | 맨 아래 층. 주황과 남색으로 비스듬히 나뉜 판 | 빈 곳 없이 꽉 채운다(투명한 곳이 없어야 한다) |
| `foreground` | `foreground.webp` | 그 위 층. 흰 테두리를 두른 태호 | 바깥은 투명하게 둔다 |
| `monochrome` | `monochrome.webp` | Android 13부터의 테마 아이콘. 태호 상반신 실루엣 | 색은 버려지고 모양(불투명한 곳)만 쓰인다. 폰이 배경화면에 맞춰 색을 입힌다. 한 덩어리로 읽히는 모양이 좋다 |

층 파일은 두 가지다.

- **SVG**: 첫 줄의 크기는 `viewBox="0 0 1024 1024"` 그대로 둔다.
- **그림(PNG나 WebP)**: 캐릭터처럼 SVG로 그릴 수 없는 층. 정확히 1024×1024 픽셀이고, 확장자와 실제 형식이 같아야 한다. 전경과 테마 아이콘 그림은 투명 배경(알파)을 담아 저장한다(`outputs.mjs`의 `ALPHA_LAYERS`). 알파 없는 PNG(RGB)나 알파 없는 WebP로 저장하면 전경이 바탕을 덮는 사각형이 된다.

둘 다 어기면 `npm run icon`이 멈추고, `tests/unit/platform/androidRes.test.ts`도 실패한다(검사: `tools/icon/layerFile.mjs`).

세 장 모두에 해당하는 규칙:

- **보이는 곳은 가운데뿐이다.** 런처는 층의 가운데 3분의 2(1024 중 가로세로 171부터 853까지)만 보여 주고, 그것도 폰마다 원이나 둥근 사각형으로 더 자른다.
  잘려도 되는 것만 바깥에 두고, 마크는 **가운데 (512, 512)에서 반지름 313 안**에 넣는다.
- 시작 화면도 같다. 바탕과 전경을 합친 그림의 가운데 3분의 2에 해당하는 원 안만 보인다. 그래서 아이콘을 원으로 자른 모습이 된다.
- **보이는 범위 바깥도 비워 두지 않는다.** 아이콘을 길게 눌러 끌면 Pixel 등의 런처(Launcher3)가 전경 층을 최대 8dp쯤(층의 약 13dp, 1024 기준 약 125px) 밀어서, 보이는 범위 바깥이 잠깐 드러난다. 원본 그림이 그 안에서 잘려 끝나면(예: 머리칼 윗부분이 잘린 원본) 잘린 줄이 보인다. 지금 전경은 머리칼을 잘린 곳에서 위로 뒤집어 이어 붙이고 뾰족한 끝으로 닫았다(보이는 범위 안의 픽셀은 시안 그대로).
- SVG는 다른 파일을 가리키지 않는다. 글자는 글꼴 이름으로 쓰지 말고 외곽선 경로(`<path>`)로 바꿔 넣는다(그리는 브라우저에 그 글꼴이 없다). 그림 파일 링크, 스크립트도 쓰지 않는다. 그림이 필요하면 SVG에 넣지 말고 그 층을 PNG나 WebP로 둔다.
- 바탕색을 남색(`#080E1C`)이 아닌 색으로 바꾸면 아이콘은 그 색이 되지만 시작 화면 바탕은 남색 그대로다(시작 화면 색은 게임 배경색을 따른다, 5절).
- 수위 있는 그림은 쓰지 않는다(이 폴더 README의 공통 규칙 1). 아이콘은 폰 홈 화면에서 누구에게나 보인다.
- **캐릭터 그림은 아이콘에만 예외다.** 사용자가 2026-12-26에 앱 아이콘에는 캐릭터 그림(태호)을 써도 된다고 정했다. 그래서 아이콘 층 파일과 거기서 그린 PNG에는 캐릭터가 들어갈 수 있다. 다른 캐릭터 그림과, 캐릭터가 보이는 스크린샷은 지금처럼 저장소에 넣지 않는다(`AGENTS.md`).
- 캐릭터 아이콘의 원본 그림은 사용자의 NAI 그림(배포 서버 R2에 올라간 것과 같은 그림)을 누끼 딴 것이다. 잘라 붙인 작업 파일과 그것을 만드는 스크립트는 저장소 밖(프로젝트 파일 `art/icon-drafts/`)에 둔다. 지금 층은 `round3/final.py`(전경)와 `round3/mono4.py`(테마 아이콘)가 만들었다. 그 폴더에서 `python3 final.py <저장소 폴더>`, `python3 mono4.py <저장소 폴더>`로 돌리면 `tools/icon/src/foreground.webp`(WebP 품질 94, 알파 무손실)와 `monochrome.webp`(무손실)를 바로 쓴다. 원본 누끼는 `art/source/cut/`에 있다.

## 4. 결과물 규격: `npm run icon`

```
npm run icon                          # android/app/src/main/res 아래 30장을 다시 그린다
npm run icon -- --out <다른 폴더>      # 진짜 파일을 바꾸기 전에 다른 곳에 그려서 본다
npm run icon -- --browser <실행 파일>  # 그릴 브라우저를 직접 고른다
```

- 도구는 `tools/icon/build.mjs`이고, 무엇을 어느 크기로 그리는지는 `tools/icon/outputs.mjs`의 표 하나에 있다.
- 그리는 것은 통합 시험이 쓰는 Chromium이다(Playwright). 따로 설치할 것은 없다.
- 그려지는 것(화면 밀도 mdpi, hdpi, xhdpi, xxhdpi, xxxhdpi마다 한 장씩):

| 파일 | 원본 | 크기(px) | 쓰는 곳 |
|---|---|---|---|
| `mipmap-*/ic_launcher_background.png` | background | 108, 162, 216, 324, 432 | 아이콘 바탕 층 |
| `mipmap-*/ic_launcher_foreground.png` | foreground | 108, 162, 216, 324, 432 | 아이콘 마크 층 |
| `mipmap-*/ic_launcher_monochrome.png` | monochrome | 108, 162, 216, 324, 432 | 테마 아이콘(Android 13부터) |
| `mipmap-*/ic_launcher.png` | background + foreground, 둥근 사각형 | 48, 72, 96, 144, 192 | 쓰이지 않는다(아래) |
| `mipmap-*/ic_launcher_round.png` | background + foreground, 원 | 48, 72, 96, 144, 192 | 쓰이지 않는다(아래) |
| `drawable-*/splash_mark.png` | background + foreground | 288, 432, 576, 864, 1152 | 시작 화면 가운데 그림(원 안만 보인다) |

- 이 앱은 Android 8(API 26)부터 깔리므로 언제나 적응형 아이콘(세 층)이 쓰인다. `ic_launcher.png`와 `ic_launcher_round.png`는 Capacitor 기본 그림이 APK에 남지 않도록 같이 그릴 뿐이다.

## 5. 저장 위치와 서로 가리키는 곳

| 파일 | 하는 일 |
|---|---|
| `tools/icon/src/` | 원본 층 파일 세 장. 바꾸는 것은 이것뿐이다(파일 이름을 바꾸면 `tools/icon/outputs.mjs`의 `LAYERS`도) |
| `android/app/src/main/res/mipmap-*/`, `drawable-*/` | `npm run icon`이 쓰는 PNG. 커밋한다 |
| `res/mipmap-anydpi-v26/ic_launcher.xml`, `ic_launcher_round.xml` | 세 층(`background`, `foreground`, `monochrome`)이 어느 그림인지 |
| `res/values/styles.xml` | 시작 화면(`AppTheme.NoActionBarLaunch`): 바탕색과 `@drawable/splash_mark`. 실행 뒤 창 바탕(`AppTheme.NoActionBar`)도 같은 색 |
| `res/values/colors.xml` | `funch_bg`. 게임 배경색 `data/theme.json`의 `colors.bg`와 같아야 한다 |

- 그림만 바꿀 때는 XML을 고치지 않는다.
- 게임 배경색을 바꾸면 `data/theme.json`, `index.html`, `capacitor.config.ts`, `res/values/colors.xml`, `background.svg`의 남색 부분을 함께 바꾼다. 앞의 넷은 `tests/unit/platform/bootColors.test.ts`가 서로 같은지 본다(`src/main.ts`는 테마 파일을 읽으므로 고칠 것이 없다).
- `MainActivity`는 `installSplashScreen()`을 부르지 않는다. Capacitor의 `BridgeActivity`가 실행 뒤 테마로 바꿔 주기 때문이다. 나중에 이 호출을 넣게 되면 실행 테마에 `postSplashScreenTheme`도 넣어야 한다.

## 6. 완료 기준

1. `npm run icon`이 30장을 썼다고 알린다.
2. `npm run test:unit`이 통과한다. `tests/unit/platform/androidRes.test.ts`가 XML이 가리키는 그림이 밀도마다 있는지, 크기가 맞는지, 기본 그림이 남지 않았는지 본다.
3. 그려진 PNG를 열어 본다. 적어도 `mipmap-xxxhdpi/ic_launcher.png`(합쳐진 모습), `mipmap-mdpi/ic_launcher_round.png`(가장 작은 크기에서도 읽히는지), `mipmap-xxxhdpi/ic_launcher_monochrome.png`.
4. 디버그 APK가 빌드된다(CI의 `assembleDebug`). 자원 이름이 틀리면 여기서 멈춘다.
5. **폰에서 본다.** 이 저장소의 작업 환경에는 Android 기기도 에뮬레이터도 없어서 아래는 폰에서만 확인된다.
   - 홈 화면과 앱 서랍의 아이콘. 마크가 잘리지 않고 가운데에 있는지.
   - 테마 아이콘(Android 13부터. 홈 화면 설정에서 테마 아이콘을 켠다): 태호 상반신 실루엣이 한 가지 색으로 보이는지.
   - 앱을 눌렀을 때: 남색 바탕 가운데에 아이콘이 원으로 보이고, 게임 화면이 뜰 때까지 흰색이나 검은색이 끼지 않는지.
     시작 화면 그림은 PNG다. Android 문서는 벡터 그림을 권하므로, 그림이 안 보이거나 깨지면 알려 준다.
   - Android 8부터 11까지의 폰이 있으면 거기서도 시작 화면을 본다(그 버전들은 시작 화면을 다른 방식으로 그린다).

## 7. 바로 붙여넣을 요청문

시안을 SVG로 받을 때(GPT나 Claude에게):

```
FUNCH 앱 아이콘을 Android 적응형 아이콘용 SVG 세 장으로 그려 주세요.
- 세 장 모두 viewBox="0 0 1024 1024".
- background.svg: 바탕. 빈 곳 없이 채웁니다. 기본은 남색 #080E1C 한 가지 색.
- foreground.svg: 마크. 바깥은 투명. 마크 전체가 가운데 (512, 512)에서 반지름 313 안에 들어가야 합니다.
- monochrome.svg: 마크를 한 가지 색, 한 덩어리로. 색은 버려지고 모양만 쓰입니다. 같은 자리, 같은 크기.
- 글자는 글꼴 이름으로 쓰지 말고 외곽선 경로로 바꿔 넣어 주세요. 다른 파일을 가리키는 링크, 스크립트는 쓰지 않습니다.
- 48px로 줄여도 읽히는 단순한 모양으로.
[원하는 모양을 여기에 적는다]
```

받은 SVG를 저장소에 넣을 때(Claude에게):

```
10 지침서대로 앱 아이콘을 바꿔 주세요. 첨부한 SVG 세 장이 tools/icon/src의 새 background, foreground, monochrome입니다.
옛 층 파일은 지우고 outputs.mjs의 LAYERS를 고친 뒤 npm run icon을 돌리고, 그려진 그림을 확인한 뒤 PNG와 함께 커밋해 주세요.
```

캐릭터 그림으로 아이콘을 바꿀 때(Claude에게):

```
10 지침서대로 앱 아이콘을 [캐릭터 이름]의 [그림 번호나 키] 그림으로 바꿔 주세요.
얼굴이 가운데 원 안에 들어오게 잘라 1024 전경 그림(투명 배경)과 바탕, 테마 아이콘용 한 색 실루엣을 만들고, 시안을 보여 준 뒤 넣어 주세요.
```
