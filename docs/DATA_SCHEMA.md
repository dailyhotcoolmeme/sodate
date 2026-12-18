# 데이터 스키마 명세서 (DATA_SCHEMA.md)

## 1. Supabase 테이블 구조

### 1.1 `companies` — 소개팅 업체 정보

```sql
create table companies (
  id            uuid default gen_random_uuid() primary key,
  slug          text unique not null,           -- URL용 고유 식별자 (예: lovematching)
  name          text not null,                  -- 업체명 (예: 러브매칭)
  logo_url      text,                           -- 업체 로고 이미지 URL
  base_url      text not null,                  -- 업체 메인 URL
  crawl_url     text not null,                  -- 크롤링 대상 URL (일정 페이지)
  crawl_type    text not null,                  -- 'static' | 'dynamic' | 'api'
  regions       text[] default '{}',            -- 운영 지역 배열
  description   text,                           -- 업체 소개
  instagram_url text,                           -- 인스타그램 URL
  is_active     boolean default true,           -- 크롤링 활성화 여부
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);
```

**인덱스:**
```sql
create index companies_slug_idx on companies(slug);
create index companies_is_active_idx on companies(is_active);
```

---

### 1.2 `events` — 로테이션 소개팅 이벤트

```sql
create table events (
  id              uuid default gen_random_uuid() primary key,
  company_id      uuid references companies(id) on delete cascade not null,
  external_id     text,                         -- 업체 사이트 내 고유 ID (중복 방지용)
  title           text not null,                -- 이벤트 제목
  description     text,                         -- 상세 설명
  thumbnail_urls  text[] default '{}',          -- 썸네일 이미지 URL 배열 (최대 5개)
  event_date      timestamptz not null,         -- 이벤트 날짜/시간
  location_region text not null,                -- 지역 대분류 (예: 강남, 홍대, 수원)
  location_detail text,                         -- 상세 위치 (예: 강남구 역삼동)
  price_male      integer,                      -- 남성 참가비 (원)
  price_female    integer,                      -- 여성 참가비 (원)
  gender_ratio    text,                         -- 성비 (예: '6:6', '8:8', '10:10')
  capacity_male   integer,                      -- 남성 정원
  capacity_female integer,                      -- 여성 정원
  seats_left_male   integer,                    -- 남성 잔여석 (크롤링 가능 시)
  seats_left_female integer,                    -- 여성 잔여석 (크롤링 가능 시)
  theme           text[],                       -- 테마 태그 배열 (예: ['와인', '대화형'])
  age_range_min   integer,                      -- 참가 최소 나이
  age_range_max   integer,                      -- 참가 최대 나이
  format          text,                         -- 진행방식 (예: '1:1 로테이션', '2:2 로테이션')
  source_url      text not null,                -- 업체 신청 페이지 아웃링크 URL
  is_closed       boolean default false,        -- 마감 여부
  is_active       boolean default true,         -- 노출 여부
  crawled_at      timestamptz default now(),    -- 마지막 크롤링 시각
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);
```

**인덱스:**
```sql
create index events_company_id_idx on events(company_id);
create index events_event_date_idx on events(event_date);
create index events_location_region_idx on events(location_region);
create index events_is_active_closed_idx on events(is_active, is_closed);
create index events_external_id_company_idx on events(external_id, company_id); -- 중복 방지
```

**중복 방지 제약:**
```sql
create unique index events_unique_source_url on events(source_url);
```

---

### 1.3 `push_tokens` — 유저 푸시 토큰

```sql
create table push_tokens (
  id            uuid default gen_random_uuid() primary key,
  token         text unique not null,           -- Expo Push Token
  platform      text,                           -- 'ios' | 'android'
  created_at    timestamptz default now(),
  last_seen_at  timestamptz default now()
);
```

---

### 1.4 `alert_subscriptions` — 알림 구독 설정

```sql
create table alert_subscriptions (
  id              uuid default gen_random_uuid() primary key,
  push_token_id   uuid references push_tokens(id) on delete cascade not null,
  -- 필터 조건 (null = 전체)
  regions         text[],                       -- 관심 지역 (null이면 전국)
  max_price       integer,                      -- 최대 가격 필터
  themes          text[],                       -- 관심 테마
  company_ids     uuid[],                       -- 특정 업체 팔로우 (null이면 전체)
  notify_new      boolean default true,         -- 새 일정 알림
  notify_deadline boolean default true,         -- 마감 임박 알림 (D-1)
  is_active       boolean default true,
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);
```

**인덱스:**
```sql
create index alert_subs_token_idx on alert_subscriptions(push_token_id);
create index alert_subs_active_idx on alert_subscriptions(is_active);
```

---

### 1.5 `crawl_logs` — 크롤링 실행 로그

```sql
create table crawl_logs (
  id              uuid default gen_random_uuid() primary key,
  company_id      uuid references companies(id) on delete cascade not null,
  status          text not null,                -- 'success' | 'partial' | 'failed'
  events_found    integer default 0,            -- 발견된 이벤트 수
  events_new      integer default 0,            -- 신규 저장된 이벤트 수
  events_updated  integer default 0,            -- 업데이트된 이벤트 수
  error_message   text,                         -- 실패 시 에러 메시지
  duration_ms     integer,                      -- 실행 시간 (ms)
  executed_at     timestamptz default now()
);
```

---

## 2. Cloudflare Queue 구조

### 2.1 Queue 개요

pgmq 대신 **Cloudflare Queue**를 사용합니다.
크롤러(Python, GitHub Actions)가 Cloudflare Queue Producer API로 메시지를 적재하고,
Cloudflare Worker가 Consumer로서 메시지를 소비하여 Expo Push API를 호출합니다.

```
크롤러 (GitHub Actions)
    ↓ HTTP POST
Cloudflare Queue: push-notifications
    ↓ auto-trigger (batch)
Cloudflare Worker: push-worker
    ↓ HTTP POST
Expo Push API → 유저 폰 푸시
```

### 2.2 Queue 설정 (wrangler.toml)

```toml
name = "push-worker"
main = "src/index.ts"
compatibility_date = "2024-01-01"

[[queues.producers]]
queue = "push-notifications"
binding = "PUSH_QUEUE"

[[queues.consumers]]
queue = "push-notifications"
max_batch_size = 100
max_batch_timeout = 5
max_retries = 3
dead_letter_queue = "push-notifications-dlq"
```

### 2.3 메시지 포맷 (JSON)

```typescript
// 새 이벤트 알림 메시지
interface PushNotificationMessage {
  type: 'new_event' | 'deadline_reminder';
  event_id: string;           // events.id
  event_title: string;
  event_date: string;         // ISO 8601
  location_region: string;
  company_name: string;
  source_url: string;
  target_tokens: string[];    // Expo Push Token 배열
}
```

### 2.4 메시지 적재 예시 (Python 크롤러)

```python
import httpx

def enqueue_push_notification(payload: dict, cf_account_id: str, queue_id: str, api_token: str):
    url = f"https://api.cloudflare.com/client/v4/accounts/{cf_account_id}/queues/{queue_id}/messages"
    headers = {
        "Authorization": f"Bearer {api_token}",
        "Content-Type": "application/json",
    }
    body = {
        "messages": [
            {"body": payload, "content_type": "json"}
        ]
    }
    httpx.post(url, json=body, headers=headers)
```

### 2.5 Cloudflare Worker Consumer 예시

```typescript
// src/index.ts
export default {
  async queue(batch: MessageBatch<PushNotificationMessage>, env: Env): Promise<void> {
    const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'

    const notifications = batch.messages.flatMap((msg) =>
      msg.body.target_tokens.map((token) => ({
        to: token,
        title: msg.body.type === 'new_event'
          ? `🎉 새 소개팅 - ${msg.body.location_region}`
          : `⏰ 마감 임박 - ${msg.body.location_region}`,
        body: msg.body.event_title,
        data: { event_id: msg.body.event_id, source_url: msg.body.source_url },
        sound: 'default',
        badge: 1,
      }))
    )

    // 100개씩 배치 발송
    for (let i = 0; i < notifications.length; i += 100) {
      await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(notifications.slice(i, i + 100)),
      })
    }

    batch.ackAll()
  },
}
```

### 2.6 환경변수 (GitHub Actions Secrets 추가)

```bash
CF_ACCOUNT_ID=            # Cloudflare Account ID
CF_QUEUE_ID=              # push-notifications Queue ID
CF_API_TOKEN=             # Cloudflare API Token (Queue Write 권한)
```

---

## 3. RLS (Row Level Security) 정책

```sql
-- companies: 전체 공개 읽기, 수정 불가
alter table companies enable row level security;
create policy "companies_public_read"
  on companies for select using (true);

-- events: 활성화된 것만 공개 읽기
alter table events enable row level security;
create policy "events_public_read"
  on events for select using (is_active = true);

-- push_tokens: 본인 토큰만 관리 (서비스 롤로 처리)
alter table push_tokens enable row level security;
create policy "push_tokens_service_only"
  on push_tokens using (false); -- 앱은 service_role 경유

-- alert_subscriptions: 서비스 롤로만
alter table alert_subscriptions enable row level security;
create policy "alert_subs_service_only"
  on alert_subscriptions using (false);

-- crawl_logs: 읽기 전용 공개 (모니터링용)
alter table crawl_logs enable row level security;
create policy "crawl_logs_public_read"
  on crawl_logs for select using (true);
```

---

## 4. Supabase Edge Functions

### 4.1 `process-push-queue` — Queue 워커
- **트리거**: 매 5분마다 Supabase Cron
- **역할**: pgmq에서 메시지 꺼내기 → Expo Push API 발송
- **파일**: `supabase/functions/process-push-queue/index.ts`

### 4.2 `match-subscriptions` — 구독 매칭
- **트리거**: events 테이블 INSERT 이벤트 (DB Webhook)
- **역할**: 새 이벤트 조건에 맞는 구독자 찾기 → push_notifications Queue에 적재
- **파일**: `supabase/functions/match-subscriptions/index.ts`

---

## 5. 데이터 흐름 요약

```
[크롤러 실행]
    ↓
companies 테이블에서 active 업체 목록 조회
    ↓
각 업체 사이트 스크래핑
    ↓
events 테이블 upsert (source_url 기준 중복 방지)
    ↓ (신규 이벤트 INSERT 발생 시)
match-subscriptions Edge Function 트리거
    ↓
alert_subscriptions에서 조건 매칭 토큰 조회
    ↓
push_notifications Queue에 메시지 적재
    ↓ (5분마다)
process-push-queue Edge Function 실행
    ↓
Expo Push API 호출 → 유저 폰으로 푸시 발송
    ↓
crawl_logs에 실행 결과 기록
```

---

## 6. 지역 코드 표준화

```typescript
const REGIONS = [
  '강남', '역삼', '선릉', '삼성',  // 강남구
  '홍대', '신촌', '연남',           // 마포/서대문
  '을지로', '종로', '광화문',        // 도심
  '잠실', '건대', '성수',           // 동부
  '이태원', '한남',                  // 용산
  '수원', '판교', '분당',           // 경기 남부
  '인천',                           // 인천
  '대전',                           // 대전
  '기타'
] as const;
```

---

## 7. 테마 태그 표준화

```typescript
const THEMES = [
  '와인',      // 와인 소개팅
  '커피',      // 커피/카페 소개팅
  '에세이',    // 에세이 읽기/토론
  '전시',      // 미술관/전시회
  '사주',      // 사주 기반 매칭
  '보드게임',  // 보드게임
  '쿠킹',      // 요리 체험
  '일반',      // 기본 대화형
] as const;
```

## 2026-12-10 `community_daily_votes` — 소개팅 메인 일일 참여

- `owner_token text`, `participation_day date` 복합 기본키. 기기 시크릿 원문이 아닌 SHA-256 해시를 사용한다.
- `question_key text`, `option_id text`, `created_at timestamptz default now()`.
- RLS 활성화, public/anon/authenticated 권한 없음. service_role만 SELECT/INSERT/UPDATE/DELETE. 앱은 `board` 서버로만 접근한다.
- 신규 마이그레이션 `20261210100008_community_daily_votes.sql`. 동일 SQL에 기존 `board_posts(owner_token, created_at desc)`의 일반 글/비공지 부분 인덱스도 생성한다.
- 새 public 표라고 앱 전체에 권한을 열지 않는다. 자세한 참여/노출 기준은 `docs/PARTICIPATION_GATE.md` 참조.

## 2026-12-10 `community_participation` — 기기별 최초 글 등록 완료

- `owner_token text` 기본키(기기 시크릿 SHA-256), `first_post_id uuid not null`, `completed_at timestamptz default now()`.
- 최초 일반 글 등록 후 한 번만 기록하며 날짜/원글 삭제와 관계없이 유지한다. FK cascade가 없다.
- 기존 일반 글 이력을 반영하고 `board_post_records_participation` 트리거가 새 글과 동일한 트랜잭션으로 기록한다. 공지·home_message는 제외한다.
- RLS 활성화, public/anon/authenticated 권한 없음. service_role CRUD/기록 함수 실행만 허용한다. 공개 응답에는 완료 여부만 노출한다.
- 마이그레이션 `20261210110842_community_participation_once.sql`. 기존 `community_daily_votes`는 역사 자료로만 유지하고 소개팅 참여 투표는 제거했다.

## 연애운 조회 기록 (2026-12-11)

- 기존 `analytics_events`에 `event_type='fortune_view'`로 저장하며 새 테이블·공개 읽기 권한을 만들지 않는다.
- `properties`: `date`(운세 기준 한국 날짜), `score`, `title`, `description`, `action`, `tags`, `calculation_version`.
- `created_at`는 실제 계산 완료 시각, `device_id`/`session_id`/`platform`은 기존 이용 기록 식별 방식과 동일하다. 설치별 식별값이며 사람의 실명을 식별하는 값이 아니다.
- 실제 조회마다 `birthday`, `birthday_calendar`, `birthday_leap_month`, `age`(조회일 기준 만 나이), `gender`, `birth_region`(입력 없으면 null)를 기록한다. 음력 생년월일은 원래 입력값을 보관하며 나이는 양력 변환 후 계산한다.
- 2026-12-12 오너 지시로 임의 추가했던 연애운 기록 동의 UI·별도 동의 조건을 제거했다. 옛 로컬 동의값은 기록 조건으로 사용하지 않는다. 출생 시각·사주 원국·팔레트·프로필 캐릭터·닉네임은 전송하지 않는다.
- `fortuneStore.view()`의 계산 및 기기 저장 성공 후에만 기록한다. 저장 정보 복원, 팝업 열기, 카드 재표시만으로 과거 조회를 만들지 않는다.
- 앱 로컬 outbox에 전송 대기 기록을 보관하고 실행·포그라운드 전환·활성 상태 60초 주기로 재시도한다. 같은 UUID 재전송 시 중복키 응답을 수신 확인으로 처리한다. 서버 기록은 기존 개인정보 파기 작업이 12개월 후 제거한다.
- 관리자 분석 화면 ‘연애운 기록’에서 기간·기기별로 조회하고 30건씩 서버 페이지를 읽는다. 총 건수는 서버 exact count로 계산한다.
- 일반 앱의 공개 키는 INSERT만 RLS로 허용하며 읽기 결과는 빈 목록이다. 관리자는 HttpOnly 세션 검증 프록시를 거쳐서만 조회한다.

## 2026-12-18 연애운·참여 조건 종료

- 소개팅 피드는 연애운 조회·글 작성·심리 테스트 없이 모든 로딩된 일정과 다음 페이지를 노출한다.
- 앱의 연애운 입력·계산·공유·재조회·로컬 전송 큐 동기화와 마이페이지 출처 메뉴, 관리자 조회 탭을 제거했다. 심리 테스트는 시안만 존재했고 앱에 구현하지 않았다.
- 기존 analytics_events 기록과 community_participation 역사 자료는 삭제하지 않는다. 신규 공개 fortune_view 입력은 restrictive RLS 정책 analytics_reject_retired_fortune으로 차단한다. 일반 화면·광고·일정 분석 입력은 유지한다.
- 예전 커뮤니티 글의 운세 문맥을 읽고 편집하는 호환 코드는 과거 사용자 글 보존을 위해 유지한다. 새 운세 작성·기록 기능은 없다.
