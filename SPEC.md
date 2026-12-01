# TrimFact (트림팩트) — 프로젝트 기획 및 기술 명세서

## 1. 서비스 개요
- **서비스명:** TrimFact (트림팩트)
- **한 줄 정의:** 뉴스 기사에서 자극적·감정적 수식어를 걷어내고(Trim), 매일 아침 객관적인 '사실(Fact)'만 건조하게 요약해 주는 자동 뉴스 브리핑 웹 서비스
- **핵심 가치:** 낚시성 헤드라인과 감정적 형용사·부사로 인한 정보 피로도를 줄이고, 핵심 사실 관계만 빠르게 파악할 수 있도록 돕는다.

## 2. 핵심 기능 명세 (MVP)
### F1. 자동 뉴스 수집 및 AI 팩트 정제 파이프라인
- **수집 대상:** 한국 주요 언론사 RSS 피드 (예: 연합뉴스, KBS, 한경, 매경 등 2~3개 매체)에서 최신 헤드라인 기사 5~10건 수집 (`제목`, `본문 요약`, `언론사명`, `원문 URL`)
- **자동 스케줄러:** 매일 오전 08:00 (KST) 자동 수집 및 팩트 요약 배치 실행
- **수동 실행 트리거 (테스트/시연용):** 화면 상단의 [지금 브리핑 생성] 버튼 클릭 시 즉시 수집 및 생성 파이프라인 실행
- **AI 팩트 정제 규칙 (LLM 프롬프트):**
  1. 원문 제목과 내용에서 감정적·주관적·선동적 수식어(형용사, 부사, 과장 표현)를 모두 제거한다.
  2. `factTitle`: 건조하고 객관적인 팩트 중심 헤드라인으로 재작성한다.
  3. `factSummary`: 6하원칙 기반의 순수 사실만 담은 3줄 불릿 요약을 생성한다.
  4. `removedWords`: 원문에서 제거한 자극적·감정적 단어/표현 목록을 추출한다.

### F2. 일자별 팩트 브리핑 대시보드 (메인 UI)
- **날짜 선택:** 상단 날짜 필터를 통해 오늘 및 과거 날짜의 브리핑 조회 (기본값: 가장 최신 브리핑 날짜)
- **브리핑 카드 리스트:**
  - 언론사 뱃지 & **팩트 헤드라인 (`factTitle`)**
  - **건조한 팩트 3줄 요약 (`factSummary`)**
  - **제거된 자극적 표현 태그 (`removedWords`)**: 예) `#충격` `#초비상` `#폭락`
  - **원문 제목 비교 토글 (Before/After):** 클릭 시 원래의 자극적인 기사 제목(`originalTitle`)을 펼쳐서 비교할 수 있는 토글 UI
  - **원문 기사 보기 링크:** 새 탭에서 원본 뉴스 링크(`originalUrl`) 열기

## 3. 기술 스택
- **Framework:** Next.js 14+ (App Router, TypeScript)
- **Styling:** Tailwind CSS + Lucide Icons
- **Database:** SQLite + Prisma ORM (로컬 개발용 `dev.db` — 추후 배포 시 MySQL/TiDB로 전환 가능하도록 Prisma 구조 유지)
- **RSS Parser:** `rss-parser`
- **LLM API:** Gemini API (`@google/generative-ai`, 모델: `gemini-2.5-flash`) 또는 OpenAI API (`gpt-4o-mini`) — `.env` 환경변수 기반 연동
- **Scheduler:** `node-cron` (매일 08:00 KST 실행)

## 4. Prisma 스키마 (`prisma/schema.prisma`)
```prisma
model BriefingArticle {
  id            Int      @id @default(autoincrement())
  briefingDate  String   // YYYY-MM-DD 형식
  pressName     String   // 언론사명
  originalTitle String   // 원문 기사 제목
  factTitle     String   // 감정 제거된 팩트 헤드라인
  factSummary   String   // 3줄 요약 (JSON 문자열 배열)
  removedWords  String   // 제거된 자극적 표현 (JSON 문자열 배열)
  originalUrl   String   @unique // 중복 수집 방지
  createdAt     DateTime @default(now())
}