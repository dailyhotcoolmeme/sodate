# 소개팅모아 스토어 이미지 — 2026-12-11

오너가 승인한 sample-v6 디자인을 스토어 규격으로 출력했습니다. 순서는 소개팅 → 조건 필터 → 소셜링 → 혼술바 → 커뮤니티입니다. 모든 장에 핵심 UI 확대를 넣고, 로고·제목·설명을 가운데 정렬했습니다.

| 폴더 | 규격 | 수량 | 용도 |
|---|---|---:|---|
| iphone-1206x2622 | 1206×2622 | 5 | iPhone Dynamic Island 중형 슬롯 |
| iphone-1290x2796 | 1290×2796 | 5 | iPhone Dynamic Island 대형 슬롯 |
| android-1080x1920 | 1080×1920 | 5 | Google Play 휴대전화, 9:16 |
| android-1080x1920/feature-graphic-1024x500.png | 1024×500 | 1 | Google Play 그래픽 이미지 |
| ipad-2064x2752 | 2064×2752 | 5 | iPad 13형 슬롯, 현재 앱 iPad 지원에 필요 |

총 21개, 모두 RGB PNG이며 알파 채널이 없습니다. 이미지별 크기·용량·SHA-256 검사 결과는 image-validation.json에 있습니다. 원본 PNG를 업로드하고 overview 미리보기는 스토어에 올리지 않습니다.

## 원본과 검증 범위

- iPhone은 승인된 sample-v6 원본이며, 중형 크기는 HTML/CSS 원본에서 비율을 유지하여 다시 렌더링했습니다.
- Android는 동일 앱 UI의 승인된 원본을 사용하고, iPhone 외형을 MIT Devices.css Pixel 6 Pro 외형으로 변경했습니다. 비율에 맞춰 문구·기기·확대 레이어를 다시 배치했습니다.
- iPad는 휴대폰 화면을 늘리지 않았습니다. 현재 앱 컴포넌트를 1032×1376 태블릿 폭으로 따로 렌더링하여 넣었습니다.
- 앱 UI 캡처는 현재 컴포넌트의 브라우저 미리보기입니다. 실제 휴대폰·iPad에서 새로 캡처한 화면이 아니며, 새 네이티브 빌드 검증은 이번 이미지 작업에 포함하지 않았습니다.
- 커뮤니티 글은 로컬 예시입니다. 서버에 글·일정·가격을 저장하거나 수정하지 않았습니다.
- 이 작업은 이미지 파일 제작입니다. 스토어 콘솔 업로드·심사 제출·출시는 하지 않았습니다. 현재 스토어 준비 상태: 초안.

## 공식 규격 출처

- Apple: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
- Google Play: https://support.google.com/googleplay/android-developer/answer/9866151?hl=en

확인일: 2026-12-11.

## 기기 외형 라이선스

- iPhone PNG 원본: https://github.com/weirdapps/mockups (MIT), 라이선스는 ../sogaetingmoa-sample-v2/assets/frame-LICENSE.txt.
- Pixel/iPad CSS: https://github.com/picturepan2/devices.css (MIT), 원본과 라이선스는 assets/devices.css 및 assets/device-license.txt.

## 다운로드

- 전체: https://sodate-admin.pages.dev/media/store-assets/20261211/sogaetingmoa-approved/downloads/sogaetingmoa-all-store-images.zip
- iPhone: https://sodate-admin.pages.dev/media/store-assets/20261211/sogaetingmoa-approved/downloads/sogaetingmoa-iphone.zip
- Android: https://sodate-admin.pages.dev/media/store-assets/20261211/sogaetingmoa-approved/downloads/sogaetingmoa-android.zip
- iPad: https://sodate-admin.pages.dev/media/store-assets/20261211/sogaetingmoa-approved/downloads/sogaetingmoa-ipad.zip

압축 파일은 R2와 저장소 밖 빌드 폴더에 별도로 보관합니다. 원본 PNG·HTML·검증 결과는 이 폴더에 있습니다.

## 최종 배너 확정

가로 배너는 오너가 승인한 sogaetingmoa-feature-banner-v2로 교체했습니다. 위 최종 다운로드 주소의 압축 파일을 사용합니다. 이전 주소의 파일은 이 승인본으로 대체되었습니다.
