# 정보 문제 풀이

학생 답에 따라 다음 문제가 바뀌는 중학교 정보 수업용 웹앱. 여러 학급을 함께 관리.
[class-quiz-starter](https://github.com/i20091119-ai/class-quiz-starter)를 고쳐 만듦.
GitHub(코드) + Cloudflare Workers(화면·서버) + D1(기록).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gloria-2011s/class-quiz)

## 세우기

1. GitHub·Cloudflare 가입
2. 위 **Deploy to Cloudflare** 버튼
3. Git account → 처음이면 New GitHub connection → Authorize → Install & Authorize
   - 연결 뒤 'No Git repositories found' 화면이 나오면: 이 README로 돌아와 배포 버튼 한 번 더 → Git account 목록에서 내 계정 선택
   - Create private Git repository 체크 권장
4. Project name `class-quiz` · D1 database `Create new` 그대로 → **Deploy**
5. 주소 받기 (`https://class-quiz.○○○.workers.dev`)

## 쓰기

1. `주소/teacher` → 처음 한 번 **교사 암호 정하기** (배포 직후 바로. 먼저 정한 사람이 교사)
2. [학급·학생] → 학급 만들기 (예: 2학년 1반부터 11반까지) → 반별 끝 번호 고치기
3. [단원·문항 관리] → 문항 파일(.json) 올리기
4. 맨 위 '학급'에서 반을 고르고 차시 열기 ('전체 학급'이면 그 학년 모든 반에 한꺼번에)
5. 학생: `주소` → 학년·반·번호 + 숫자 4자리

이미 쓰던 앱을 이 판으로 바꾼 경우: [설정] › [표 만들기]를 한 번 누른 뒤 학급 만들기. 예전 번호(1번~)로 쌓인 기록은 새 학급에 옮겨지지 않음.

교사 암호를 잊으면: Cloudflare › Workers › class-quiz › Settings › Variables and Secrets › Runtime 에 `TEACHER_PASSWORD`(Secret) 추가 → 그 값이 교사 암호가 됨

## 내 단원 만들기

[단원·문항 관리] › AI 요청문 만들기 → 차시·유형 적기 → 요청문 복사 → AI(ChatGPT·Gemini 등)에 붙여 넣기 → 받은 JSON 을 `.json` 파일로 저장 → 올리기.
오류가 나면 오류 문구를 AI에게 그대로 붙여 넣고 고쳐 달라고 요청. 형식: `docs/item-format.md`

## 고칠 곳

| 무엇 | 파일 |
|---|---|
| 분기 규칙 (연속 정답 수, 최대 문항 수 등) | `src/engine.js` 맨 위 `RULES` |
| 화면 문구·색 | `public/` |
| 화면 그림 | `public/img/` |

GitHub에서 파일을 고쳐 저장(Commit)하면 Cloudflare가 자동으로 다시 배포.

## 개인정보

- 학생 이름 저장 안 함. 학년·반·번호와 비밀번호(암호화)만
- 정답은 D1 에만. 학생 화면으로 보내지 않음
- 내 문항 파일(.json)은 이 저장소에 올리지 않기 (공개 저장소면 정답이 보임)
- 교사 암호는 D1 에 해시로만 저장
