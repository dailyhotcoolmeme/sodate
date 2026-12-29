from unittest.mock import MagicMock

import pytest

from scrapers import yeonsoop_form as mod

LABEL='1.2(토) 12:30PM / 언주역 인근'


def fixture(monkeypatch):
    monkeypatch.setattr(mod,'is_within_one_month',lambda dt:True)
    s=mod.YeonsoopFormScraper.__new__(mod.YeonsoopFormScraper)
    s.supabase=MagicMock()
    parts=[LABEL,'20대회차','여성 모집 중','남성 모집 중']
    item=dict(key='270102',parts=parts,disabled=False,details={
        sex:f'회차 목록으로\n{LABEL}\n참여 연령 20대회차\n연령은 가이드라인입니다\n참가비\n53,000원→48,000원\n선신청자 할인\n참가 신청서\n성별\n{sex}성'
        for sex in ('남','여')})
    return s,[('270102','\n'.join(parts),False)],[item]


def test_official_round_and_exact_gender_prices(monkeypatch):
    s,rows,items=fixture(monkeypatch)
    e,=s.parse_schedule(rows,items,[])
    assert e.event_date.isoformat()=='2027-01-02T12:30:00+09:00'
    assert e.age_male=='20대 (가이드라인)' and e.price_female==53000
    assert e.price_detail['female']==dict(regular=53000,earlybird=48000)
    assert e.source_url.startswith(mod.FORM+'#evt=202701021230-')
    assert mod.session('270110-2','1.10(일) 4:00PM / 언주역 인근')[0].hour==16
    assert mod.age_info('여성 94~99 남성 91~97',2027)[1]['age_male']=='30~36세 (가이드라인)'


@pytest.mark.parametrize('error',['date','missing','fee','age','duplicate','disabled','sex'])
def test_partial_never_removes_or_closes(monkeypatch,error):
    s,rows,items=fixture(monkeypatch)
    e,=s.parse_schedule(rows,items,[])
    row=dict(e.model_dump(),event_date=e.event_date.isoformat(),verified=False,is_active=True)
    s.existing=[row]
    i=items[0]
    if error=='date': i['key']='270103'
    if error=='fee': i['details']['남']=i['details']['남'].replace('선신청자 할인','미확인')
    if error=='age': i['parts'][1]='남성 90~97'
    if error=='sex': i['details']['여']=i['details']['남']
    if error=='missing': del i['details']['여']
    if error=='duplicate': rows*=2;items*=2
    if error=='disabled': i['disabled']=True
    assert s.parse_schedule(rows,items,[row])==[]
    assert s.partial_reason and s.save_events([])['deleted']==0
    assert not s.supabase.table.called


def test_verified_and_other_sources_preserved(monkeypatch):
    s,rows,items=fixture(monkeypatch)
    e,=s.parse_schedule(rows,items,[])
    row=dict(e.model_dump(),event_date=e.event_date.isoformat(),verified=True,is_active=True)
    s.existing=[row]
    s.save_events(s.parse_schedule(rows,items,[row]))
    assert not s.supabase.table.called
    row['source_url']='https://www.instagram.com/p/other/'
    assert s.parse_schedule(rows,items,[row])==[]


@pytest.mark.parametrize('key, label, disabled, partial', [
    ('201227', '12.27(일) 12:30PM', True, False),
    ('201227', '12.27(월) 12:30PM', True, True),
    ('201227', '12.27(일) 12:30PM', False, True),
    ('601227', '12.27(월) 12:30PM', True, True),
])
def test_only_skip_matching_past_completed_sessions(monkeypatch, key, label, disabled, partial):
    s, rows, items = fixture(monkeypatch)
    rows.append((key, label, disabled))
    items.append(dict(key=key, parts=[label, '행사 완료', '28명 참가'], disabled=disabled))
    assert len(s.parse_schedule(rows, items, [])) == 1
    assert bool(s.partial_reason) == partial


def existing_round(monkeypatch):
    s,rows,items = fixture(monkeypatch)
    e, = s.parse_schedule(rows,items,[])
    row = dict(e.model_dump(),event_date=e.event_date.isoformat(),verified=False,
               is_partner_direct=False,is_active=True)
    s.existing = [row]
    save = MagicMock(return_value=1)
    monkeypatch.setattr(mod,'save_confirmed_patch',save)
    return s,row,items[0],save


def parse_one(s,item):
    return s.parse_schedule([[item['key'],'\n'.join(item['parts']),item['disabled']]], [item], s.existing)


@pytest.mark.parametrize('protected',[None,'verified','is_partner_direct'])
def test_only_explicit_closed_matching_round_changes(monkeypatch,protected):
    s,row,item,save = existing_round(monkeypatch)
    if protected:
        row[protected] = True
    item.update(parts=[LABEL,'마감','20대회차'],disabled=True,details={})
    events = parse_one(s,item)
    assert len(events)==1 and not s.partial_reason
    assert s.save_events(events)['deleted']==0
    if protected:
        save.assert_not_called()
    else:
        save.assert_called_once_with(s.supabase,row,{'is_closed':True})
        row['is_closed'] = True
        s.save_events(parse_one(s,item))
        assert save.call_count==1


@pytest.mark.parametrize('bad',['wrong_age','not_disabled','missing_label','changed_time','unknown','duplicate'])
def test_unproven_close_never_written(monkeypatch,bad):
    s,row,item,save = existing_round(monkeypatch)
    item.update(parts=[LABEL,'마감','20대회차'],disabled=True,details={})
    if bad=='wrong_age': item['parts'][2]='남성 90~95 여성 93~97'
    if bad=='not_disabled': item['disabled']=False
    if bad=='missing_label': item['parts'][1]='대기'
    if bad=='changed_time': row['event_date']='2027-01-02T13:30:00+09:00'
    if bad=='unknown': s.existing=[]
    if bad=='duplicate': s.existing.append(row.copy())
    assert parse_one(s,item)==[]
    assert s.partial_reason and not s.save_events([])['deleted']
    save.assert_not_called()


@pytest.mark.parametrize('sex,gender',[('여','female'),('남','male')])
def test_confirm_gender_with_second_button_and_keep_other_sex(monkeypatch,sex,gender):
    s,row,item,save = existing_round(monkeypatch)
    item['parts'][item['parts'].index(sex+'성 모집 중')]=sex+'성 마감'
    removed = item['details'].pop(sex)
    assert not parse_one(s,item) and s.partial_reason
    item['confirmed_closed']=sex
    events = parse_one(s,item)
    assert len(events)==1 and not events[0].is_closed
    s.save_events(events)
    key = 'seats_left_'+gender
    save.assert_called_once_with(s.supabase,row,{key:0})
    row[key]=0
    item['parts']=[LABEL,'20대회차','여성 모집 중','남성 모집 중']
    item['details'][sex]=removed
    s.save_events(parse_one(s,item))
    assert save.call_args.args[2]=={key:None}


def test_conflicting_hongdae_is_not_published(monkeypatch):
    s,rows,items=fixture(monkeypatch)
    item=items[0]
    s.existing=[]
    label=LABEL.replace('언주역 인근','홍대')
    item['parts'][0]=label
    for sex,body in item['details'].items():
        item['details'][sex]=body.replace(LABEL,label).replace('참가비','장소\n언주역 전체 대관\n참가비')
    assert not parse_one(s,item) and s.partial_reason
    for sex in item['details']:
        item['details'][sex]=item['details'][sex].replace('언주역','홍대')
    event,=parse_one(s,item)
    assert event.location_region==event.location_detail=='홍대'


def test_existing_unchanged_checked_without_write(monkeypatch):
    s,row,item,save = existing_round(monkeypatch)
    assert s.save_events(parse_one(s,item))['updated']==1
    save.assert_not_called()
