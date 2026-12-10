# 소개팅모아 프로필 캐릭터

2026-12-10 오너가 BITTI Free Cute Characters V1·V2의 30개 전체 교체와 OTA를 승인했다.

- 01–15: https://bitti-studio.itch.io/refined-free-cutecharacters-v1
- 16–30: https://bitti-studio.itch.io/refined-free-cute-characters-v2
- 라이선스: https://bittistudio.com/license (v1.2, 2026-10-21)
- 무료 다운로드 원본의 256×256 투명 PNG를 사용한다. 그림 수정·생성·재색상 없음. 제작자는 AI 활용을 명시했다.
- 상업용 앱의 UI에 통합해서 제공할 수 있으며 출처 표시는 선택이다. 원본 파일·소재 묶음의 재배포와 공개 저장소 업로드는 금지이므로, 이 공개 Git 저장소에는 이미지 원본/ZIP을 넣지 않는다.
- 앱이 사용하는 이미지는 기존 R2 버킷 `sodate-media`의 `avatars/bitti-20261210/01.png`부터 `30.png`다. 별도 소재 다운로드/내보내기 기능은 제공하지 않는다. expo-image의 기기 캐시를 사용한다.
- 로컬 프로필은 30종에서 무작위로 한 번 배정해 저장한다. 이전 thumbs 프로필은 저장 버전 전환 시 새 캐릭터로 바뀌고, 이후 직접 선택한 값은 유지한다.
- 서버의 기존 글·댓글은 수정하지 않는다. 이전 thumbs/빈 이미지를 작성자 키로 30종에 분산해 표시하며 같은 작성자는 피드·상세·댓글에서 같은 캐릭터를 유지한다. 기존 데이터에 작성자 키도 없으면 글/댓글 ID를 사용한다.
- 이 교체는 소개팅모아 runtime `1.3.0-moit2` OTA이며 스토어 업로드/심사 제출/출시는 별개다.
