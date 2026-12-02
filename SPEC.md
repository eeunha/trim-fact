# TrimFact (트림팩트) — 프로젝트 기획 및 기술 명세서

## 1. 서비스 개요
- **서비스명:** TrimFact (트림팩트)
- **한 줄 정의:** 뉴스 기사에서 자극적·감정적 수식어를 걷어내고(Trim), 매일 아침 객관적인 '사실(Fact)'만 건조하게 요약해 주는 자동 뉴스 브리핑 웹 서비스
- **핵심 가치:** 낚시성 헤드라인과 감정적 형용사·부사로 인한 정보 피로도를 줄이고, 핵심 사실 관계만 빠르게 파악할 수 있도록 돕는다.
- **핵심 원칙:** 원문에 없는 내용은 절대 넣지 않고, 원문에서 **줄이기만** 한다. 사실은 제거하지 않는다.

## 2. 핵심 기능 명세 (MVP)
### F1. 자동 뉴스 수집 및 AI 팩트 정제 파이프라인
- **수집 대상:** 한국 주요 언론사 RSS 피드(현재 동아일보, 경향신문, 국민일보, 뉴스타파, 뉴시스 5개 매체)에서 최신 기사를 수집한다. (`제목`, `본문 요약`, `언론사명`, `원문 URL`, `작성 시각`)
  - 한 번에 처리하는 기사 수는 기본 10건(환경변수 `MAX_ARTICLES`, 1~20)이며, 언론사당 2건씩 번갈아 선정한다.
  - 뉴스타파는 하루 1~2건만 올라오므로 최근 24시간 안에 쓴 기사만 사용하고, 2건에 못 미치면 모자란 만큼 미디어오늘 기사로 대신 채운다.
  - RSS 설명글은 기사 앞부분만 잘려 오는 경우가 많으므로, 끊긴 마지막 조각은 버리고 온전한 문장만 요약에 사용한다. 온전한 문장이 없으면 제목만으로 요약한다.
  - 같은 원문 URL(추적 파라미터 `utm_*` 제거 후 비교)은 중복 수집하지 않는다.
  - RSS 피드 하나나 기사 하나가 실패해도 전체 배치는 계속 진행한다.
- **자동 스케줄러:** 매일 아침 8시(KST) 전에 자동 수집 및 팩트 요약 배치를 완료한다.
  - 배포(Vercel): Vercel Cron이 06시대(KST)에 실행하고, 07시대에 한 번 더 실행하는 백업 Cron을 둔다. (Hobby 플랜은 실행 시각이 ±59분 오차라 정확한 시각은 보장되지 않는다.)
  - 하루 한 번 보장: 오늘 날짜 브리핑이 이미 있으면 자동 실행은 건너뛴다.
  - 상시 실행 서버(로컬 등): `node-cron`이 매일 07:00(KST)에 실행한다. (`BRIEFING_CRON`으로 변경 가능)
- **수동 실행 트리거 (테스트/시연용):** 화면 상단의 [지금 브리핑 생성] 버튼 클릭 시 즉시 수집 및 생성 파이프라인을 실행한다.
  - 관리자 비밀번호(`ADMIN_PASSWORD`)를 입력해야 실행된다.
  - 오늘 브리핑이 이미 있어도 실행하며, 중복이 아닌 새 기사만 추가한다. 새로 추가된 기사는 목록 맨 위에 `NEW`로 표시한다.
- **AI 팩트 정제 규칙 (LLM 프롬프트 + 코드 검증):**
  1. 제거 대상은 기자의 감정적·과장된 꾸밈말(1~3어절)과, 규모를 부풀리려고 덧붙인 비교·비유 구절뿐이다. 판단이 애매하면 지우지 않는다.
  2. 아래는 사실이므로 절대 지우거나 바꾸지 않는다: 숫자가 들어간 표현, 큰따옴표 안의 발언, 사건 자체를 뜻하는 말(사망·체포·혐의 등), 고유명사(한자 약칭 포함), 서술어, 추측·의문 표현. 문장부호도 원문 그대로 둔다.
  3. `factTitle`: 원문 제목에서 제거 대상만 덜어낸 헤드라인. 문장을 새로 쓰거나 단어를 바꾸거나 더하지 않는다.
  4. `factSummary`: 원문 내용에 있는 사실만으로 만든 1~3개 문장. 사실이 적으면 문장 수를 억지로 채우지 않는다.
  5. `removedWords`: 실제로 제목·내용에서 지운 자극적·감정적 표현 목록. 사실에 해당하는 말은 넣지 않는다.
  6. 말머리(`[속보]`, `(종합)`, `[단독]` 등)는 감정 표현이 아니라 분류 표시이므로 LLM에 보내기 전에 코드로 제거하며, `removedWords`에는 넣지 않는다.
  7. 코드 검증: 숫자·사건 표현·큰따옴표 발언의 누락, 원문에 없는 숫자의 추가, 제목에서 `removedWords` 외의 글자가 바뀐 경우를 검사한다. 위반하면 고칠 점을 알려 주고 1회 재요청하며, 그래도 위반하면 그 기사는 저장하지 않는다.
- LLM 응답은 반드시 유효한 JSON(`factTitle`, `factSummary`, `removedWords`)이어야 하며 Structured Output으로 받는다.

### F2. 일자별 팩트 브리핑 대시보드 (메인 UI)
- **날짜 선택:** 상단 날짜 필터를 통해 오늘 및 과거 날짜의 브리핑 조회 (기본값: 가장 최신 브리핑 날짜)
- **브리핑 카드 리스트:** 새로 생성된 기사가 위에 오도록 최신순으로 정렬한다.
  - 언론사 뱃지와 **기사 작성 시각** (예: `12월 1일 23:40`)
  - **팩트 헤드라인 (`factTitle`)**
  - **건조한 팩트 요약 (`factSummary`, 1~3줄)**
  - **제거된 자극적 표현 태그 (`removedWords`)**: 예) `#충격` `#초비상` `#폭락`
  - **원문 비교 (Before/After):** 제거된 표현이 있는 카드는 처음부터 펼쳐서 보여주며, 클릭으로 접을 수 있다.
    - 제목에서 지운 표현이 있으면 원문 제목(`originalTitle`)과 팩트 헤드라인을 나란히 보여준다.
    - 내용에서 지운 표현이 있으면 원문 내용(`originalSummary`)을 함께 보여준다. (원문 내용이 저장되지 않은 기사는 제목 비교만 표시)
  - 제거된 표현이 없는 카드는 비교 토글 대신 `✓ 원문 표현 그대로 요약`을 표시한다.
  - **원문 기사 보기 링크:** 새 탭에서 원본 뉴스 링크(`originalUrl`) 열기
- **맨 위로 버튼:** 화면을 일정 이상 내리면 우측 하단에 나타나, 클릭 시 맨 위로 부드럽게 이동한다.

## 3. 기술 스택
- **Framework:** Next.js 16 (App Router, TypeScript)
- **Styling:** Tailwind CSS + Lucide Icons
- **Database:** Prisma ORM 6 + MySQL 호환 DB (TiDB Serverless). 로컬 개발도 별도 TiDB 데이터베이스(`trimfact_dev`)를 사용한다. (초기에 계획한 SQLite는 배포 환경 통일을 위해 사용하지 않는다.)
- **RSS Parser:** `rss-parser`
- **LLM API:** Gemini API (`@google/genai`, 기본 모델: `gemini-3.5-flash-lite`, `GEMINI_MODEL`로 변경) 또는 OpenAI API (`gpt-4o-mini`) — `.env` 환경변수 기반 연동
  - 무료 티어 한도 안에서 기사 1건당 1회 호출하며, 최대 3건을 동시에 처리한다. (호출 방식 비교 실험: `docs/benchmark/llm-batching-report.md`)
- **Scheduler:** Vercel Cron(배포) / `node-cron`(상시 실행 서버)
- **배포:** Vercel (Tokyo `hnd1` 리전) + TiDB Serverless (ap-northeast-1)

## 4. Prisma 스키마 (`prisma/schema.prisma`)
```prisma
model BriefingArticle {
  id              Int       @id @default(autoincrement())
  briefingDate    String    @db.VarChar(10)  // YYYY-MM-DD 형식 (브리핑 생성일, KST)
  pressName       String    @db.VarChar(50)  // 언론사명
  originalTitle   String    @db.VarChar(500) // 원문 기사 제목
  factTitle       String    @db.VarChar(500) // 감정 제거된 팩트 헤드라인
  factSummary     String    @db.Text         // 1~3줄 요약 (JSON 문자열 배열)
  removedWords    String    @db.Text         // 제거된 자극적 표현 (JSON 문자열 배열)
  originalUrl     String    @unique @db.VarChar(700) // 중복 수집 방지
  originalSummary String?   @db.Text         // 원문 내용(RSS 요약문) — 원문 비교용, 이전 기사는 없을 수 있음
  publishedAt     DateTime?                  // 원문 기사 작성 시각(RSS 제공) — 이전 기사는 없을 수 있음
  createdAt       DateTime  @default(now())

  @@index([briefingDate])
}
```
- MySQL의 기본 VARCHAR(191) 길이 제한을 넘을 수 있는 필드에는 `@db` 타입을 지정한다.
- `originalSummary`, `publishedAt`은 이미 저장된 기사에는 값이 없으므로 비어 있을 수 있게(`?`) 둔다.
