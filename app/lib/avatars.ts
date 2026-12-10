import type { ImageSourcePropType } from 'react-native'

/** BITTI 무료 V1·V2 원본 30종. 원본 재배포 대신 앱 UI에서 R2로 제공한다. */
export type Avatar = { id: string; source: ImageSourcePropType; nicknameBase: string }

/** 원본 PNG 01–30을 직접 확인한 포즈. 배열 순서는 R2 파일 번호와 같다. */
const CHARACTER_NAMES = [
  '엎드린수달', '인사하는수달', '생선안은고양이', '신난햄스터', '돌베개수달',
  '사과먹는햄스터', '빼꼼수달', '하품하는햄스터', '조개든수달', '갸웃고양이',
  '잎모자수달', '인사하는햄스터', '인사하는고양이', '윙크하는햄스터', '기지개고양이',
  '윙크하는수달', '방긋고양이', '달리는햄스터', '웅크려자는고양이', '볼감싼수달',
  '신난수달', '볼만지는햄스터', '물에뜬수달', '두손든햄스터', '손뻗는고양이',
  '당근든햄스터', '엎드린고양이', '생각하는햄스터', '씨앗든햄스터', '세수하는고양이',
] as const

export const AVATARS: Avatar[] = CHARACTER_NAMES.map((nicknameBase, index) => {
  const number = String(index + 1).padStart(2, '0')
  return {
    id: `bitti_${number}`,
    nicknameBase,
    source: { uri: `https://sodate-admin.pages.dev/media/avatars/bitti-20261210/${number}.png` },
  }
})

export const isCurrentAvatarId = (id: unknown): id is string =>
  typeof id === 'string' && AVATARS.some(avatar => avatar.id === id)

/**
 * 기존 thumbs/빈 이미지는 작성자별로 30종에 고르게 재배정한다.
 * 서버 데이터를 고치지 않고 목록·상세·답글에서 같은 캐릭터를 유지한다.
 * seed 없는 옛 자료는 기존 id를 사용한다. 렌더마다 무작위로 바꾸지 않는다.
 */
export function getAvatar(id?: string | null, authorSeed?: string | null): Avatar {
  const selected = AVATARS.find(avatar => avatar.id === id)
  if (selected) return selected
  let hash = 2166136261
  for (const char of `bitti:${authorSeed || id || 'anonymous'}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  }
  return AVATARS[(hash >>> 0) % AVATARS.length]
}

/** 새 기기/기존 thumbs 프로필 전환 시 한 번 뽑아 기기에 저장한다. */
export const randomAvatarId = (): string =>
  AVATARS[Math.floor(Math.random() * AVATARS.length)].id
