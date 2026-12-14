-- 공개 모집 원본 4곳. 기존 업체 설정과 적용 중인 이미지 유형을 덮어쓰지 않는다.
insert into public.companies (slug,name,base_url,crawl_url,crawl_type,regions,crawl_enabled,app_visible,detail_images_visible)
values
 ('dearmelo','디어멜로','https://event.roso.kr/amomeet','https://event.roso.kr/amomeet','dynamic',
  array['부산','창원','진주'],true,true,true),
 ('eumsalon','이음살롱','https://litt.ly/eumsalon','https://litt.ly/eumsalon','static',
  array['가산'],true,true,true),
 ('rndate','연애연구소 알앤디','https://www.rndate.kr/','https://m.onoffmix.com/event/otherEvent/355040','static',
  array['양재','역삼','신촌'],true,true,true),
 ('daehakrotation','대학로','https://daehakrotation.kr/','https://daehakrotation.kr/api/public/sessions','dynamic',
  array['강남','홍대'],true,true,true)
on conflict (slug) do nothing;

with definitions(id,slug,name,keywords,tags,images,is_default,sort_order) as (
 values
 ('ab6fcbbe-ca12-4ae2-a94e-7927183f7ba5','dearmelo','소규모 로테이션',array['[디어멜로]'],
  array['#소규모','#프리미엄','#신원검증','#음료','#신청현황확인'],
  array['https://sodate-admin.pages.dev/media/detail/993a4447-6b2a-4dee-8caa-aa0f31eba3a6.jpg'],true,0),
 ('70a2f43f-986e-46cb-a8b0-bb77dd15cc7f','dearmelo','돌싱 하이엔드',array['돌싱 하이엔드'],
  array['#돌싱','#소규모','#프리미엄','#신원검증','#음료','#신청현황확인'],
  array['https://sodate-admin.pages.dev/media/detail/dearmelo/70a2f43f-986e-46cb-a8b0-bb77dd15cc7f/fc3b3a40-d9e9-454d-a49b-37e6afe982b2.jpg'],false,1),
 ('19017653-480a-47b2-9f3e-009017fecb1f','eumsalon','가산 크리스천 소개팅',array['[이음살롱]'],
  array['#크리스천','#신청현황확인'],
  array['https://sodate-admin.pages.dev/media/detail/eumsalon/19017653-480a-47b2-9f3e-009017fecb1f/39f8989b-4ae9-43be-878c-4888232a3682.jpg'],true,0),
 ('7b2f44b6-58d7-4e60-8816-d9146c893442','rndate','대학원생·석박사 소개팅',array['[연애연구소 알앤디]'],
  array['#1:1','#소규모','#검증모임'],
  array['https://sodate-admin.pages.dev/media/detail/rndate/7b2f44b6-58d7-4e60-8816-d9146c893442/825c9f9c-8edc-40cc-bc5f-d009263d2640.jpg'],true,0),
 ('34239680-5740-4707-a81a-d2646cf68ae6','daehakrotation','강남 베이직',array['강남 대학생 로테이션 소개팅 · 베이직'],
  array['#대학생','#1:1','#쪽지','#신원검증','#음료','#신청현황확인'],
  array['https://sodate-admin.pages.dev/media/detail/daehakrotation/34239680-5740-4707-a81a-d2646cf68ae6/a0aba1b1-84cb-4e6d-9774-11a9a9f46259.jpg'],true,0),
 ('3e3b95c5-5bb7-4557-ba7a-1add35a4ef99','daehakrotation','강남 프리미엄',array['강남 대학생 로테이션 소개팅 · 프리미엄'],
  array['#대학생','#프리미엄','#1:1','#쪽지','#신원검증','#음료','#신청현황확인'],
  array['https://sodate-admin.pages.dev/media/detail/daehakrotation/3e3b95c5-5bb7-4557-ba7a-1add35a4ef99/9a3c9ef8-f356-449b-b646-28232bc78c85.jpg'],false,1),
 ('cec72a0d-ec79-4698-8981-caa0e684fce8','daehakrotation','홍대 베이직',array['홍대 대학생 로테이션 소개팅 · 베이직'],
  array['#대학생','#1:1','#쪽지','#신원검증','#음료','#신청현황확인'],
  array['https://sodate-admin.pages.dev/media/detail/daehakrotation/cec72a0d-ec79-4698-8981-caa0e684fce8/5ded7b1e-938e-41b2-b60e-a88d341b2978.jpg'],false,2),
 ('4dc621e1-bbe2-4734-aec3-9fe00e45689e','daehakrotation','홍대 프리미엄',array['홍대 대학생 로테이션 소개팅 · 프리미엄'],
  array['#대학생','#프리미엄','#1:1','#쪽지','#신원검증','#음료','#신청현황확인'],
  array['https://sodate-admin.pages.dev/media/detail/daehakrotation/4dc621e1-bbe2-4734-aec3-9fe00e45689e/f1ba0ca7-b2ce-4254-bce1-cea98a26c39a.jpg'],false,3)
)
insert into public.company_image_types (id,company_id,name,match_keywords,hashtags,images,is_default,sort_order)
select d.id::uuid,c.id,d.name,d.keywords,d.tags,d.images,d.is_default,d.sort_order
from definitions d join public.companies c on c.slug=d.slug
where not exists (select 1 from public.company_image_types t where t.company_id=c.id and t.name=d.name);
