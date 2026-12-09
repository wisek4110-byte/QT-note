# QT 달력 위젯 🌿

노션 Bible Study 페이지에 넣는 2주 단위 QT 달력입니다.
- 날짜마다 그날 QT 본문이 보이고, 기록한 날에는 중심말씀이 메모지에 붙어요.
- 빈 날짜를 누르면 본문이 제목으로 채워진 기록 창이 열려요. **메모 붙이기**로 묵상노트에 저장하거나, **노션에서 쓰기**로 'QT 노트' 템플릿 노트를 바로 만들 수 있어요.
- 메모를 누르면 펼친 노트 모양으로 그날 묵상을 보고, 이어 쓰거나 메모를 고칠 수 있어요.
- 화면이 좁으면(휴대폰) 날짜별 세로 목록으로 바뀌어요.

## 구조

| 위치 | 하는 일 |
|---|---|
| `index.html`, `demo.js`, `config.js` | 화면 (GitHub Pages) |
| `apps-script/Code.gs` | 노션 API를 대신 불러 주는 Google Apps Script 웹 앱 |

노션은 브라우저에서 API를 직접 부르는 것을 막고 있고, 토큰을 화면 코드에 넣으면 공개 저장소에서 누구나 볼 수 있어요.
그래서 **노션 토큰은 Apps Script의 스크립트 속성에만** 두고, 이 저장소에는 넣지 않아요.

## 설정

1. **노션 통합 연결** — 노션에서 `큐티노트` 페이지(묵상노트)와 `Bible Study` 페이지(QT 본문) 각각 `···` → 연결 → 통합 추가
2. **Apps Script** — [script.google.com](https://script.google.com) → 새 프로젝트 → `apps-script/Code.gs` 내용 붙여 넣기
3. **스크립트 속성** — ⚙ 프로젝트 설정 → 스크립트 속성
   - `NOTION_TOKEN` : 노션 통합 시크릿 (`ntn_…`)
   - `ACCESS_KEY` : 아무 단어 (위젯 주소의 `?k=` 값)
4. **점검** — 편집기에서 `checkSetup` 실행 → 실행 로그에 "연결됨" 확인
5. **배포** — 배포 → 새 배포 → 유형: 웹 앱, 실행: 나, 액세스: 모든 사용자 → 웹 앱 주소 복사
6. **주소 넣기** — `config.js`의 `api`에 웹 앱 주소 붙여 넣기
7. **노션에 붙이기** — `/embed` → `https://wisek4110-byte.github.io/QT-note/?k=ACCESS_KEY값`

`config.js`가 비어 있으면 예시 메모로 된 미리보기가 보여요.

## 노션 속성 이름

`apps-script/Code.gs` 위쪽 `NOTE`, `PASSAGE`에 있어요. 노션에서 속성 이름을 바꾸면 여기도 같이 바꿔 주세요.

- 묵상노트: `범위`(제목), `날짜`, `중심말씀`, `summary`, `QT 본문`(관계형)
- QT 본문: `본문`(제목), `날짜`

## 글꼴

Gaegu, Caveat, Noto Sans KR (SIL Open Font License) — jsDelivr의 Fontsource에서 불러와요.
