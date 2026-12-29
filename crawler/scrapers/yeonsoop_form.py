"""연숲 공식 인스타그램에 연결된 공개 신청서. 신청 입력·제출 없이 표시 내용만 읽는다."""
import re
from collections import Counter
from datetime import datetime

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout

from models.event import EventModel
from refresh_soldout import save_confirmed_patch
from utils.diff import changed_fields
from scrapers.yeonsoop import PROFILE_IMAGE, YeonsoopScraper
from utils.date_filter import KST, is_within_one_month

FORM = ('https://script.google.com/macros/s/'
        'AKfycbzcvwMROFVMekPiA7HfiLFgoeNd12M0Mx_J1ImgEXFgHz9N6C2WrOgjKl9IWok_O902XA/exec')


class VenueConflict(ValueError):
    """목록과 상세에서 서로 다른 지점이 명시된 경우."""


def session(key, text, *, completed=False):
    if not re.fullmatch(r'\d{6}(?:-[1-9]\d*)?', key):
        raise ValueError('회차 번호 누락')
    place = '' if completed else r' / (?:([가-힣]{2,8}역) 인근|(홍대))'
    m = re.fullmatch(r'(\d{1,2})\.(\d{1,2})\(([월화수목금토일])\) (\d{1,2}:[0-5]\d[AP]M)' + place, text)
    if not m:
        raise ValueError('일시·지점 미확인')
    dt = datetime.strptime(key[:6]+' '+m[4], '%y%m%d %I:%M%p').replace(tzinfo=KST)
    if (dt.month,dt.day,'월화수목금토일'[dt.weekday()]) != (int(m[1]),int(m[2]),m[3]):
        raise ValueError('신청서 날짜 불일치')
    return dt, None if completed else (m[5] or m[6])


def read_fee(body, label, sex, age):
    lines = [v.strip() for v in body.splitlines() if v.strip()]
    if lines[1:3] != [label,'참여 연령 '+age] or '참가 신청서' not in lines:
        raise ValueError('회차 또는 연령 불일치')
    if lines[lines.index('성별')+1] != sex+'성' or not any('연령은 가이드라인' in v for v in lines):
        raise ValueError('성별·연령 기준 불일치')
    place = label.split(' / ')[1].removesuffix(' 인근')
    if '장소' in lines:
        venue = lines[lines.index('장소')+1]
        if not venue.startswith((place+' ',place+'역 ')):
            if place=='홍대' and venue.startswith('언주역 '):
                raise VenueConflict
            raise ValueError('목록과 신청서 장소 불일치')
    elif place == '홍대':
        raise ValueError('홍대 상세 장소 미확인')
    pos = lines.index('참가비')+1
    price = re.fullmatch(r'([1-9]\d{0,2},\d{3})원(?:→([1-9]\d{0,2},\d{3})원)?',lines[pos])
    if not price:
        raise ValueError('금액 미확인')
    detail = {'regular':int(price[1].replace(',',''))}
    if price[2]:
        if not lines[pos+1].startswith('선신청자 할인'):
            raise ValueError('할인 기준 미확인')
        detail['earlybird'] = int(price[2].replace(',',''))
        if not 0 < detail['earlybird'] < detail['regular']:
            raise ValueError('할인 금액 불일치')
    return detail


def age_info(text, year):
    if text.replace(' ','') == '20대회차':
        return {'남':text,'여':text}, dict(age_male='20대 (가이드라인)',age_female='20대 (가이드라인)',
                                           age_range_min=20,age_range_max=29)
    if not re.fullmatch(r'[남여]성 \d\d~\d\d [남여]성 \d\d~\d\d',text):
        raise ValueError('연령 미확인')
    ranges = dict(re.findall(r'([남여])성 (\d\d~\d\d)',text))
    if len(ranges)!=2:
        raise ValueError('성별 범위 중복')
    ages = YeonsoopScraper._caption_birth_ages(
        f"남성 {ranges['남']}년생, 여성 {ranges['여']}년생 (가이드라인)",year)
    if not ages:
        raise ValueError('출생연도 범위 불명')
    return {k:k+'성 '+v for k,v in ranges.items()}, ages


def open_sexes(parts):
    if len(parts) != 4:
        raise ValueError('모집 상태 미확인')
    labels = parts[2:]
    if any(sum(x in labels for x in (g+'성 모집 중', g+'성 마감')) != 1 for g in '남여'):
        raise ValueError('성별 모집 상태 불일치')
    active = [g for g in '남여' if g+'성 모집 중' in labels]
    if not active:
        raise ValueError('모집 버튼 없음')
    return active


def read_form():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            page = browser.new_page()
            response = page.goto(FORM,wait_until='domcontentloaded',timeout=35000)
            if not response or response.status!=200 or page.url!=FORM:
                raise ValueError('공식 신청서 응답 미확인')
            frame = page.frame_locator('#sandboxFrame').frame_locator('#userHtmlFrame')
            buttons = frame.locator('button[data-act=pickround]')
            buttons.first.wait_for(timeout=20000)
            if not frame.get_by_role('heading',name='연숲 로테이션 소개팅',exact=True).count():
                raise ValueError('연숲 신청서 제목 미확인')
            rows = buttons.evaluate_all('(els)=>els.map(e=>[e.dataset.id,e.innerText,e.disabled])')
            result = []
            for key, text, disabled in rows:
                parts = text.splitlines()
                item = dict(key=key,parts=parts,disabled=disabled,details={})
                result.append(item)
                if disabled:
                    continue
                try:
                    dt,_ = session(key,parts[0])
                    if not is_within_one_month(dt):
                        continue
                    active = open_sexes(parts)
                    for sex in active:
                        frame.locator(f'button[data-act=pickround][data-id="{key}"]').click(timeout=5000)
                        if len(active) == 1:
                            other = '여' if sex == '남' else '남'
                            closed = frame.locator(f'button[data-act=round][data-id="{key}"][data-g="{other}"]')
                            if closed.count()!=1 or not closed.is_disabled() or closed.inner_text().strip()!=other+'성 마감':
                                raise ValueError('마감 버튼 불일치')
                            item['confirmed_closed'] = other
                        frame.locator(f'button[data-act=round][data-id="{key}"][data-g="{sex}"]').click(timeout=5000)
                        frame.get_by_text('참가 신청서',exact=True).first.wait_for(timeout=5000)
                        # 이름·연락처 등 필드에는 접근하지 않는다. 첫 성별 표시까지만 대조한다.
                        raw=frame.locator('body').inner_text()
                        item['details'][sex]=raw.split('성명',1)[0]
                        frame.locator('button.back[data-act=home]').first.click(timeout=5000)
                except (ValueError,PlaywrightTimeout):
                    if not buttons.first.is_visible():
                        break
            current = buttons.evaluate_all('(els)=>els.map(e=>[e.dataset.id,e.innerText,e.disabled])')
            if current != rows:
                raise ValueError('판독 중 신청서 목록 변경')
            return rows,result
        finally:
            browser.close()


class YeonsoopFormScraper(YeonsoopScraper):
    INSERT_ONLY = True
    cleanup_skip_reason = '공식 신청서에서 사라진 회차도 삭제·마감하지 않음'

    def scrape(self):
        self.partial_reason = None
        if not self.supabase.table('companies').select('id').eq('id',self.get_company_id()).eq(
                'crawl_enabled',True).eq('app_visible',True).execute().data:
            raise RuntimeError('연숲 비공개 또는 수집 비활성')
        rows, details = read_form()
        self.existing = self._select_all(
            'id,company_id,event_type,event_date,source_url,verified,is_active,updated_at,location_region,'
            'age_male,age_female,price_male,price_female,price_detail,is_closed,is_partner_direct,seats_left_male,seats_left_female',company_id=self.get_company_id())
        return self.parse_schedule(rows,details,self.existing)

    def parse_schedule(self, rows, details, existing):
        self.partial_reason = None
        self.patches = {}
        counts = Counter(t.splitlines()[0] for _,t,_ in rows if t)
        keys = Counter(k for k,_,_ in rows)
        events, seen = [], set()
        conflicts = []
        missed = len(rows)-len(details)
        for item in details:
            key,parts = item['key'],item['parts']
            try:
                # 완료된 회차는 지점이 사라진다. 날짜·시각과 요일이 맞는 과거 건만 제외.
                if item['disabled'] and parts[1:2] == ['행사 완료'] and ' / ' not in parts[0]:
                    dt, _ = session(key, parts[0], completed=True)
                    if dt < datetime.now(KST):
                        continue
                    raise ValueError('미래 회차에 완료 표시')
                dt,place=session(key, parts[0])
                if not is_within_one_month(dt):
                    continue
                if counts[parts[0]]!=1 or keys[key]!=1:
                    raise ValueError('중복 회차')
                url=FORM+f'#evt={dt:%Y%m%d%H%M}-{place.removesuffix("역")}'
                matches=[r for r in existing if r['source_url']==url or
                         (datetime.fromisoformat(r['event_date'])==dt and r['event_type']=='dating')]
                if (key,'\n'.join(parts),item['disabled']) not in (tuple(row) for row in rows):
                    raise ValueError('신청서 원본 행 불일치')
                full = item['disabled']
                if full and (len(parts)!=3 or parts[1]!='마감'):
                    raise ValueError('회차 마감 미확인')
                active = [] if full else open_sexes(parts)
                by_sex,ages = age_info(parts[2] if full else parts[1],dt.year)
                if len(active)<2 and not matches:
                    raise ValueError('마감 회차 신규 등록 보류')
                if matches:
                    r=matches[0]
                    if (len(matches)!=1 or r['source_url']!=url or not r['is_active'] or
                        r['event_type']!='dating' or datetime.fromisoformat(r['event_date'])!=dt or
                        r['location_region']!=place or any(r[k]!=ages[k] for k in ('age_male','age_female'))):
                        raise ValueError('기존 회차 중복 또는 변경')
                fields = dict(is_closed=full)
                prices = {}
                if not full:
                    for sex,g in [('남','male'),('여','female')]:
                        if sex in active:
                            prices[g] = read_fee(item['details'][sex],parts[0],sex,by_sex[sex])
                            if matches and r.get('seats_left_'+g)==0:
                                fields['seats_left_'+g] = None
                        elif item.get('confirmed_closed')==sex:
                            fields['seats_left_'+g] = 0
                        else:
                            raise ValueError('성별 마감 미확인')
                    if len(active)==2:
                        fields.update(price_male=prices['male']['regular'],
                                      price_female=prices['female']['regular'],price_detail=prices)
                    else:
                        # 열린 성별의 금액만 갱신한다. 마감된 쪽의 할인 등은 원본 그대로 보존.
                        if not isinstance(r.get('price_detail'),dict):
                            raise ValueError('기존 성별 상세 확인 필요')
                        g,price = next(iter(prices.items()))
                        fields['price_'+g] = price['regular']
                        fields['price_detail'] = {**r['price_detail'], g:price}
                events.append(EventModel(external_id='yeonsoop-form-'+key,source_url=url,event_date=dt,
                    title=f'{place} 로테이션 소개팅',location_region=place,location_detail=parts[0].split(' / ')[1],
                    thumbnail_urls=[PROFILE_IMAGE],**fields,**ages))
                self.patches[url] = fields
                seen.add(url)
            except VenueConflict:
                conflicts.append(f'연숲 장소 불일치 보류 {dt:%m/%d %H:%M} 홍대/언주역')
            except (KeyError,ValueError,IndexError,TypeError):
                missed+=1
        unresolved=sum(r['is_active'] and not r['is_closed'] and r['source_url'] not in seen and
                       is_within_one_month(datetime.fromisoformat(r['event_date'])) for r in existing)
        if conflicts and not (missed or unresolved):
            self.partial_reason = '; '.join(conflicts)
        elif missed or unresolved:
            missed += len(conflicts)
            self.partial_reason=f'연숲 공식 신청서 {len(events)}건 확인, 판독 보류 {missed}건, 기존 미확인 {unresolved}건'
        return events

    def save_events(self, events):
        old={r['source_url']:r for r in self.existing}
        fresh=[e for e in events if e.source_url not in old]
        result=super().save_events(fresh) if fresh else dict(new=0,updated=0,failed=0,deleted=0)
        for event in events:
            row=old.get(event.source_url)
            if not row:
                continue
            if row['verified'] is False and row.get('is_partner_direct') is False:
                patch = changed_fields(row, self.patches[event.source_url])
                if patch:
                    save_confirmed_patch(self.supabase, row, patch)
                # BaseScraper와 동일하게 기존 회차 대조 완료를 집계한다. 동일 값은 쓰지 않는다.
                result['updated'] += 1
        return result
