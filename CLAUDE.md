# CLAUDE.md — TrimFact 프로젝트 작업 규칙

## ⚠️ 최우선 절대 규칙 (Strict Rule)
- **파일 보호:** 사용자가 명시적으로 수정하라고 지시하기 전까지는 `CLAUDE.md` 및 `SPEC.md` 파일을 **절대로 수정, 삭제, 덮어쓰기 하지 마라.**

## 1. 프로젝트 개요
- 서비스명: **TrimFact (트림팩트)**
- 목적: 한국 주요 언론사 RSS 헤드라인을 수집해 LLM으로 자극적·감정적 수식어를 제거하고, 건조한 객관적 팩트(Fact) 1~3줄 요약을 제공하는 아침 브리핑 웹 서비스
- 상세 기획 및 DB/API 명세는 루트의 `SPEC.md`를 항상 최우선으로 따른다.

## 2. 기술 스택 & 아키텍처
- Framework: Next.js (App Router, TypeScript)
- Styling: Tailwind CSS + Lucide Icons
- Database: Prisma ORM + MySQL 호환 DB (TiDB Serverless — 로컬은 `trimfact_dev`, 운영은 `trimfact` 사용)
- LLM: Gemini API (`@google/genai`, 기본 `gemini-3.5-flash-lite`) 또는 OpenAI API (`gpt-4o-mini`)

## 3. 코딩 및 작업 원칙 (필수 준수)
- **단순함 유지:** 로그인/회원가입 등 불필요한 기능을 임의로 추가하지 않는다.
- **에러 방어:** RSS 피드 요청 실패나 특정 기사 파싱 오류가 나도 전체 배치가 죽지 않고 다음 기사로 넘어가도록 `try-catch`를 철저히 적용한다.
- **프롬프트 출력 안정성:** LLM 응답은 반드시 유효한 JSON 형식(`factTitle`, `factSummary`, `removedWords`)으로 파싱되도록 Structured Output 또는 엄격한 JSON 파싱 로직을 사용한다.
- **작업 단위:** 한 번에 너무 많은 파일을 수정하지 말고, 기능 구현 후 빌드 에러(`npm run build` 또는 타입 체크)가 없는지 스스로 검증한다.
- **보안:** `.env` 파일은 절대 Git에 커밋되지 않도록 `.gitignore`에 포함되었는지 확인한다.

## 4. Git 작업 규칙
- 새로운 기능 개발이나 큰 수정 작업을 시작하기 전에는 반드시 `main`이 아닌 새 브랜치(예: `feat/기능명`, `fix/이슈명`)를 생성해서 작업한다.
- 커밋할 때는 한국어로 명확하게 커밋 메시지를 작성하며, `Co-Authored-By` 문구는 절대 붙이지 않는다.
- `git merge` 커밋 메시지는 별도 번역 없이 **Git 기본 영어 메시지(`Merge branch '...'`)**를 그대로 사용한다.