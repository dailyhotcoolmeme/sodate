# 점점 홈·커뮤니티 배너 (2026-12-17)

- 오너 승인: 홈은 점점 2안(인연 추천), 커뮤니티는 기존 툴스히어와 점점 1안(사주 궁합)을 왼쪽으로 자동 전환한다.
- 손금 프로젝트 에이전트가 제작한 1110×276 원본 PNG 두 장을 그대로 R2에 업로드했다. 공개 파일을 다시 다운로드해 원본 SHA-256 일치를 확인했다.
- 기존 관리자 `banners` 저장 경로에 새 행 두 개를 추가했다. 만료된 홈 업체 배너와 툴스히어 원본 행은 변경하지 않았다. 메뉴별 활성 설정도 기존대로 유지했다.
- 앱과 같은 anon 공개 API에서 홈 한 장, 커뮤니티 두 장을 확인했다. 주소와 순서는 `public-banners.json` 참조.
- 홈: https://dotdot.today/
- 커뮤니티 점점: https://dotdot.today/
- 커뮤니티 툴스히어: https://toolshere.app/ko

## 자동 전환

- 기존 5초 간격을 유지한다. 마지막 장 다음에 첫 장 복사본을 두고, 도착 시 같은 그림의 첫 장으로 애니메이션 없이 돌아가 전환 방향을 왼쪽으로 유지한다.
- 한 장일 때 자동 전환 없음, 화면을 벗어나면 정지, 수동 스와이프 중 정지 및 간격 재시작, 링크와 중복 노출 계측을 테스트했다.
- 전체 Jest 43 suites / 249 tests 통과, TypeScript 검사 통과.
- 실제 BannerCarousel과 공개 배너 자료를 사용한 브라우저 확인 화면: 390px 폭, 358×89px 배너. 이미지 로드, 첫 장과 다음 장의 scrollLeft 0→358을 확인했다. 실기기 확인은 하지 않았다.
- 임시 미리보기 탭을 닫고 뷰포트 설정을 복원했으며 로컬 서버도 종료했다.

로컬 원본·검수 산출물: `/Users/ourmine/dev/sodate-builds/2026-12-17-home-banner/`.

## OTA 게시·배포 파일 확인

- 소스 커밋: `30f26b4`, `codex/moit-store-refresh`에 SSH push 완료.
- production OTA 게시 완료. 양 플랫폼 endpoint HTTP 200, 게시된 ID·원격 번들 해시·로컬 export 일치 및 carousel 코드 포함 확인.
- android: runtime `1.3.0-moit3`, update `01a281c4-5fac-799e-aa77-0407cc9f1669`.
- ios: runtime `1.3.0-moit2`, update `01a281c4-5fac-7ee3-bf91-29aeade80776`.

- 오너 후속 지시로 점점 두 배너의 연결을 모두 사이트 홈 `https://dotdot.today/`으로 변경했고 앱 공개 API 재조회로 확인했다. 이미지·순서·자동 전환은 유지한다.

## 홈 연결 변경 후 오너 요청 OTA 재게시

- 두 점점 배너가 공개 API에서도 사이트 홈으로 연결되는 것을 다시 확인했다.
- 새 production OTA 게시 및 Android/iOS manifest·원격 번들 SHA-256·로컬 export 일치 확인 완료.
- android: `01a281cb-8ba5-7f5e-b6df-05ad68974df4`.
- ios: `01a281cb-8ba5-7647-ae82-845b0e4e84d9`.
