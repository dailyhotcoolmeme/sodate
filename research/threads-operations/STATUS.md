# 소개팅모아 Threads 운영 상태

2026-12-13 한국시간 23시 회차는 로그인 확인이 되지 않아 중단했다. 공개 행동은 모두 0건이다.

- 럭셔리플랜 23시 실제 완료(14:25:39 UTC)와 명시적 Safari 조작 보류 응답을 읽고 전용 창을 선택했다.
- 전용 Safari 개인정보 보호 창 UUID `D76F5438-7FA6-4CFE-A196-0AF982012C2A`는 열려 있다. 기존 `/activity` 탭이 계속 로딩하여 같은 창 안 새 탭에서 정상 접속을 시도했으며 실제 Threads 로그인 페이지로 이동했다. 기존 탭의 세션 만료 원인까지 확정하지는 않았으며 현재 활성 계정을 확인하지 못했다.
- 필요한 사용자 조치: 이 전용 Safari 창에서 `@rotation_meeting_`로 다시 로그인한다. 자동완성·로그인·Instagram으로 계속하기를 누르지 않았다. 창·기존 탭을 닫거나 로그아웃·쿠키/토큰 조작은 하지 않았다.
- 23시 실제 결과: 좋아요 0건·답글 0건·리포스트 0건·팔로우 0명·알림 응대 0건. 미확인 게시물도 0건이다. 22시 마지막 미응답 알림 여부는 로그인 복구 후 확인해야 한다.
- 마지막 완료 회차는 22시: 좋아요 6건·답글 6건(알림4+피드2)·리포스트1건·선팔2명. 답글6건은 이미 본문과 고유주소를 확인했으므로 재게시하지 않는다. `heri9293181005`(426→427), `ssundrew3648`(91→92) 팔로잉 확인.
- 22시 답글: https://www.threads.com/@rotation_meeting_/post/Dg491vvkgJL , https://www.threads.com/@rotation_meeting_/post/Dg4-ObFkqfG , https://www.threads.com/@rotation_meeting_/post/Dg4_9fbkiQ3 , https://www.threads.com/@rotation_meeting_/post/Dg5Aj95Eh5Y , https://www.threads.com/@rotation_meeting_/post/Dg5BINbkoNk , https://www.threads.com/@rotation_meeting_/post/Dg5BfnCEug3 .
- CUA 종료 후 럭셔리플랜 담당에게 실제 Safari 반환과 로그인 확인 불가 상태를 통지했다. 기존 럭셔리플랜 일반 창 UUID `81FCF632-2677-495D-B5A9-037C51DE0318`과 계정은 변경하지 않았다.
- 정상 입력은 paste 후 정확본문을 확인한다. 빈값이면 게시하지 않고 AX `setValue`로 입력·재확인한다. paste는 60초 호출 제한을 둔다. 호출시간초과 뒤에는 먼저 실제 입력/게시상태를 읽고 재게시하지 않는다.
- 좌표 클릭이 다른 창을 앞으로 올린 전례가 있으므로 새 AX 인덱스와 전용 UUID·작성 계정을 확인한다. 이번23시도 좌표 클릭을 사용하지 않았다.
- 자동 예약 `소개팅모아 Threads 순차 운영` / `9e64f8af-ff2e-4dba-ba97-2685f3096bb5`는 유지한다. 매일08~23시 실제 Luxury 완료·조작보류 확인 뒤만 수행하며, 로그인 복구 전에는 공개행동을 하지 않는다. 밀린 회차 소급 실행 금지. 새 게시물 작성은 사용자가 맡는다.
- 활동은 `activity.jsonl`에 append-only 기록하며 Luxury 결과를 합산하지 않는다.

## 변경 이력

이전에는 같은 창의 계정명 메뉴 전환을 요청받았으나 검색·프로필 진입만으로는 전환되지 않음을 실제 확인했다. 이후 사용자 지시 “같은 창 말고 새로 띄워”에 따라 별도 창으로 변경했으며, 사용자가 로그인한 뒤 첫 회차까지 검증했다. 이전 로그인 대기·같은 창 전환 방식은 현재 규칙이 아니다.
