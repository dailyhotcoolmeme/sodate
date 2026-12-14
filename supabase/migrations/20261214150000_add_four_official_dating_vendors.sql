-- 2026-12-14 오너 승인: 공식 4개 업체와 확인된 기존 어휘의 해시태그 유형.
-- 새 테이블/권한 확대 없음. 재실행 시 관리자 편집값을 덮어쓰지 않는다.
insert into public.companies (slug,name,base_url,crawl_url,crawl_type,regions,crawl_enabled,app_visible)
values
 ('mora','모라','https://www.morameeting.com/','https://www.morameeting.com/branch.php?service=rotation','static',
  array['종로','잠실','인천','수원','천안','대전','청주','전주','부산','대구','울산','창원'],true,true),
 ('thewoollim','어울림','https://www.thewoollim.com/','https://www.thewoollim.com/','static',array['분당'],true,true),
 ('seolrem-one','설렘한편','https://seolrem1.com/','https://seolrem1.com/recruit','dynamic',array['광주','대전','대구'],true,true),
 ('rotationmeeting','너를 만나러 가는 길','https://rotationmeeting.com/','https://rotationmeeting.com/sitemap.xml','static',
  array['서울','경기','인천','대전','광주','대구','부산','울산','강원','충남','충북','전남','전북','경남','경북','제주'],true,true)
on conflict (slug) do nothing;

with definitions(slug,name,keywords,tags,is_default,sort_order) as (
 values
 ('mora','로테이션 커피 소개팅',array['[모라]'],array['#커피','#커피미팅'],true,0),
 ('thewoollim','6:6 소개팅',array['6:6'],array['#성비1:1','#6:6','#1:1','#신원검증','#신청현황확인','#신청자명단'],false,0),
 ('thewoollim','8:8 소개팅',array['8:8'],array['#성비1:1','#8:8','#1:1','#신원검증','#신청현황확인','#신청자명단'],true,1),
 ('thewoollim','10:10 소개팅',array['10:10'],array['#성비1:1','#10:10','#1:1','#신원검증','#신청현황확인','#신청자명단'],false,2),
 ('seolrem-one','직장인 부스 소개팅',array['한편'],array['#파티션','#공간분리','#직장인','#직장검증','#신원검증','#성비1:1','#신청현황확인','#신청자명단'],true,0),
 ('seolrem-one','비흡연자 특집',array['비흡연'],array['#비흡연','#파티션','#공간분리','#직장인','#직장검증','#신원검증','#성비1:1','#신청현황확인','#신청자명단'],false,1),
 ('seolrem-one','프리미엄 기수',array['프리미엄'],array['#프리미엄','#파티션','#공간분리','#직장인','#직장검증','#신원검증','#성비1:1','#신청현황확인','#신청자명단'],false,2),
 ('rotationmeeting','미혼 로테이션 소개팅',array['너를'],array['#1:1','#신원검증','#직장검증','#신청현황확인','#신청자명단'],true,0),
 ('rotationmeeting','돌싱 로테이션 소개팅',array['[돌싱]'],array['#돌싱','#1:1','#신원검증','#직장검증','#신청현황확인','#신청자명단'],false,1)
)
insert into public.company_image_types (company_id,name,match_keywords,hashtags,is_default,sort_order)
select c.id,d.name,d.keywords,d.tags,d.is_default,d.sort_order
from definitions d join public.companies c on c.slug=d.slug
where not exists (select 1 from public.company_image_types t where t.company_id=c.id and t.name=d.name);
