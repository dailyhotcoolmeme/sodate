# Android 팝업 하단 위치 수정

- 소스: `codex/moit-store-refresh`, `e4f8e8b`.
- 입력이 없는 약관·확인 팝업에서 키보드 회피 처리를 제거했다.
- 공통 BottomSheetFrame은 Android 키보드가 숨겨지면 height 회피를 해제한다. 열려 있는 키보드는 최초 마운트 때도 감지한다.
- 기존 전체 화면 Modal 및 시스템 내비게이션 영역 처리는 유지했다.

## 검증

- 전체 Jest 42 suites / 244 tests 통과. 테스트 mock 타입 보정 후 관련 2 suites / 26 tests 재통과 및 TypeScript 검사 통과.
- 실제 컴포넌트를 사용한 브라우저 모의 화면: 390×844 뷰포트에서 약관 확인창과 다크 신고창 하단 좌표가 844로 일치했다. 네이티브 기기 검증을 대체하지 않는다.
- production OTA 게시 완료. Android runtime `1.3.0-moit3`, iOS runtime `1.3.0-moit2`.
- 양 플랫폼 업데이트 endpoint HTTP 200, 게시 ID 일치, 원격 번들 SHA-256과 manifest 및 로컬 export 일치. 기존 폰트 자산과 관련 기능 코드도 확인했다.
- Android update: `01a28179-803c-72f9-a09e-5e736ebf92b8`.
- iOS update: `01a28179-803c-7c9e-b355-535c823c31ef`.
- 실기기 팝업 화면은 조작하지 않았으므로 실제 기기 적용은 미확인이다. 스토어 빌드/심사 상태는 변경하지 않았다.
- 생성한 Chrome 미리보기 탭을 닫았고 임시 HTTP 서버를 종료했다.

로컬 실행 산출물: `/Users/ourmine/dev/sodate-builds/2026-12-17-popup-bottom/`.
