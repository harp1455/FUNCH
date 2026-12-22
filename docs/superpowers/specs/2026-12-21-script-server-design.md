# 대본 서버: 편집 앱 ↔ R2 연동 설계 (2026-12-21)

사용자 요청(2026-12-21): "대본편집 앱에도 R2를 연동하고, 모든 대본을 R2에서 관리하며 앱에서 R2의 대본을 바로바로 불러오고 앱에서 수정완료를 누르면 바로 R2의 대본이 수정되어서 팩이 실시간으로 업데이트 될 수 있게 해주세요.(임시 저장 기능을 활용해 한번에 수정사항이 업로드 되는 기능도 넣어주세요)"

- 승인: 스레드 "대본 편집 웹앱 만들기"에서 설계(Worker가 R2 열쇠를 쥐고, 앱은 편집 열쇠만 가진다)를 보낸 뒤 사용자가 비밀값 넣는 순서를 물음 → 설계 수락으로 봄. 비용 질문에는 Workers 무료 요금제는 과금 없음(하루 10만 요청 초과 시 오류 1027)으로 답함.
- 관련: 배포 `docs/handoff/06-distribution.md`, 팩 형식 `docs/handoff/03-content-pack-format.md`, 편집 앱 `docs/superpowers/specs/2026-12-20-script-editor-design.md`.

## 1. 목표 · 비목표 · 실패 조건

- 목표: 대본 원본은 R2 `funch/upload/scripts/*.md`. 앱은 서버 대본 목록을 보고 바로 연다. 편집 중엔 기기에 임시 저장된다. "수정 완료"는 그 대본을 R2에 쓰고 배포(content.yml)를 시작한다. "모두 올리기"는 임시 저장된 대본 여러 편을 올리고 배포를 한 번만 시작한다.
- 비목표: 여러 사람이 같은 줄을 동시에 고치는 실시간 공동 편집, 그림·pack.json 편집.
- 실패 조건: ① R2 열쇠(버킷 쓰기 권한)가 앱·웹 빌드·저장소·공개 로그 어디에든 들어간다. ② 대본 본문이나 버킷 파일 이름이 공개 Actions 로그에 찍힌다. ③ 남의(다른 기기의) 수정을 말없이 덮어쓴다. ④ 게임이 못 읽는 대본이 올라가 배포가 깨진다. ⑤ 서버가 안 될 때 편집한 글이 사라진다.

## 2. 검토한 길

| 길 | 장점 | 단점 | 결정 |
|---|---|---|---|
| Cloudflare Worker(R2 바인딩) + 앱엔 편집 열쇠만 | 버킷 열쇠가 서버 밖으로 안 나감, 무료, 열쇠 바꾸기 쉬움 | Worker 배포 단계 하나 추가 | **채택** (Claude 결정, 사용자 수락) |
| 앱에 R2 S3 열쇠를 넣기 | 서버 없음 | 공개 웹판·APK에서 열쇠가 새어 버킷 전체가 열림 | 버림 |
| GitHub에 대본 올리고 Actions로 R2에 복사 | 기존 도구 | 성인 대본이 GitHub에 남음(금지) | 버림 |

## 3. 구조

```text
편집 앱 ──(편집 열쇠, HTTPS)──▶ Worker funch-scripts ──(R2 바인딩)──▶ <버킷>/funch/upload/scripts/<이름>.md
                                      └──(GitHub 토큰)──▶ content.yml 실행 ──▶ funch/live/pack.json(대본 포함) ──▶ 게임
```

- Worker 비밀값: `EDITOR_TOKEN`(= GitHub 비밀값 `SCRIPT_SERVER_TOKEN`), `GH_TOKEN`(= `SCRIPT_SERVER_GH_TOKEN`, FUNCH 저장소 Actions 읽기·쓰기만). 버킷 이름은 배포 때 `R2_BUCKET` 비밀값으로 채운다(저장소엔 자리표시만).
- 앱은 서버 주소와 편집 열쇠를 기기 안(IndexedDB `kv`)에만 둔다. 전체 백업 파일에 넣지 않는다.

## 4. Worker API (모두 `Authorization: Bearer <편집 열쇠>`, 아니면 401)

| 요청 | 하는 일 | 응답 |
|---|---|---|
| `GET /scripts` | `funch/upload/scripts/` 목록 | `{scripts:[{name, etag, size, uploaded}]}` |
| `GET /scripts/<이름>` | md 읽기 | `{name, etag, md}` / 404 |
| `PUT /scripts/<이름>` 본문 `{md, base}` | `base`=etag면 그 판일 때만 씀(If-Match), `base`=null이면 없을 때만 만듦(If-None-Match: *) | `{name, etag}` / 409 `{error:'conflict', current:{etag, md}\|null}` |
| `DELETE /scripts/<이름>?base=<etag>` | 그 판일 때만 지움. R2의 delete에는 조건이 없어서, 같은 글에 줄바꿈 하나를 더한 것을 `base` 조건으로 먼저 써서 그 판을 잡은 뒤 지운다. 그 사이 옛 판을 바탕으로 한 PUT은 말없이 지워지지 않고 409를 받는다. | `{name, deleted:true}` / 409(PUT과 같음) / 404 / 500(지우지 못함, 글은 게임이 읽을 수 있는 채로 남음) |
| `POST /publish` | content.yml을 main에서 실행(workflow_dispatch) | 202 `{ok:true}` / 502 |
| `GET /publish` | content.yml 최근 실행 상태 | `{run:{status, conclusion, number, created}\|null}` |

- 이름: `^[a-z0-9][a-z0-9_-]{0,63}\.md$`. md는 UTF-8 1 MB 이하. 열쇠 비교는 sha-256 뒤 고정 시간 비교.
- CORS: `https://harp1455.github.io`, `https://localhost`(APK), `capacitor://localhost`, `http://localhost:4317`, `http://localhost:5173`만. 응답은 JSON이라 노출 헤더가 필요 없다.
- 무료 요금제 한도(하루 10만 요청)를 넘기면 Cloudflare가 1027 오류를 낸다. 과금은 없다.

## 5. 배포(content.yml)가 대본을 팩에 넣기

- `src/core/uploadScripts.ts`(순수 함수): upload 파일 중 `scripts/*.md`를 게임 해석기(`parseScriptsMd`)로 읽어 `pack.json`(없으면 빈 팩)의 `scripts`에 넣는다. 등장인물 이름표는 `castOf(mergePacks([base, pack]))`. 같은 id가 md 두 개에 있으면 멈춘다. md가 pack.json의 같은 id 대본을 이긴다. 결과는 대본이 든 새 `pack.json`과 md를 뺀 나머지 파일.
- `tools/content/publish.mjs`가 `buildRelease` 전에 부른다. 실패 메시지는 몇 번째 파일·몇째 줄인지만(파일 이름·본문 없음). content.yml은 그대로.
- 저장소의 `design/narrative/scripts/*.md`는 게임에 함께 묶이는 기본판(서버가 없을 때)으로 남는다. R2 판이 같은 id를 덮는다.

## 6. 앱 화면

- **설정 → 대본 서버**: 주소, 편집 열쇠(가린 칸), "연결 확인"(대본 몇 편인지), "연결 끊기".
- **목록**(연결됐을 때): "서버 대본" 묶음. 각 줄에 상태: 최신 / 임시 저장(올리지 않은 수정) / 서버 바뀜(다른 기기에서 수정) / 둘 다 바뀜 / 아직 안 받음. 누르면 받은 적 없거나 서버만 바뀐 대본은 서버 판을 먼저 받아 연다. 위에 "모두 올리기 (N)"과 "새로 고침", 아래에 게임 반영 상태 한 줄(반영 중 / 1.0.N 반영됨 / 실패). 이 기기에만 있는 대본은 따로 묶는다.
- **편집 화면**: 연결됐으면 위 막대에 "수정 완료". 누르면 저장 → 게임 검사(막히면 올리지 않고 이유를 보여 줌) → 올리기 → 배포 시작. 나가기만 하면 임시 저장으로 남는다.
- **충돌**: 올리려는데 서버 판이 바뀌었으면 시트: "서버 것 받기"(내 글은 판 기록에 남김) / "내 것으로 덮어쓰기" / 취소.
- **서버에서 지우기**(사용자 요청 2026-12-22): 서버 대본 줄 옆의 휴지통 → 확인 시트 → 목록에서 본 판만 지우고 배포를 시작한다(`deleteRemote`). 다른 기기가 먼저 고쳐 올렸으면 지우지 않는다. 서버에 묻기 전에 글을 이 기기에 남긴다: 받은 적 없는 대본은 받아 두고, 올리지 않은 고침이 있으면 그 글은 그대로 두고 서버 글을 판 기록에 넣는다. 지운 뒤 그 대본은 "이 기기에만 있는 대본"이 되고, 수정 완료를 누르면 다시 올라간다. 다른 기기에서는 "서버에 없음"으로 보이고 그 기기의 글은 그대로다.
  - 게임에 묶인 기본판이 있는 대본(시드 8편)은 지우면 게임에서 기본판으로 돌아간다. 시드(`script-server.yml`의 `seed`)를 다시 돌리면 지운 기본 대본이 서버에 다시 생긴다.
  - 서버에만 있는 대본을 `pack.json`의 장면이 쓰면, 지운 뒤의 배포가 검사에서 멈추고 게임에는 전 판이 남는다. 이 기기의 글을 다시 올리면 풀린다. 지금은 올라간 `pack.json`이 없고, 시드 8편은 하나씩 빼거나 모두 빼도 배포 검사를 통과한다(2026-12-22 확인).
- 서버 대본 파일 이름은 대본 첫 id + `.md`(예 `ch1_intro.md`). 이 기기 대본을 처음 올릴 때 정해진다.

## 7. 연결 기록(앱)

- `kv['link:<문서 id>'] = {server, name, etag, base}`: 이 문서가 어느 서버(주소)의 어느 파일, 어느 판에서 왔는지와 그때의 md. `doc.md !== base`면 임시 저장(올릴 것 있음), 서버 etag ≠ `etag`면 서버 바뀜.
- 문서를 지우면 연결도 지운다. 백업 되살리기는 연결을 건드리지 않는다.
- GPT 3차 검수(2026-12-22) 반영:
  - E-11: 연결은 서버마다 따로다. 다른 서버의 같은 이름 파일은 다른 문서로 열린다. 서버를 바꾸면 전 서버에서 받은 문서는 "이 기기에만 있는 대본"으로 남는다. `server`가 없는 옛 연결은 지금 서버가 같은 이름·같은 etag 판을 가졌을 때만 그 서버에 묶고, 아니면 기기 대본으로 둔다.
  - E-09: 서버 대본을 열 때 서버 글과 연결을 한 트랜잭션(`Store.putLinked`)으로, 서버에 묻기 전에 읽은 문서·연결이 그대로일 때만 쓴다. 그 사이 저장한 글은 남고(임시 저장이 됨), 그 사이 지운 문서는 되살리지 않는다. 같은 파일을 동시에 열어도 문서는 하나다.
  - E-10: "수정 완료"는 이 편집 화면의 저장이 실제로 들어갔을 때만, 그 저장본 그대로를, 저장소가 아직 그 판일 때만 올린다. 다른 탭이 쓴 글은 올리지 않는다.

- Opus 5.6 검수(2026-12-22) 반영:
  - 새로 들어온 스크립트 id를 서버의 다른 파일이 쓰고 있으면 올리지 않는다(`dupId`). 두 파일에 같은 id가 있으면 4절의 해석이 멈춰 모든 대본의 배포가 실패한다. 연결 기록의 `base`에 이미 있던 id는 다시 묻지 않는다.
  - 새 대본의 자리 id `new_script`는 파일 이름이 되지 않는다. id를 정하라고 알린다.
  - 반영 상태는 이 앱이 시작한 배포(그때 본 실행 번호보다 뒤의 것)를 끝까지 따라간다. 편집 화면의 "수정 완료" 뒤에도, 상태 요청이 한 번 실패한 뒤에도 계속 묻는다.

## 8. Worker 배포 (`.github/workflows/script-server.yml`)

- PR이 `tools/script-server/**`를 바꾸면 시험만 돈다. main에 그 폴더가 바뀌거나 손으로 실행하면: 시험 → (비밀값이 다 있으면) `wrangler deploy` → `wrangler secret bulk`로 두 비밀값 → 열쇠 없이 401, 열쇠로 200인지 확인. 로그에서 주소는 가린다.
- 손으로 실행할 때 `seed`를 켜면: 저장소의 보류가 아닌 대본 md(지금 2편: `prologue_world`, `ch1_intro`)를 R2에 없을 때만 `<첫 id>.md`로 올리고 content.yml을 실행한다.
- 필요한 비밀값: `CLOUDFLARE_API_TOKEN`, `SCRIPT_SERVER_GH_TOKEN`, `SCRIPT_SERVER_TOKEN`, 그리고 기존 `R2_ACCOUNT_ID`, `R2_BUCKET`(시드엔 `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`).

## 9. 빌더에게 맡긴 것 (Claude 결정)

- Worker 이름 `funch-scripts`, workers.dev 주소 사용. 사용자는 Cloudflare 대시보드(Workers & Pages → funch-scripts)에서 주소를 보고 앱 설정에 넣는다.
- 게임 반영 상태는 목록 화면에 있을 때 15초마다(반영 중일 때만) 다시 묻는다.
- 서버 목록은 목록 화면에 들어올 때와 앱으로 돌아올 때(visibilitychange) 새로 받는다.
