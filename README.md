# 🍬 은서의 다국어 놀이터 (eunseo-reading-app)

은서(Candy, 2018년생)를 위한 **4개국어(영어·한글·중국어·프랑스어) 독서·영상 웹앱**입니다.
Netlify에 올리면 아이폰/아이패드에서 앱처럼 열리고, **자료는 노션 페이지에서 실시간으로 읽어 오고**, 기록은 노션 데이터베이스에 쌓입니다.

- **① 오늘의 가이드** — 언어별 현재 단계(Step 1~4)에 맞춘 **오늘의 코스 할 일**(노션 큐레이션, 체크 기록), 날짜별로 바뀌는 오늘의 책·영상,
  그리고 **매일 5분 — 말하기 카드** — 제목 옆 `한 · 영 · 중 · 프` 칩으로 언어를 켜고 끄면, 켜 둔 언어의 **학교에서 쓰는 말 3문장**이 병음·발음·한국어 뜻과 함께 나오고 **🔊**(Web Speech API)로 소리 내어 읽습니다
- **② 라이브러리** — 언어·유형(책/영상)·난이도 필터와 검색. 영상은 **실제 재생 링크**, 책은 **낭독(Read Aloud) 링크**.
  자료 목록은 앱에 내장된 JSON이 아니라 **노션 '자료 목록' 페이지의 표**에서 바로 읽어 옵니다(최대 5분 지연).
- **③ 내 책 읽기** — 책 페이지를 **사진으로 찍거나 글을 붙여 넣으면** 언어(한글·영어·중국어·프랑스어)를 **스스로 알아내고**, 브라우저 안에서 무료 OCR(tesseract.js)로 글자를 읽어 옵니다.
  🇨🇳 중국어는 **한자 위 병음**(pinyin-pro) · 문장/단어 뜻 · `zh-CN` 🔊, 🇬🇧 영어와 🇫🇷 프랑스어는 **문장별 한국어 뜻 · 주요 단어 뜻** · `en-US`/`fr-FR` 🔊, 🇰🇷 한글은 **문장별 읽기 · 어려운 낱말 풀이 · 영어 표현 팁** · `ko-KR` 🔊 로 읽습니다. 책 카드에는 언어 배지가 붙습니다. 앨범에서는 **사진 여러 장(예: 5~10장)을 한 번에 골라도 되고**, 고른 순서대로 한 장씩 읽어 `사진 2/5장 읽는 중…`처럼 진행을 보여 주며 페이지 글을 빈 줄로 띄워 본문에 이어 붙입니다(한 장씩 찍어도 이어 붙음). 찍은 글자는 등록 전에 고칠 수 있고, 책은 이 기기에 저장되며 **공유 링크·파일 내보내기**로 다른 기기(폰·갤럭시 탭)에 옮길 수 있습니다.
- **④ 독서 기록** — 책 바코드(ISBN) 스캔 → 책 정보·난이도 자동 채우기 → 한 줄 독후감 → 노션 저장 + 월간 통계
- **🎛 아이 맞춤 칩** — 헤더의 연속 날짜 배지 옆 **`👧 은서 · 맞춤`** 칩을 누르면 아이 이름과 언어별 난이도(Step 1~4)를 바꿉니다. 바꾼 단계에 따라 오늘의 코스 할 일과 말하기 카드 문장이 그 단계 것으로 바뀝니다. **4지선다 난이도 진단 설문** 또는 **Step 직접 선택**(ORT·AR·Lexile·YCT·HSK·CEFR·학년 표시) 두 가지 방법이 있고, 저장한 값은 이 기기에 남아 **제목·인사·오늘의 가이드·라이브러리 레벨 필터**에 함께 반영됩니다.


### 지금 단계 (v7 · 2026-11-29)

4개 언어 모두 **Step 1~4**로 나누고, 국제·공인 기준(ORT·AR·Lexile·CEFR·YCT·HSK·학년군)만 표시합니다.

v7에서 달라진 것 — ① 언어별 **오늘의 코스 할 일**을 노션 표에서 받아 Step 에 맞춰 체크리스트로 (48개), ② **말하기 카드**를 4개 언어(한·영·중·프)로 늘리고 제목 옆 칩으로 켜고 끄기(문장 136개), ③ **내 책 읽기** — 사진·붙여넣은 글에서 언어를 자동 인식해 4개 언어별 읽기 화면, ④ 은서 수준 샘플 책 3권(한글 Step 3 · 영어 Step 3 · 프랑스어 Step 1).

| 언어 | Step 1 | Step 2 | Step 3 (은서) | Step 4 |
| --- | --- | --- | --- | --- |
| 🇬🇧 영어 | ORT 1~4 · AR 0.5~1.5 · Pre-A1 | ORT 5~9 · AR 1.5~2.5 · A1 | **ORT 10~12 · AR 2.5~4.5 · A2** | AR 4.5+ · Lexile 650L+ · B1 |
| 🇰🇷 한글 | 유아~7세 그림책 | 초1~2 짧은 동화 | **초2~3 동화·문고** | 초4~6 장편·지식 |
| 🇨🇳 중국어 | **YCT 이전·입문** | YCT 1~2 | YCT 3~4 · HSK 2~3 | HSK 4+ |
| 🇫🇷 프랑스어 | **Pré-A1 입문·파닉스** | A1 기초 | A1+~A2 초중급 | A2+~B1 중급 |

| 언어 | Step 1 | Step 2 | Step 3 | Step 4 | 합계 |
| --- | --- | --- | --- | --- | --- |
| 영어 | 책 8 · 영상 3 | 책 12 · 영상 5 | 책 31 · 영상 7 | 책 10 · 영상 3 | 79 |
| 한글 | 책 6 · 영상 2 | 책 11 · 영상 2 | 책 15 · 영상 2 | 책 8 · 영상 2 | 48 |
| 중국어 | 책 12 · 영상 4 | 책 10 · 영상 7 | 책 7 · 영상 4 | 책 4 · 영상 2 | 50 |
| 프랑스어 | 책 6 · 영상 6 | 책 6 · 영상 6 | 책 6 · 영상 2 | 책 5 · 영상 2 | 39 |
| **합계** | | | | | **216** |

- 기본값은 은서 현재 레벨 — 영어 Step 3 · 한글 Step 3 · 중국어 Step 1 · 프랑스어 Step 1.
- 라이브: <https://candy-playground.netlify.app>

### v8에서 달라진 것 (2026-12-01)

- **책마다 읽기 속도** — `내 책 읽기`의 책 화면 위에 `0.5× · 0.7× · 1×` 칩을 두고, 고른 배속을 **책 ID별로** 기억합니다(`localStorage` `eunseo.books.speed.v1`). 문장마다 버튼을 두지 않고, 그 화면의 문장 🔊과 `전체 읽기`가 모두 그 책의 배속으로 읽습니다(책마다 다름). 실제 말하는 속도 = **언어별 기본 속도 × 고른 배속**(예: 중국어 0.82 × 0.5 = 0.41). 말하기 카드처럼 책 밖의 음성은 늘 기본 속도입니다.
- **🔊 위치** — 뜻(해석) 줄 옆이 아니라 **읽어 줄 원문 문장 줄 옆**으로 옮겼습니다.
- **안드로이드(갤럭시 탭)에서 소리가 안 나오던 문제** — 음성 호출을 `public/js/tts.js` 한곳으로 모아 ① `cancel()` 직후 같은 틱에 부르는 `speak()`(안드로이드 크롬이 발화를 버림)을 다음 틱으로 미루고, ② 목소리 목록(`getVoices()`)이 처음에 비어 있어도 `utterance.lang`만으로 말하게 하며, ③ `paused`로 남으면 `resume()`, ④ 실패는 콘솔에 남깁니다.
- **정적 판에도 노션 책 목록** — 노션 ‘중국어 책 DB’에 이미 등록된 책을 `public/data/books.json`에 담아 두어, GitHub Pages 판에서도 `내 책 읽기`에 바로 뜨고 열어서 읽을 수 있습니다(이 기기에 새로 만든 책과 합쳐서 보여 줌, 지운 책은 다시 나타나지 않음). 서버 없는 판이라도 그 목록에서 고친 책은 이 기기에 저장됩니다. `node tools/build-books-json.js`로 다시 만듭니다.

### v9에서 달라진 것 (2026-12-02)

- **아이폰 무음 모드에서도 🔊 를 누르면 소리가 납니다** — 누른 그 순간(제스처 안)에 `js/tts.js` 가 페이지 오디오 세션을 미디어 재생으로 올립니다. ① Safari 16.4+ 는 `navigator.audioSession.type = 'playback'` — 무음 스위치가 막는 기본 `ambient` 갈래에서 벗어납니다. ② 그 API 가 없는 옛 iOS 는 같은 제스처에서 **0.5초 무음 WAV**(`<audio loop>`, 자바스크립트로 생성)를 재생해 세션을 미디어 쪽으로 끌어옵니다(아이폰·아이패드에서만 만듭니다). 재생이 끝나면 무음 요소는 3초 뒤 저절로 멈춰 다른 앱 소리를 오래 잡지 않습니다. 갤럭시 탭·안드로이드 크롬은 이 처리가 없어도 되고, 기능이 없으면 조용히 건너뜁니다.
- **🔊 버튼을 오른쪽 끝 한 자리에 고정** — `내 책 읽기` 문장 줄을 **문장(늘어남) + 버튼(44×44 고정)** 두 칸으로 나눠, 문장이 한 줄이든 네 줄이든 중국어·영어·프랑스어·한글 모든 행의 버튼 오른쪽 X좌표가 같습니다. 손가락을 같은 자리에 둔 채 **스크롤 → 탭(재생) → 스크롤 → 탭(재생)** 이 됩니다. 터치 영역 44×44(iOS 기준), 태블릿은 48×48. 누른 문장 버튼은 재생하는 동안 주황빛으로 맥동해 무음이어도 눌린 것이 보입니다.
- **문장부호가 줄 끝에서 떨어지지 않습니다** — 병음이 붙은 한자와 바로 뒤 문장부호(。 , ”)를 한 칸(`.zh-cell`)으로 묶어, `。` 만 다음 줄 맨 앞에 홀로 서던 것을 없앴습니다.

---

## 0. GitHub 저장소 안내 · 두 가지 배포본

이 저장소(`cc1825/multilingual`)에는 앱의 **전체 소스**가 들어 있습니다 — 정적 사이트 `public/`, 서버리스 함수 `netlify/functions/`, 테스트 `tests/`, 빌드 도구 `tools/`.

같은 코드가 두 곳에서 돌고, 주소에 따라 앱이 스스로 모드를 고릅니다.

| 배포본 | 주소 | 되는 것 |
| --- | --- | --- |
| **Vercel 판** (무료 Hobby) | `https://<프로젝트>.vercel.app` | 전부 — `public/` + `api/*.js` (Netlify 함수를 그대로 감싼 어댑터) |
| **Netlify 판** | <https://candy-playground.netlify.app> | 전부 — 노션 자료 실시간 읽기·독서 기록 저장·내 책 노션 동기화·사진 OCR·문장 뜻 번역 (무료 크레딧 소진 시 배포만 멈춤) |
| **GitHub Pages 판** (정적) | <https://cc1825.github.io/multilingual/> | 정적 번들 자료로 ① 오늘의 코스 ② 말하기 카드 4개 언어 ③ 내 책 읽기(노션 책 DB 목록 그대로 + 글 붙여넣기·책별 0.5×/0.7×/1× 배속·오른쪽 끝 고정 🔊·아이폰 무음 모드에서도 재생·안드로이드 음성) ④ 라이브러리 216장 ⑤ 독서 기록(이 기기 저장) |

**모드 분기 방식**

- `public/index.html` 맨 앞 인라인 스크립트가 `location.hostname` 이 `*.github.io` 인지(또는 `?mode=static`)를 보고 `window.__STATIC_MODE__` 와 `html.static-mode` 클래스를 정합니다. Netlify 주소에서는 아무 일도 일어나지 않습니다.
- 정적 모드에서는 `app.js`·`zh-reader.js` 가 `/.netlify/functions/*` 를 **한 번도 부르지 않습니다**(콘솔 404·네트워크 오류 0건). 자료는 내장 `data/library.json`(216개)을 그대로 쓰고, 기록은 `localStorage` 에만 쌓입니다.
- 노션 기록 폼·내 책 노션 동기화 안내·사진 찍기/앨범 버튼은 정적 모드에서 CSS(`html.static-mode .netlify-only`)로 숨기고, 대신 "이 주소에서는 기기 저장만" 안내를 보여 줍니다.
- **모든 리소스 경로가 상대경로**입니다(`./css/…`, `./js/…`, `sw.js`, `data/…`, 매니페스트 `start_url: "./"`). 그래서 루트(Netlify)와 서브패스(`/multilingual/`, GitHub Pages) 양쪽에서 404 가 0건입니다. `tests/pages.test.js` 가 이 조건을 지킵니다.

**GitHub Pages 배포(`gh-pages` 브랜치)**

```bash
# public/ 내용을 루트로 하는 gh-pages 브랜치를 만들어 푸시
cd public && git init -q . && git add -A && git commit -qm "GitHub Pages 배포" \
  && git push -f https://github.com/cc1825/multilingual.git HEAD:gh-pages && rm -rf .git
```

저장소 → Settings → Pages 에서 **Source = Deploy from a branch, Branch = `gh-pages` / (root)** 로 저장하면 1~2분 뒤 <https://cc1825.github.io/multilingual/> 가 열립니다. `public/.nojekyll` 이 있어 Jekyll 처리를 건너뜁니다.

**Netlify 배포**

```bash
git clone https://github.com/cc1825/multilingual.git
cd multilingual
npm install
npx netlify link          # 이미 만든 사이트(candy-playground)에 연결
npx netlify deploy --prod # 함수 + 정적 파일 배포
```

`NOTION_TOKEN` 같은 비밀값은 저장소에 넣지 않습니다. `.gitignore`가 `.env`·`node_modules/`·`.netlify/`를 제외하므로, 토큰은 사이트의 환경변수로 넣어 주세요(아래 3장·3-1장). 함수 4개(`library`·`notion-log`·`zh-translate`·`zh-books`)는 **Netlify Functions 와 Vercel Functions 두 런타임**에서 돕니다 `netlify/functions/` 가 본체이고 `api/` 는 그것을 감싼 어댑터입니다(3-1장). 그 밖의 정적 호스팅(GitHub Pages 등)에 올리면 정적 모드와 같게 동작합니다.

---

## 1. 폴더 구조

```
eunseo-reading-app/
├─ public/                       # Netlify가 배포하는 정적 사이트
│  ├─ index.html                 # 화면 뼈대(3탭 + 기록 폼 + 스캐너 모달)
│  ├─ css/styles.css             # 모바일 우선 스타일
│  ├─ js/app.js                  # 앱 로직(탭·필터·조회·저장·스캔·자료 로딩)
│  ├─ js/zh-reader.js            # '내 책 읽기' 탭 — 언어 자동 인식→OCR→(병음·문장 뜻·단어 뜻)→저장/공유
│  ├─ js/tts.js                  # 음성 읽어 주기 공용 도우미 — 안드로이드 크롬·삼성 인터넷에서 소리가 씹히지 않게
│  ├─ data/zh-dict.json          # 중국어 낱말 사전 10,594개(병음 + 한국어 뜻, 529KB)
│  ├─ vendor/pinyin-pro.js       # 병음 라이브러리(오픈소스, 저장소에 포함)
│  ├─ vendor/tesseract/          # 브라우저 OCR(tesseract.js 5.1.1 + chi_sim·eng·fra·kor 학습데이터)
│  ├─ data/library.json          # 내장 자료 216개 + 말하기 문장 136개(4개 언어 × Step 1~4) + 코스 할 일 48개(노션을 못 읽을 때 쓰는 대체본)
│  ├─ data/books.json            # 노션 ‘중국어 책 DB’의 책 묶음 — 정적(GitHub Pages) 판이 서버 없이 바로 읽도록(tools/build-books-json.js 로 생성)
│  ├─ manifest.webmanifest       # 홈 화면에 추가할 때 쓰는 설정(start_url·scope = "./", display=standalone)
│  ├─ sw.js                      # 서비스 워커 — 네트워크 우선, /.netlify/functions/* 는 그대로 통과, 경로는 모두 자기 위치 기준
│  ├─ .nojekyll                  # GitHub Pages 가 Jekyll 처리 없이 그대로 올리도록
│  ├─ icon-180.png              # 아이폰 '홈 화면에 추가' 아이콘(iOS는 불투명 PNG만 인식)
│  ├─ icon-192.png / icon-512.png  # 안드로이드·갤럭시 탭 PWA 아이콘
│  ├─ icon.svg                  # 브라우저 탭 파비콘(같은 캔디 그림)
├─ netlify/functions/
│  ├─ library.js                 # 노션 '자료 목록' 페이지 → 앱 자료(JSON) [실시간]
│  ├─ notion-log.js              # 노션 기록 DB 조회(GET)·저장(POST)
│  ├─ zh-translate.js            # 중국어 문장·낱말 → 한국어 뜻(무료 번역 + 캐시)
│  └─ zh-books.js                # 중국어 책 목록·본문 ↔ 노션 '중국어 책 DB' (등록·고치기·지우기)
├─ api/                          # Vercel 런타임 — netlify/functions 를 감싸는 한 줄짜리 어댑터
│  ├─ _bridge.js                 # (req,res) ↔ Netlify event/응답 변환
│  ├─ library.js · notion-log.js · log.js · zh-books.js · zh-translate.js
├─ vercel.json                   # outputDirectory=public, /.netlify/functions/* → /api/* rewrite, 헤더
├─ tools/
│  ├─ build-preview.py           # 단일 HTML 미리보기 생성
│  ├─ make-icons.py              # 캔디 아이콘 PNG 3종 + SVG 재생성(원본: tools/icon-source.png)
│  ├─ build-learning-tables.py   # 말하기 문장·코스 할 일 원본 → library.json + 노션 표 Markdown
│  ├─ build-notion-library-page.py  # library.json → 노션 페이지 마크다운
│  ├─ build-books-json.js        # 노션 ‘중국어 책 DB’ → public/data/books.json (정적 판용 책 묶음)
│  ├─ serve-vercel.js            # Vercel 판 로컬 서버(rewrite 까지 흥내)
│  ├─ verify-vercel.py           # 배포본/로컬을 3화면으로 열어 보는 확인 스크립트
│  └─ verify-notion-page.py      # 만든 페이지가 자료를 빠짐없이 담았는지 대조
├─ netlify.toml                  # publish=public, functions=netlify/functions
├─ package.json
├─ tests/
│  ├─ notion-log.test.js         # 기록 함수 단위 테스트 18개
│  ├─ library.test.js            # 자료 함수 단위 테스트 29개
│  ├─ app.test.js                # 앱 자료 로딩·렌더링 검사 12개(가짜 DOM)
│  ├─ data.test.js               # 자료 파일 검사 22개
│  ├─ zh-reader.test.js          # 중국어 읽기 순수 함수 21개(글자 정리·문장 나누기·병음·낱말·공유)
  ├─ zh-books.test.js           # 중국어 책 노션 연동 21개(본문 나누기·등록·고치기·지우기·권한 가드)
│  ├─ zh-translate.test.js       # 번역 함수 10개(가짜 fetch)
│  ├─ vercel-api.test.js         # Vercel 어댑터·vercel.json 규칙 17개
│  ├─ pwa.test.js                # 매니페스트 MIME·start_url·서비스 워커 등록 검사 8개
│  └─ pages.test.js              # GitHub Pages 호환 11개 — 루트 절대경로 0건·정적 모드 분기·상대경로 매니페스트
└─ README.md
```

---

## 2. 노션 준비 (한 번만)

### 2-1. Integration을 **두 곳**에 연결합니다

| 무엇 | 노션 위치 | 앱에서의 쓰임 |
| --- | --- | --- |
| **자료 목록 페이지** | `📚 은서의 다국어 놀이터 — 자료 목록` (`422b91ef-12f0-816f-a00f-febc924bff30`) | 라이브러리 탭 자료 216개 (제목·언어·유형·단계·난이도·링크·도서관링크·빌리빌리·메모) + 학교 중국어 문장 100개 + 프랑스어 기초 단어 60개 |
| **기록 DB** | `은서 독서 기록` (`422b91ef-12f0-8086-94fb-efddc4a764ce`) | 독서 기록 탭 저장·조회 |

> ⚠️ 페이지와 DB **양쪽**에서 우측 상단 `⋯` → **Connections** → Integration을 추가해야 합니다.
> 페이지에 연결하면 그 페이지에 있는 표를 읽을 수 있고, DB에 연결해야 기록이 오갑니다.
> 하나라도 빠지면 각각 `404 notion_not_found`(기록) / 내장 자료로 자동 대체(자료)가 됩니다.

### 2-2. 자료 목록 페이지의 표 규칙

앱은 페이지 안의 **표(table) 블록**을 읽어 자료로 바꿉니다. 열 순서는 상관없고 **머리글 이름**으로 찾습니다.

| 표 | 알아보는 머리글 | 앱에서 |
| --- | --- | --- |
| 자료 표 | `제목` + `유형` + `언어` (필수), `단계` `난이도` `메모` `팁` `검색어`, `낭독 링크` / `재생 링크` / `읽기 링크`, `빌리빌리` | 라이브러리 카드 |
| 무료 사이트 표 | `사이트` + `언어` (+ `무엇을 주나` `대상` `팁` `링크`) | 라이브러리 하단 '무료로 읽고 듣는 곳' |
| 작품 바로가기 표 | `사이트` + `작품` (+ `링크` `메모`) | 사이트 카드의 작품 링크 |
| **말하기 문장 표** | `언어` + `단계` + `문장` (+ `상황` `발음` `한국어 뜻` `팁`) | 앱 '매일 5분 — 말하기 카드' 4개 언어 카드 (`speaking`) |
| **스텝별 코스 할 일 표** | `언어` + `단계` + `할 일` (+ `힌트`) | 앱 '언어별 오늘의 코스' 체크리스트 (`courseTasks`) |
| 학교 중국어 문장 표(예전) | `상황` + `중국어`(간체) + `병음` + `한국어 뜻` | 예전 100문장 자료 (`chineseSentences`) — 앱은 새 말하기 표를 먼저 씁니다 |
| 프랑스어 단어 표(예전) | `주제` + `프랑스어` + `한국어 뜻` (+ `쉬운 한글 발음`) | 예전 60단어 자료 (`frenchWords`) — 새 표가 비어 있을 때만 씁니다 |
| 그 밖의 표(단계 기준표 등) | — | 무시 |

- `유형`은 `책`/`영상`, `언어`는 `영어`/`한글`/`중국어`/`프랑스어`(영문 `book`·`English`도 인식).
- `단계`는 **`Step 1`~`Step 4`** 중 하나로 적습니다(앱이 이 값에서 tier 를 읽어 아이 맞춤 레벨과 맞춥니다).
- 말하기 문장 표와 코스 할 일 표는 **언어 × Step 마다** 행을 둡니다. 아이의 지금 Step 행만 골라 보여 주고, 그 Step 이 비어 있으면 가까운 Step 으로 채웁니다.
- 표 원본은 `tools/build-learning-tables.py` 하나에서 나옵니다. 문장을 고칠 때는 이 파일을 고치고 `python3 tools/build-learning-tables.py` 를 실행하면 `public/data/library.json` 과 `tools/notion-tables/*.md`(노션에 붙일 표)가 함께 갱신됩니다.
- **링크는 셀에 걸린 주소**를 씁니다. 셀에 적힌 글자는 카드의 작은 설명줄(예: `PBS KIDS · 27분`)로 보입니다.
- `읽기 링크`가 Storyline Online·Storynory·FreeKidsBooks·Storybooks Canada·Il était une histoire면 앱이 **무료** 배지를 붙입니다.
- 표를 고치고 **최대 5분** 뒤(함수 메모리 캐시) 앱에 반영됩니다. 캐시를 건너뛰려면 `/.netlify/functions/library?refresh=1`.
- 페이지를 다시 만들거나 표를 크게 손봤다면 `python3 tools/build-notion-library-page.py` 로 자료 파일에서 페이지 마크다운을 다시 뽑을 수 있습니다(만든 뒤 `tools/verify-notion-page.py` 로 대조).

### 2-3. 기록 DB 컬럼

| 컬럼 | 타입 | 값 예시 |
| --- | --- | --- |
| `이름` | Title | Elephant & Piggie |
| `언어` | Select | 영어 · 한글 · 중국어 · 프랑스어 |
| `유형` | Select | 책 · 영상 |
| `날짜` | Date | 2026-11-25 |
| `난이도` | Text(rich text) | AR 0.9 · 170L · ORT 2 |
| `활동` | Select | 스스로 읽기 · 집중듣기 · 흘려듣기 · 영상 |
| `독후감` | Text(rich text) | 책이 우리한테 말을 걸어서 웃겼어요 |
| `ISBN` | Text(rich text) | 9781423101467 |

> Select 옵션은 비어 있어도 됩니다. 저장할 때 앱이 **없는 옵션을 자동으로 추가**하려고 시도하고,
> 권한이 없으면 그 값만 건너뛰고 나머지를 저장한 뒤 화면에 안내합니다.

### 2-4. Integration 토큰

1. <https://www.notion.so/profile/integrations> → **New integration**
2. 이름(예: `eunseo-reading-app`), 워크스페이스 선택, 기능은 **Read / Insert / Update content** 허용
3. 생성된 **Internal Integration Secret**(`secret_…` 또는 `ntn_…`)을 복사
4. 2-1처럼 **자료 목록 페이지와 기록 DB 양쪽**에 Connections 추가

---

## 3. Netlify 배포

> ⚠️ **드래그 앤 드롭으로는 함수가 배포되지 않습니다.** Netlify의 수동 드롭 배포는 정적 파일만 올리고
> `netlify/functions`를 실행하지 않아요. 노션 연동(자료·기록)까지 쓰려면 **아래 A(CLI) 또는 B(GitHub)** 를 써 주세요.
> 드롭 배포는 화면만 확인하는 '데모 모드'로만 쓸 수 있습니다(`public` 폴더만 드롭).

### 방법 A — Netlify CLI (가장 빠름, 권장)

```bash
cd eunseo-reading-app
npm install                       # netlify-cli 설치 (개발 도구일 뿐, 사이트에는 안 올라갑니다)
npx netlify login                 # 브라우저에서 로그인
npx netlify init                  # "Create & configure a new site" 선택 → 팀 선택 → 사이트 이름 지정
npx netlify env:set NOTION_TOKEN "secret_..."          # 2-4에서 복사한 값
npx netlify env:set NOTION_DATABASE_ID "422b91ef-12f0-8086-94fb-efddc4a764ce"
npx netlify env:set NOTION_LIBRARY_ID "422b91ef-12f0-816f-a00f-febc924bff30"   # 선택(기본값과 같음)
npx netlify env:set NOTION_ZH_DB_ID "426b91ef-12f0-80f5-8b3c-f2fe3aa31ce8"     # 중국어 책 DB (선택, 기본값과 같음)
npx netlify deploy --prod         # 함수 + 정적 파일 배포
```

`netlify.toml`이 `publish = "public"`, `functions = "netlify/functions"`를 이미 지정하고 있어
빌드 명령은 필요 없습니다(정적 파일 + 함수 2개).

### 방법 B — GitHub 연결 (자동 배포)

1. 이 폴더를 GitHub 저장소에 올리기
2. Netlify → **Add new site → Import an existing project** → 저장소 선택
3. Build command는 비우고, **Publish directory**에 `public` 입력 (`netlify.toml`이 있으면 자동 인식)
4. **Environment variables**에 `NOTION_TOKEN`, (선택) `NOTION_DATABASE_ID`·`NOTION_LIBRARY_ID` 추가 → Deploy

### 배포 확인

```bash
curl https://<사이트주소>/.netlify/functions/library?ping=1
# → {"ok":true,"pong":true,"hasToken":true,"libraryId":"422b91ef-…","source":"notion","cached":false}

curl "https://<사이트주소>/.netlify/functions/library" | head -c 300
# → {"meta":{...},"items":[…],"chineseSentences":[100개],"frenchWords":[60개],"ok":true,"source":"notion","count":216,…}

curl "https://<사이트주소>/.netlify/functions/notion-log?ping=1"
# → {"ok":true,"pong":true,"hasToken":true,"databaseId":"422b91ef-…","demo":false}
```

- `source:"file"` 이면 노션을 읽지 못해 **내장 `library.json`** 으로 응답한 것입니다. 응답의 `fallback.code` 를 보세요
  (`no_token`, `notion_auth`, `notion_not_found`, `notion_empty`, `notion_network`).
- `hasToken:false` 면 환경변수가 없습니다. 환경변수를 추가한 뒤 **Deploys → Trigger deploy → Clear cache and deploy site**로 한 번 재배포해 주세요.

---

## 3-1. Vercel 배포 (무료 Hobby 플랜)

Netlify 무료 크레딧이 떨어졌을 때 쓰는 두 번째 서버 런타임입니다. **같은 저장소, 같은 함수 본체**로 돕니다.

| 무엇 | 어디 |
| --- | --- |
| 정적 사이트 | `public/` 을 그대로 서빙 (`vercel.json` 의 `outputDirectory`) |
| 서버 함수 | `api/*.js` — `netlify/functions/*.js` 를 `api/_bridge.js` 로 감싼 얇은 어댑터 |
| 주소 호환 | `vercel.json` rewrite: `/.netlify/functions/<이름>` → `/api/<이름>` (앱 코드는 그대로) |

함수 본체는 `netlify/functions/` 한 벌만 고치면 Netlify·Vercel 양쪽에 함께 반영됩니다.
`api/*.js` 는 **모듈을 require 해서 넘기는 한 줄**이므로, `wrap('../netlify/functions/x.js')` 처럼
경로 문자열을 넘기면 안 됩니다 (Vercel 빌드 ncc 가 require 를 따라가지 못해 배포본에서 깨집니다 — `tests/vercel-api.test.js` 가 지킵니다).

### 배포 순서 (GitHub 연결)

1. Vercel → **Add New → Project** → GitHub 저장소 `cc1825/multilingual` **Import**
2. Framework Preset `Other`, Root Directory 그대로(`./`) — `vercel.json` 이 나머지를 정합니다
3. **Environment Variables** 에 다섯 개를 먼저 넣고 Deploy (넣기 전에 배포하면 `hasToken:false` 가 되고, 고친 뒤에는 한 번 더 배포해야 반영됩니다)

   | 이름 | 값 |
   | --- | --- |
   | `NOTION_TOKEN` | 노션 Integration 토큰 (`secret_…`/`ntn_…`) |
   | `NOTION_DATABASE_ID` | `422b91ef-12f0-8086-94fb-efddc4a764ce` (독서 기록 DB) |
   | `NOTION_LIBRARY_ID` | `422b91ef-12f0-816f-a00f-febc924bff30` (자료 목록 페이지) |
   | `NOTION_ZH_DB_ID` | `426b91ef-12f0-80f5-8b3c-f2fe3aa31ce8` (중국어 책 DB) |
   | `NOTION_TZ` | `Asia/Shanghai` (선택, 기본값과 같음) |

4. 배포가 끝나면 주소 확인 — `https://<프로젝트>.vercel.app/`

> `package.json` 의 `engines.node` 는 `22.x` 입니다. Vercel 은 **22.x · 24.x · 26.x** 만 받고 `20.x`·`>=18` 같은 값은 빌드 첫 줄에서 거부합니다(Netlify 는 `netlify.toml` 의 `NODE_VERSION=20` 이 우선하므로 20 으로 돌아도 코드는 그대로 동작합니다).

### 배포 확인

```bash
curl "https://<주소>/.netlify/functions/library?ping=1"   # 앱이 부르는 주소 그대로
curl "https://<주소>/api/library?ping=1"                 # Vercel 함수 주소
curl "https://<주소>/.netlify/functions/notion-log?ping=1"
```

- `source:"notion"`, `hasToken:true` 이면 정상입니다.
- Hobby 플랜은 **Deployment Protection**(Vercel 로그인 필요)이 켜져 있으면 외부에서 401 이 됩니다.
  프로젝트 → Settings → Deployment Protection 에서 끄면 바로 열립니다(재배포 불필요).

### 로컬에서 Vercel 판 확인 (배포 없이)

```bash
node tools/serve-vercel.js --port 8080 --env .env.vercel.local
#   → http://localhost:8080  (/.netlify/functions/* 를 /api/* 로 넘기는 rewrite 까지 흉내냅니다)
python3 tools/verify-vercel.py http://localhost:8080 /workspace/browser/vercel-local
#   → 모바일 390×844 · 태블릿 1024×768 · 데스크톱 1440×900 에서 콘솔 오류·실패 요청 0건,
#     노션 자료 216개 · 내 책 5권 · 문장 🔊 오른쪽 정렬 · 사진 OCR 실사용 · 정적 판 분기까지 확인
```

`.env.vercel.local` 은 `.gitignore`(`.env.*`)에 걸려 있어 저장소에 올라가지 않습니다.

---

## 4. 로컬에서 미리 보기

```bash
# 함수까지 함께 (권장)
npm install
npx netlify dev            # http://localhost:8888
#   → 노션 자료 목록을 실제로 읽어 옵니다(토큰이 있을 때)

# 정적 파일만 (노션 연결 없이 화면만 확인)
python3 -m http.server 8080 --directory public
# http://localhost:8080  → 자료는 data/library.json, 기록은 이 브라우저에만 저장(데모)
```

### 단일 HTML 파일로 바로 확인 (서버 없이, 폰·태블릿·PC)

`eunseo-reading-app-preview.html` 하나만 있으면 HTML·CSS·JS·자료가 전부 들어 있어
파일을 그대로 열어도(file://) 3개 탭·필터·검색·영상/낭독 링크·기기 저장이 동작합니다.
(미리보기는 내장 자료를 쓰고, 노션 연동은 배포본에서만 동작합니다.)

```bash
python3 tools/build-preview.py
# → 워크스페이스 루트의 eunseo-reading-app-preview.html 갱신
```

자료(`library.json`)나 화면을 고친 뒤에는 이 스크립트를 다시 돌려 미리보기 파일도 함께 갱신해 주세요.

---

## 5. 자료(`data/library.json`) 안내

**원본은 노션 페이지**이고, `public/data/library.json`은 ① 노션을 읽지 못할 때의 대체본 ② 단계·로드맵·설문·난이도 규칙처럼 표에 담기 어려운 설정의 보관처입니다.

- **216개** 자료: 영어 79(책 61·영상 18), 한글 48(책 40·영상 8), 중국어 50(책 33·영상 17), 프랑스어 39(책 23·영상 16)
- 네 언어 모두 **Step 1~4**에 책과 영상이 골고루 있고, 각 항목에 `tier`(1~4)가 붙어 있습니다.
- 영상 **59편 전부 실제 재생 링크** — 유튜브 `watch?v=` 58편 + 빌리빌리 재생 링크 1편(布鲁伊). 중국어 5편은 같은 작품의 **Bilibili 직링크**(`bilibiliDirect`)를 함께 넣어 첫 버튼으로 노출합니다.
- 책 **157권 중 105권에 유튜브 낭독·오디오북 링크**(oEmbed로 하나씩 실제 존재 확인) + **무료 직링크 50권**(Storybooks Canada 43 — 중국어 28·프랑스어 15, Storyline Online 5, Storynory 2). 직링크가 있으면 그 책의 첫 버튼이 '📖 무료로 읽기'이고, 없는 책만 「🎧 낭독 찾기」·「도서관에서 찾기」로 안내합니다(낭독·읽기 링크가 모두 없는 책은 2권: 꼬마마녀·Why? 인체 — 검색 버튼만).
- **Storybooks Canada**: 중국어 28권·프랑스어 15권을 L1~L5 단계로 나눠 넣었습니다(페이지마다 해당 언어 낭독 오디오). L1·L2→Step 1~2, L3→Step 3, L4~5→Step 4.
- **'도서관에서 찾기'는 Open Library 실측 검증을 통과한 24권에만** 붙습니다(제목 일치 + 실제 대출·열람 가능 판본). 제목만으로 주소를 만들지 않습니다.
- **링크 전수 검증(2026-11-29)**: library.json·사이트·참고 링크 **279개**를 실제로 호출 — 유튜브 146개는 oEmbed 200, 무료 도서·사이트는 HTTP 200, Bilibili 직링크 6개는 봇 차단(412) 때문에 브라우저로 직접 열어 재생 화면 확인. 깨진 링크 0건.
- **무료 사이트 9곳** + 작품별 바로가기 — 중국어 3곳(Boba Chinese Library·Pagine 중국어 그림책·Little Fox Chinese). Boba는 실제로는 구독 서비스라 '무료 체험 + Kids Club'으로 표기.

### 자료 한 개 추가하기

1. **노션 페이지**의 해당 언어 표에 행을 추가합니다(제목·유형·언어는 꼭 채우기). 최대 5분 뒤 앱에 나타납니다.
2. 노션 없이도 동작하게 하려면 `public/data/library.json`의 `items` 배열에도 같은 항목을 넣습니다.

```json
{
  "id": "en-b-999",
  "lang": "en",
  "type": "book",
  "title": "Pete the Cat: I Love My White Shoes",
  "subtitle": "Eric Litwin",
  "stage": "Step 2",
  "tier": 2,
  "level": "AR 1.8 · AD460L · ORT 4–5",
  "note": "노래처럼 읽는 문장 반복",
  "tip": "",
  "url": "",
  "site": "",
  "searchQ": "Pete the Cat I Love My White Shoes read aloud",
  "readAloudUrl": "https://www.youtube.com/watch?v=...",
  "readUrl": "https://openlibrary.org/search?q=Pete%20the%20Cat"
}
```

| 키 | 설명 |
| --- | --- |
| `stage` | `Step 1`~`Step 4` 중 하나. 앱이 여기서 `tier`(1~4)를 읽어 아이 맞춤 레벨과 맞춥니다 |
| `url` | 영상이면 **실제 재생 링크**, 무료 책이면 그 책 페이지 |
| `bilibiliDirect` | 중국어 영상의 **Bilibili 실제 재생 링크**(있으면 첫 버튼으로 노출) |
| `readAloudUrl` | 낭독·오디오북 링크(책 카드의 '🎧 낭독 듣기'). Bilibili 링크는 '🎬 빌리빌리에서 보기'로 표시됩니다 |
| `readUrl` / `readLabel` | 노션 표 '도서관 링크' 열의 Open Library 주소와 버튼 이름. **제목으로 자동 생성하지 않습니다** — 실제 대출·열람이 확인된 책(현재 영어 24권)에만 값이 있고, 나머지(한글 24·중국어 15 포함)에는 버튼이 없습니다 |
| `searchQ` | 링크가 없을 때 쓰는 유튜브 검색어(마지막 수단) |

`tests/data.test.js`가 형식과 링크 유무를 검사합니다.

---

## 6. 내 책 읽기 탭 (한글·영어·중국어·프랑스어)

### 어떻게 동작하나

```
사진(카메라/앨범) 또는 붙여넣은 글
   ─▶ 브라우저에서 전처리(그레이스케일·대비 늘이기) ─▶ tesseract.js OCR
        · 먼저 chi_sim 으로 읽고, 글자가 한글이나 로마자면 그 언어(kor/eng/fra)로 한 번 더 (자동 재인식)
        · 편집기에서 언어를 직접 고르면 그 언어로 바로 읽음
   ─▶ 글자 정리(언어별) ─▶ **언어 자동 인식**(한글·한자 글자 비율 + 프랑스어 악센트·생략형·기본 낱말 점수)
   ─▶ 사용자가 확인·수정 ─▶ 책 이름·언어와 함께 '등록'
   ─▶ zh: pinyin-pro 병음 + 낱말 사전 / en·fr: 문장별 뜻 + 주요 낱말 뜻 / ko: 어려운 낱말 풀이 + 영어 표현
   ─▶ 문장별 한국어 뜻(/ .netlify/functions/zh-translate) · 🔊 Web Speech(언어별 음성)
```

- **언어 자동 인식**: 한글 글자가 12% 이상이면 한국어, 한자가 15% 이상이면 중국어, 로마자 글은 악센트(é·ç·à…)와 생략형(l’, d’, j’)·기본 낱말 점수로 프랑스어/영어를 가릅니다. 편집기의 `🔎 자동 / 🇰🇷 한글 / 🇬🇧 영어 / 🇨🇳 중국어 / 🇫🇷 프랑스어` 로 직접 고를 수도 있고, 읽기 화면의 **언어 다시 인식** 버튼으로 언제든 다시 판별합니다.
- **책 언어 저장**: 노션 책 페이지의 **아이콘**(🇰🇷·🇬🇧·🇨🇳·🇫🇷)으로 저장합니다. 그래서 다른 기기에서도 같은 언어로 열립니다. 아이콘이 없는 예전 책은 본문에서 언어를 알아냅니다.

- **추가 비용 0원**: OCR은 기기 안(브라우저)에서 돌고, 병음·사전·한국어 낱말 풀이는 앱에 들어 있습니다.
  문장 뜻만 Netlify 함수가 무료 공개 API(MyMemory → 막히면 Google 공개 번역)로 채우고, 결과를 함수 메모리와 기기에 캐시합니다.
- **처음 한 번만 내려받기**: OCR 학습데이터는 중국어 20MB, 영어 2MB, 프랑스어 0.6MB, 한국어 1.1MB(압축)입니다.
  그 언어로 처음 사진을 읽을 때 한 번만 받아 브라우저에 캐시합니다(`public/vendor` 약 31MB).
- **병음**: `pinyin-pro`로 문맥에 맞는 다의자 병음(长大 → zhǎng dà)을 붙입니다. `<ruby>한자<rt>병음</rt></ruby>` 구조.
- **낱말**: 🇨🇳 `Intl.Segmenter('zh')` + 사전으로 다시 합치기/쪼개기 / 🇬🇧·🇫🇷 띄어쓰기 단위로 나누고 관사·전치사·생략형은 빼고 **한 문장에 주요 낱말 6개까지** 뜻을 답니다 / 🇰🇷 어절 단위로 나누어 앱 안의 **초2~3 낱말 풀이 사전**(70여 개)에 있는 낱말에 쉬운 풀이를 붙입니다.
- **읽어 주기**: 문장별 🔊(Web Speech `zh-CN`·`en-US`·`fr-FR`·`ko-KR`), '전체 읽기'는 문장을 차례로 읽습니다.

### 저장과 다른 기기로 옮기기

| 방법 | 어디에 | 설명 |
| --- | --- | --- |
| **노션 (원본)** | 노션 페이지 `중국어 책 DB` (`426b91ef-12f0-80f5-8b3c-f2fe3aa31ce8`, 자료 목록의 하위 페이지) | 책 한 권 = 그 페이지 아래의 **하위 페이지** 하나. 페이지 제목이 책 이름, 본문이 책 글, **페이지 아이콘이 책 언어**입니다. 아이폰·갤럭시 탭이 같은 목록을 봅니다 |
| 자동 저장 (캐시) | 이 브라우저의 `localStorage`(`eunseo.books.v2`) | 노션에서 받은 목록·본문을 기기에 캐시합니다. 오프라인이거나 불러오는 동안 이 캐시로 보여 줍니다(예전 `eunseo.zh.books.v1` 은 첫 실행 때 그대로 이어받습니다) |
| **정적 판 묶음** | `public/data/books.json` | GitHub Pages 판은 노션 함수가 없어, 배포 시점의 책 목록·본문을 이 파일에서 읽습니다. 이 기기에서 새로 만든 책·고친 책은 그 위에 합쳐 보여 주고, 지운 책은 `localStorage`(`eunseo.books.bundle-hidden.v1`)에 남겨 다시 나타나지 않게 합니다 |
| 공유 | `https://candy-playground.netlify.app/#book=…` | 책 제목·본문·언어를 링크에 담습니다. 다른 기기에서 열면 그 책이 저장되고 노션에도 올라갑니다(예전 `#zh=` 링크도 열립니다) |
| 파일 내보내기/가져오기 | `eunseo-books-YYYY-MM-DD.json` | 기기를 바꾸거나 백업할 때 |

> `은서 책 기록 db`(독서 기록)와 `자료 목록` 페이지는 중국어 책과 무관하므로 함수가 **읽지도 쓰지도 않습니다**.
> 예전 버전에서 이 기기에만 저장해 둔 책은 첫 실행 때 한 번 노션으로 올라가고, 그 뒤에는 어느 기기에서든 같은 목록을 봅니다.

정적(GitHub Pages) 판에 책을 새로 담으려면(노션에 책을 더한 뒤):

```bash
node tools/build-books-json.js      # 노션 책 DB → public/data/books.json (책 수·언어·글자 수 출력)
```

### 낱말 사전 (`public/data/zh-dict.json`)

- **10,594개** — HSK 1~7 표제어 전체 + 그림책에 자주 나오는 낱말(동물·음식·자연·가족·감정·행동 등) 화이트리스트.
- 출처: **한중종합사전 사전 데이터**(국립국어원 표준국어대사전·한국어기초사전, CC-CEDICT, Unicode Unihan 기반) · **CC BY-SA 4.0**.
  고유명사(병음이 대문자로 시작)와 이체자·성씨·양사 설명은 걸러 냈고, 아이에게 부적절한 낱말은 화이트리스트에 없어 들어오지 않습니다.
- 다시 만들기:

```bash
# ① 원본 내려받기 (약 34MB)
curl -L -o /tmp/tsv.tar.gz https://github.com/ongocompany/hanjadict-data/releases/download/v2026.10.22/hanjadict-data-2026.10.22-tsv.tar.gz
mkdir -p /tmp/hanjadict && tar -xzf /tmp/tsv.tar.gz -C /tmp/hanjadict --strip-components=1
# ② 사전 만들기
HANJADICT_TSV=/tmp/hanjadict python3 tools/build-zh-dict.py
```

### 번역 함수 `/.netlify/functions/zh-translate`

```bash
curl -s -X POST https://candy-playground.netlify.app/.netlify/functions/zh-translate \
  -H 'Content-Type: application/json' \
  -d '{"src":"zh","sentences":["小兔子在森林里迷路了。"],"words":["森林"]}'
# → {"ok":true,"provider":"mymemory","sentences":{"小兔子在森林里迷路了。":"작은 토끼가 숲에서 길을 잃었어요."},
#    "words":{"森林":"숲"},"failed":{"sentences":[],"words":[]},"cached":0,"count":2,"ms":820}
```

- `src` 는 `ko`·`en`·`zh`·`fr`(없으면 `zh`), `target` 은 기본 `ko` 이고 `en` 도 됩니다(한국어 책의 영어 표현 팁).
- 환경변수 필요 없음. 한 번에 문장 30개·낱말 80개까지, 8.5초 안에 끝나고 남은 것은 `failed` 로 돌려줍니다. 문장 뜻을 먼저 번역합니다.
- 한국어가 아닌 응답·원문과 같은 응답은 버립니다. 같은 문장은 다시 번역하지 않습니다(함수 메모리 캐시).
- `GET /?ping=1` 로 살아 있는지 확인할 수 있습니다.

### 노션 함수 `/.netlify/functions/zh-books`

```bash
# 목록 (최근 책이 앞)
curl -s "https://candy-playground.netlify.app/.netlify/functions/zh-books?refresh=1"
# → {"ok":true,"source":"notion","count":2,"books":[{"id":"426b91ef-…","title":"小熊找月亮","createdAt":"…","updatedAt":"…"}]}

# 한 권의 본문까지
curl -s "https://candy-playground.netlify.app/.netlify/functions/zh-books?id=426b91ef-…"

# 등록 / 고치기 / 지우기(보관)
curl -s -X POST   …/zh-books -H 'Content-Type: application/json' -d '{"title":"小熊找月亮","text":"小熊在森林里走。"}'
curl -s -X PATCH  …/zh-books -H 'Content-Type: application/json' -d '{"id":"426b91ef-…","title":"새 제목","text":"새 본문"}'
curl -s -X DELETE …/zh-books?id=426b91ef-…
```

- 본문은 노션 문단 블록 하나에 `rich_text` 조각(1,900자 이하)으로 나눠 담습니다 — 노션의 2,000자 제한에 걸리지 않고, 읽을 때 조각을 그대로 이어 붙여 원문과 똑같이 복원합니다.
- 목록은 30초 동안 함수 메모리에 기억하고, 쓰기가 생기면 즉시 버립니다(`?refresh=1` 로 항상 새로 읽기).
- 고치기·지우기는 그 페이지가 `중국어 책 DB`의 하위 페이지일 때만 실행합니다(다른 페이지 id가 들어와도 다른 DB는 건드리지 않음).
- `GET /?ping=1` 로 연결 상태를 확인합니다.

### 한계

- 사진이 흐리거나 비뚤면 글자를 잘못 읽을 수 있어요(밝은 곳에서, 책을 펴고, 글자가 크게). 등록 전에 고칠 수 있고, 직접 붙여 넣어도 됩니다.
- 문장 뜻은 무료 번역이라 다듬어지지 않을 수 있습니다. 그래서 단어별 뜻(사전)을 함께 보여 줍니다.
- 문장 뜻을 못 불러오면 병음과 단어 뜻만으로 읽습니다(앱은 계속 동작).

---

## 7. 함수 API

### GET `/.netlify/functions/library`

앱이 시작할 때 부르는 **자료** 함수입니다. 노션 페이지의 표를 읽어 앱 데이터로 돌려줍니다.

```json
{
  "meta": { "title": "은서의 다국어 놀이터", "updated": "2026-11-25", "source": "notion", "pageId": "422b91ef-…" },
  "languages": [ … ], "roadmap": { "en": { … } }, "levelRules": [ … ], "references": [ … ],
  "items": [{
    "id": "en-b-1", "lang": "en", "type": "book", "title": "Brown Bear, Brown Bear, What Do You See?",
    "subtitle": "Bill Martin Jr.", "stage": "Step 1", "tier": 1, "level": "AR 1.5 · AD200L · ORT 1–2",
    "note": "색·동물 반복, 첫 소리내어 읽기", "tip": "", "url": "",
    "readAloudUrl": "https://www.youtube.com/watch?v=pdHCYgO9zh8", "sourceLabel": "낭독: HenryHoltBYR",
    "readUrl": "https://openlibrary.org/search?q=…", "readLabel": "도서관에서 찾기", "searchQ": "…"  // readUrl은 검증된 책에만
  }],
  "platforms": [{ "lang": "en", "name": "Storynory", "url": "…", "picks": [ … ] }],
  "ok": true, "source": "notion", "count": 216, "platformCount": 9, "sentenceCount": 100, "wordCount": 60, "cached": false
}
```

- `source:"notion"` — 노션에서 읽음. `source:"file"` — 내장 `library.json`으로 대체(이유는 `fallback.code`).
- `languages`·`roadmap`·`levelRules`·`references`는 늘 내장 자료에서 옵니다(코스·난이도 규칙은 표가 아니라 앱 설정).
- 읽어 온 자료가 **10개 미만**이면 표를 잘못 읽은 것으로 보고 내장 자료로 대체합니다(`notion_empty`).
- 메모리 캐시 **5분**(`?refresh=1`로 건너뛰기), 응답 헤더 `Cache-Control: public, max-age=300`.
- 앱은 이 함수가 실패하면 `data/library.json`으로 한 번 더 시도합니다.

### GET `/.netlify/functions/notion-log?limit=40`

```json
{
  "ok": true, "demo": false, "mode": "database",
  "databaseTitle": "은서 독서 기록",
  "columns": ["이름", "언어", "..."], "missingColumns": [],
  "count": 1,
  "records": [{
    "id": "page-id", "title": "Elephant & Piggie", "language": "영어", "type": "책",
    "date": "2026-11-25", "level": "AR 0.9 · 170L", "activity": "집중듣기",
    "review": "…", "isbn": "9781423101467", "url": "https://notion.so/…"
  }]
}
```

`NOTION_TOKEN`이 없으면 `{"ok":true,"demo":true,"records":[]}` — 앱이 자동으로 localStorage로 전환합니다.

### POST `/.netlify/functions/notion-log`

```json
{
  "title": "Fly Guy", "language": "영어", "type": "책", "date": "2026-11-25",
  "level": "AR 1.3 · 270L · ORT 2", "activity": "스스로 읽기",
  "review": "파리가 재밌었어요", "isbn": "9780439552492"
}
```

응답: `{"ok":true,"saved":true,"record":{…},"warnings":[]}`
- 없는 컬럼은 값만 건너뛰고 `warnings`에 알려 줍니다.
- 노션 API는 2022-06-28(데이터베이스) 방식을 먼저 쓰고, 막히면 2025-09-03(데이터 소스) 방식으로 자동 전환합니다.
- CORS는 같은 사이트(또는 `ALLOWED_ORIGINS`에 적은 주소)에서만 허용합니다.

### 환경변수

| 이름 | 필수 | 기본값 | 쓰임 |
| --- | --- | --- | --- |
| `NOTION_TOKEN` | ✔ | — | 노션 Integration 시크릿. 없으면 자료는 내장 JSON, 기록은 데모 모드 |
| `NOTION_DATABASE_ID` | – | `422b91ef-12f0-8086-94fb-efddc4a764ce` | 기록 DB |
| `NOTION_LIBRARY_ID` | – | `422b91ef-12f0-816f-a00f-febc924bff30` | 자료 목록 페이지 |
| `ALLOWED_ORIGINS` | – | — | 다른 도메인에서 함수를 부를 때 허용할 origin(쉼표 구분) |
| `NOTION_TZ` | – | `Asia/Shanghai` | 날짜 기본값 기준 시간대 |

### POST `/.netlify/functions/zh-translate`

'중국어 읽기' 탭의 문장·낱말 뜻을 채우는 함수입니다(환경변수 없음). 자세한 사용법은 [6. 중국어 읽기 탭](#6-중국어-읽기-탭)을 보세요.

```json
{ "sentences": ["小兔子在森林里迷路了。"], "words": ["森林", "迷路"] }
```
```json
{ "ok": true, "sentences": { "小兔子在森林里迷路了。": "작은 토끼가 숲에서 길을 잃었어요." },
  "words": { "森林": "숲", "迷路": "길을 잃다" }, "failed": { "sentences": [], "words": [] },
  "provider": "mymemory", "cached": 2, "count": 3, "ms": 840 }
```

응답에는 `chineseSentences`(학교 중국어 100문장: `no`·`situation`·`zh`·`pinyin`·`ko`)와
`frenchWords`(프랑스어 60단어: `no`·`topic`·`fr`·`reading`·`ko`)가 함께 실립니다. 페이지에서 두 표를 못 찾으면
내장 `library.json`의 같은 데이터로 채우고 `warnings`에 알려 줍니다.

---

## 8. 테스트

```bash
node tests/notion-log.test.js   # 18개: 데모 모드·속성 변환·select 옵션·오류 응답·data source 전환
node tests/library.test.js      # 29개: 표 판별(자료·사이트·작품·문장·단어)·열 이름 매칭·중첩/페이지 나눔·캐시·대체(fallback)·한글 책 도서관 링크 제외
node tests/app.test.js          # 12개: 미리보기/노션 함수/파일 대체 — 세 경로 모두 카드까지 그려지는지 + 말하기 카드 3문장·4단어 + 한글 책 도서관 버튼 없음·중국어 사이트 3곳 + 중국어 그림책 첫 버튼이 1:1 직링크인지
node tests/data.test.js         # 21개: 자료 형식·링크·중복 + 4개 언어 × Step 1~4 책/영상 보유 + 공인 기준 표기 + 진단 설문 4지선다 + 기본 레벨 + 옛 단계 표기 0건
node tests/personalize.test.js  # 14개: 칩·모달 렌더, 설문·직접 선택, localStorage 저장/복원, 이름 반영, 오늘의 가이드·라이브러리 필터 연동, 표기 0건
node tests/pwa.test.js          # 8개: 매니페스트 MIME·start_url·서비스 워커
node tests/pages.test.js        # 12개: GitHub Pages 서브패스 호환 — 루트 절대경로 0건·정적 모드 분기(fetch 앞)·books.json 은 정적 판에서만·상대경로 매니페스트·.nojekyll
node tests/zh-reader.test.js    # 48개: 사전·OCR 글자 정리·문장 나누기·병음·낱말·여러 장 이어 읽기·사진 고르기 화면·공유 링크
node tests/books-bundle.test.js # 11개: books.json 내용(책 5권·본문 끝까지) + 정적 판 병합(이 기기 책·고친 책·지운 책·중복 제목)
node tests/zh-translate.test.js # 10개: 번역 함수(가짜 fetch — 실제 인터넷 안 씀)
npm test                        # 위 열 개를 한 번에
```

노션 API는 가짜 `fetch`로 대체하므로 **실제 노션에는 아무것도 쓰지 않습니다**.

페이지 내용을 크게 고쳤다면:

```bash
python3 tools/build-notion-library-page.py     # library.json → work/notion-library-page.md
python3 tools/verify-notion-page.py            # 만든 페이지 ↔ library.json 대조(216개 + 문장 100 + 단어 60)
```

---

## 9. 문제 해결

| 증상 | 원인 / 해결 |
| --- | --- |
| 라이브러리에 '노션 연동' 표시가 없고 자료가 예전 그대로 | 함수가 없거나(드래그 배포) 노션을 못 읽음 → `/.netlify/functions/library?ping=1` 확인 |
| `fallback.code: "notion_auth"` | 토큰 오타 또는 **자료 페이지**를 Integration에 연결하지 않음 → 페이지 `⋯` → Connections |
| `fallback.code: "notion_not_found"` | `NOTION_LIBRARY_ID` 오류 또는 페이지 미연결 |
| `fallback.code: "notion_empty"` | 표의 머리글에 `제목`·`유형`·`언어`가 없거나 표가 지워짐 |
| 노션을 고쳤는데 앱이 그대로 | 최대 5분 캐시 → `?refresh=1` 로 확인 |
| `401 notion_auth` (기록) | `NOTION_TOKEN` 오타 또는 Integration 권한 부족 → 토큰 재발급 후 재배포 |
| `404 notion_not_found` (기록) | 기록 DB를 Integration에 연결하지 않음 → DB `⋯` → Connections |
| 저장은 되는데 언어·활동이 빔 | select 옵션 자동 추가 권한 없음 → 노션 컬럼에 옵션을 직접 추가 |
| 화면에 '데모' 표시 | 환경변수 없이 배포됨(또는 함수 경로 404) → `?ping=1`로 확인 |
| 바코드 카메라가 안 열림 | https에서만 동작(iOS는 설정 > Safari > 카메라 허용). 안 되면 '사진으로 고르기'나 직접 입력 |
| ISBN 조회 실패 | Open Library·Google Books 응답 없음 → 제목으로 검색하거나 난이도를 직접 입력 |
| 중국어 사진에서 글자가 엉뚱하게 읽힘 | 사진이 흐리거나 기울면 그렇습니다. 밝은 곳에서 책을 펴고 글자가 크게 나오게 다시 찍거나, 읽어 온 글자를 등록 전에 고쳐 주세요 |
| 첫 사진 읽기가 오래 걸림(20MB) | OCR 학습데이터를 한 번만 받습니다. 와이파이에서 한 번 받으면 다음부터는 바로 읽어요. 두 번째부터는 기기 캐시를 씁니다 |
| '뜻을 불러오지 못했어요' | 번역 함수 통신 실패입니다. `curl -s ".../.netlify/functions/zh-translate?ping=1"` 확인. 병음·단어 뜻은 그대로 보입니다 |
| 만든 책이 다른 기기에 없음 | 저장은 기기별입니다. 책을 열고 **공유**(링크) 또는 **파일로 내보내기**로 옮겨 주세요 |
| 화면 아래에 'Powered by Netlify' 검은 배지가 떠 있음 | Netlify **무료 플랜**이 페이지에 넣는 배지입니다. 휴대폰에서는 이 배지가 하단 탭바를 덮지 않도록 앱이 **탭바를 배지 위로 살짝 올려** 표시합니다(`body.has-nl-badge`). 배지가 없어지면 원래 위치로 돌아갑니다. 배지를 없애려면 Netlify 사이트 설정에서 배지 표시를 끄면 되지만(플랜 조건 확인 필요), 끄지 않아도 앱은 그대로 동작합니다 |
| 홈 화면에 추가했는데 사파리로 열림 | 매니페스트 MIME 타입 오류(`application/octet-stream`) → `curl -sI .../manifest.webmanifest` 로 `application/manifest+json` 확인, `/sw.js` 200 확인 |
| **갤럭시 탭·삼성 인터넷에서 화면이 탁한 갈색/회색으로 보임** | 삼성 인터넷의 **강제 다크 모드**가 색을 반전시킨 것입니다(웹 페이지 쪽에서 막을 수 없습니다). 삼성 인터넷 → 설정 → **웹페이지 보기 및 스크롤 방식** → **어두운 화면 모드** → **`웹 콘텐츠에 어두운 화면 모드 강제 적용` 해제**. 또는 크롬으로 열면 그대로 나옵니다(앱은 `color-scheme: light only` 로 밝은 테마를 고정해 두었습니다) |

### 태블릿(가로) 화면

768px 이상에서는 레이아웃이 따로 잡혀 있습니다(`public/css/styles.css` 맨 아래 `@media (min-width: 768px)`).
하단 고정 탭바 대신 **헤더 아래 필(pill) 탭**이 되고, 헤더와 탭이 한 덩어리로 위에 붙어 있습니다.
컨테이너는 1040px, 오늘의 추천·말하기 카드·언어별 코스는 2열, 라이브러리는 2열,
독서 기록은 **왼쪽 폼 + 오른쪽 이번 달/최근 기록** 2단입니다. 휴대폰(<768px)은 기존 레이아웃 그대로입니다.

### 아이폰 홈 화면에 추가

Safari로 사이트 열기 → 공유 → **홈 화면에 추가** → 앱처럼 전체 화면으로 열립니다(이름: 다국어 놀이터).

앱(standalone)이 아니라 **사파리 브라우저로 열리면** 매니페스트가 제대로 전달되지 않은 것입니다.
`curl -sI https://candy-playground.netlify.app/manifest.webmanifest` 의 `content-type` 이
`application/manifest+json; charset=utf-8` 이어야 합니다. Netlify가 `.webmanifest` 를
`application/octet-stream` 으로 내려주면 `X-Content-Type-Options: nosniff` 때문에 iOS가 파일을 무시합니다 —
`netlify.toml` 의 `/manifest.webmanifest` 헤더 규칙이 이 타입을 고정하고 있고, `tests/pwa.test.js` 가 이를 검사합니다.
`/sw.js` 는 200으로 내려와야 하며(서비스 워커가 있어야 설치형 앱으로 인정), 등록 코드는 `public/js/app.js` 끝에 있습니다.

아이콘은 `public/icon-180.png`(캔디 그림)를 씁니다. iOS는 `apple-touch-icon`에 **불투명 PNG**만 쓰기 때문에 SVG로 두면 아이콘이 비어 보입니다.
그림을 바꾸려면 `tools/icon-source.png`(정사각형·크림색 배경)를 새 그림으로 바꾸고 `python3 tools/make-icons.py`를 실행하세요. PNG 3종과 SVG가 함께 다시 만들어집니다.
이미 홈 화면에 추가해 둔 경우, 아이콘은 추가할 때 복사되므로 **지우고 다시 추가**해야 새 아이콘이 보입니다.

---

## 10. 참고

- 난이도(AR·Lexile·ORT·YCT·CEFR)는 대표 판본 기준의 **대략치**입니다. 사려는 책의 ISBN으로
  [AR BookFinder](https://www.arbookfind.com)에서 한 번 더 확인하세요.
- 시중 도서의 본문·음원을 앱에 직접 넣지 않았습니다. 대신 **공개된 낭독 영상·무료 배포 사이트**로 연결합니다.
- 단계는 국제·공인 기준(ORT·AR·Lexile·CEFR·YCT·HSK·학년군)으로만 표시합니다. 공개된 대표 추천작을 기준으로 정리했고, 유료 회원 전용 자료는 쓰지 않았습니다.
