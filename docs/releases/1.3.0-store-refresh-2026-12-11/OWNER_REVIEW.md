# 소개팅모아 스토어 업로드 현황

2026-12-11. 양쪽 로컬 재빌드 완료. 심사 제출·출시·테스트 배포 없음.

| 스토어 | 실제 상태 |
|---|---|
| Apple | **업로드됨**. 1.3.0 빌드32 VALID. 심사 전 초안에 연결, 소개글·키워드·이미지15장 저장 완료. |
| Google Play | **초안 저장 미완료**. AAB27·문구·이미지를 API 편집에 업로드하고 검증했지만, 심사 보류 저장 요청이 거부됨. 자동 심사 재시도는 하지 않음. 브라우저 제어 실패로 화면 임시 저장도 미완료. |

- [Apple 앱 편집](https://appstoreconnect.apple.com/apps/6795389152/distribution/ios/version/inflight)
- [Google 프로덕션 초안](https://play.google.com/console/u/2/developers/8453186829963576154/app/4973229702839896174/tracks/4697944214699765784/releases/10/prepare)
- [App Store 준비 문구](app-store-ko.txt) / [Google Play 준비 문구](google-play-ko.txt)
- [업로드 검증 기록](store-upload-status.json)

원본 파일은 `/Users/ourmine/dev/sodate-builds/2026-12-11-store-upload/`에 보관. AAB 114,118,984 bytes(4개 ABI 포함), IPA 28,412,368 bytes. 타입 검사 및 테스트31개 모음·191개 통과.

Safari에 Apple 로그인 페이지는 열었으나 이후 화면 읽기·클릭 연결이 연속 timeoutReached로 실패했습니다. 양쪽 실제 편집 화면을 열었다고 확인하지 못했습니다. 저장된 자동 로그인 이용 지시를 유지하며 기존 비밀번호를 요청하지 않습니다.

오너가 문구와 키워드를 직접 수정할 예정입니다. 이후 콘솔 문구를 로컬 초안으로 덮어쓰지 않습니다.
