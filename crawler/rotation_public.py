"""너만길 공식 상세의 당일 공개 본문만 대조. 목록에 없는 기존 회차는 유지한다."""
import argparse
import json
import re
from datetime import datetime
from pathlib import Path

from models.event import EventModel
from refresh_soldout import save_confirmed_patch
from scrapers.new_vendors import RotationMeetingScraper, _birth_ages
from utils.date_filter import KST
from utils.supplement_config import configure_supplement

BASE = RotationMeetingScraper.BASE
DETAIL = re.compile(re.escape(BASE) + r'schedule/[0-9]+')
LOGO = ('https://sodate-admin.pages.dev/media/' +
        RotationMeetingScraper.brand_thumbnail_key(BASE + 'storage/brand/og.png?v=20260519'))


def parse_page(lines, now):
    """일정 제목줄, 본문의 시간·지역, 라인업 연월일과 참여 상태를 독립적으로 확인한다."""
    header, badges, title, place, clock, lineup, action, status = lines
    if action != '### 참여하기' or status not in ('모집중','출발확정','마감임박','마감','취소'):
        raise ValueError('참여 상태 불명')
    prefix = clock + ' | 로테이션 소개팅 ('
    url = header.removeprefix(prefix).removesuffix(')')
    if header != prefix + url + ')' or not DETAIL.fullmatch(url):
        raise ValueError('공식 상세 제목 불일치')
    m = re.fullmatch(r'(\d{1,2})\.(\d{1,2})\(([월화수목금토일])\)\s*(\d{1,2}):(\d{2}) (.+)', clock)
    tag = re.fullmatch(r'\[(미혼|돌싱)\] \[([0-9]{2,4}~[0-9]{2,4}년생)\] '
                       r'(?:DATE|HOBBY|COLOR)(?: 현장 스케치 촬영(?: 없음)?)?', badges)
    if not m or not tag or not title.startswith('# ') or not title[2:].strip():
        raise ValueError('시각·연령·제목 미확인')
    full, region = lineup.split(' ', 1)
    date = datetime.strptime(full,'%Y-%m-%d').replace(hour=int(m[4]),minute=int(m[5]),tzinfo=KST)
    if (date.month, date.day, '월화수목금토일'[date.weekday()]) != (int(m[1]),int(m[2]),m[3]):
        raise ValueError('달력 불일치')
    if not (region == m[6] or region.endswith(' '+m[6])) or not re.fullmatch(r'\d+대\d+ '+re.escape(region)+' 로테이션 소개팅',place):
        raise ValueError('장소 불일치')
    amin, amax, _ = _birth_ages(tag[2],now.year)
    if not 19 <= amin <= amax <= 90:
        raise ValueError('연령 범위 확인 필요')
    marital = '[돌싱] ' if tag[1]=='돌싱' else ''
    return EventModel(external_id='rotationmeeting-'+url.rsplit('/',1)[1],
        title=f'[너를 만나러 가는 길] {marital}{title[2:].strip()}',event_date=date,
        location_region=m[6],location_detail=place,age_male=f'{amin}~{amax}',
        age_female=f'{amin}~{amax}',age_range_min=amin,age_range_max=amax,
        thumbnail_urls=[LOGO], source_url=url, format='1:1 로테이션',
        is_closed=status in ('마감','취소'))


def same_venue(before, after):
    if before == after:
        return True
    # 옛 수집에서 같은 지역명이 연달아 붙은 경우만 공식 장소 표기로 대조한다.
    duplicate = re.fullmatch(r'([1-9][0-9]?)대\1 (\S+) \2 (.+ 로테이션 소개팅)', before or '')
    if duplicate:
        before = f'{duplicate[1]}대{duplicate[1]} {duplicate[2]} {duplicate[3]}'
    # 지점이 그대로이고 양쪽의 명시적 동수 인원만 달라진 경우.
    pattern = re.compile(r'([1-9][0-9]?)대\1 (.+ 로테이션 소개팅)')
    old = pattern.fullmatch(before or '')
    new = pattern.fullmatch(after or '')
    return bool(old and new and old[2] == new[2])


_AGE_FIELDS = ('age_male', 'age_female', 'age_range_min', 'age_range_max')


def confirmed_patch(row, event, now):
    if not (row['is_active'] and row['verified'] is False and row['event_type']=='dating'
            and datetime.fromisoformat(row['event_date'])==event.event_date
            and same_venue(row['location_detail'], event.location_detail)
            and all(row[k]==getattr(event,k) for k in ('source_url','title','location_region'))):
        return None

    # 같은 출생연도 조건을 작년 숫자 나이로 저장한 회차만 연초에 보완한다.
    if row['age_male'] == event.age_male and row['age_female'] == event.age_female and all(
            row.get(k) == getattr(event, k) for k in _AGE_FIELDS):
        age_patch = {}
    else:
        lo, hi = event.age_range_min - 1, event.age_range_max - 1
        if now.month != 1 or (
            row.get('age_male'), row.get('age_female'),
            row.get('age_range_min'), row.get('age_range_max'),
        ) != (f'{lo}~{hi}', f'{lo}~{hi}', lo, hi):
            return None
        age_patch = {k: getattr(event, k) for k in _AGE_FIELDS}

    return {**age_patch, **{k: getattr(event, k) for k in ('is_closed', 'location_detail')
                           if row[k] != getattr(event, k)}}


class PublicSupplement(RotationMeetingScraper):
    INSERT_ONLY = True

    def load_current(self):
        self._reset()
        cid=self.get_company_id()
        if not self.supabase.table('companies').select('id').eq('id',cid).eq(
                'crawl_enabled',True).eq('app_visible',True).execute().data:
            raise RuntimeError('비활성 업체')
        return {r['source_url']:r for r in self._select_all(
            'id,company_id,source_url,title,location_region,location_detail,age_male,age_female,'
            'event_date,event_type,is_active,verified,updated_at,is_closed,age_range_min,age_range_max',company_id=cid)}

    def reconcile(self, rows, document, apply=False):
        if document['kst_date'] != self.now.date().isoformat():
            raise ValueError('당일 원문 필요')
        confirmed, conflicts, rejected = {}, set(), 0
        for page in document['pages']:
            try:
                event=parse_page(page,self.now)
            except (ValueError, TypeError, AttributeError):
                rejected+=1
                continue
            url=event.source_url
            if url in confirmed and confirmed[url]!=event:
                conflicts.add(url)
            if self._upcoming(event.event_date):
                confirmed[url]=event
        current={u for u,r in rows.items() if r['is_active'] and self._upcoming(datetime.fromisoformat(r['event_date']))}
        fresh, matched, patches=[],set(),[]
        for url,event in confirmed.items():
            if url in conflicts:
                continue
            row=rows.get(url)
            if not row:
                if not event.is_closed:
                    fresh.append(event)
            else:
                patch = confirmed_patch(row, event, self.now)
                if patch is not None:
                    matched.add(url)
                    if patch:
                        patches.append((row, patch))
        changes = added = 0
        if apply:
            for row,patch in patches:
                changes += save_confirmed_patch(self.supabase, row, patch)
            if fresh:
                tags = self._load_type_hashtags(self.company_id)
                if not all(self._type_hashtags_for(e.title,tags) for e in fresh):
                    raise RuntimeError('유형별 태그 미확인')
                self.cleanup_skip_reason='공식 공개 상세 보완'
                result=self.save_events(fresh)
                added=result['new']
                if result['failed'] or added!=len(fresh):
                    raise RuntimeError('신규 저장 미확인')
        return dict(total=len(current),matched=len(matched),unresolved=sorted(current-matched),
                    new_urls=[e.source_url for e in fresh],changes=[row['source_url'] for row,_ in patches],
                    rejected=rejected,conflicts=sorted(conflicts),inserted=added,updated=changes)


def main():
    p=argparse.ArgumentParser()
    p.add_argument('file',nargs='?',type=Path)
    p.add_argument('--apply',action='store_true')
    args=p.parse_args()
    configure_supplement()
    s=PublicSupplement()
    rows=s.load_current()
    if not args.file:
        print(json.dumps(sorted(u for u,r in rows.items() if DETAIL.fullmatch(u)
            and r['is_active'] and s._upcoming(datetime.fromisoformat(r['event_date'])))))
        return
    result=s.reconcile(rows,json.loads(args.file.read_text()),args.apply)
    if args.apply:
        count=result['matched']+result['inserted']
        s.log_result('partial' if count else 'failed',count,result['inserted'],result['updated'],
                     error=f"너만길 공식 공개 상세 보완 {count}건, 기존 미확인 {len(result['unresolved'])}건. 전체 목록 미확인")
    print(json.dumps(result,ensure_ascii=False))


if __name__=='__main__':
    main()
