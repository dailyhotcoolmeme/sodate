import { Platform, Share } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'
import type Svg from 'react-native-svg'

type SharingModule = { isAvailableAsync?: () => Promise<boolean>; shareAsync(uri: string, options: object): Promise<void> }
/** 구버전 OTA에서도 모듈이 없다는 이유로 앱 전체가 죽지 않도록 선택적으로 조회한다. */
export function imageShareSupported() {
  return Platform.OS === 'ios' || Platform.OS === 'web' || !!requireOptionalNativeModule<SharingModule>('ExpoSharing')
}
const filesystem = () => require('expo-file-system/legacy') as typeof import('expo-file-system/legacy')
export async function imageDataUri(uri: string): Promise<string> {
  if (uri.startsWith('data:')) return uri
  if (Platform.OS === 'web') {
    const response = await fetch(uri)
    if (!response.ok) throw new Error('카드 이미지를 불러오지 못했어요.')
    const blob = await response.blob()
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob) })
  }
  const fs = filesystem()
  const isRemote = /^https?:/.test(uri), cached = `${fs.cacheDirectory}fortune-art-${uri.split('/').pop()?.replace(/[^a-zA-Z0-9.]/g, '') || 'logo.png'}`
  try {
    if (isRemote) await fs.downloadAsync(uri, cached)
    return `data:image/png;base64,${await fs.readAsStringAsync(isRemote ? cached : uri, { encoding: fs.EncodingType.Base64 })}`
  }
  finally { if (isRemote) await fs.deleteAsync(cached, { idempotent: true }).catch(() => {}) }
}
export function captureFortuneCard(svg: Svg): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('카드 이미지를 만들지 못했어요. 다시 시도해주세요.')), 10000)
    try { svg.toDataURL(data => { clearTimeout(timer); data ? resolve(data) : reject(new Error('카드 이미지를 만들지 못했어요.')) }, { width: 1080, height: Math.round(1080 * Number(svg.props.height) / Number(svg.props.width)) }) }
    catch (e) { clearTimeout(timer); reject(e) }
  })
}
export async function shareFortuneImage(base64: string, date: string): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob()
    const file = new File([blob], `오늘의-연애운-${date}.png`, { type: 'image/png' })
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: '오늘의 연애운' }); return }
    const url = URL.createObjectURL(blob), a = document.createElement('a')
    a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); return
  }
  const sharing = requireOptionalNativeModule<SharingModule>('ExpoSharing')
  if (Platform.OS !== 'ios' && (!sharing || (sharing.isAvailableAsync && !(await sharing.isAvailableAsync())))) throw new Error('카드 이미지 공유는 새 앱 설치 후 사용할 수 있어요.')
  const fs = filesystem(), uri = `${fs.cacheDirectory}love-fortune-${date}.png`
  await fs.writeAsStringAsync(uri, base64, { encoding: fs.EncodingType.Base64 })
  try {
    if (sharing) await sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: '오늘의 연애운 공유' })
    else await Share.share({ url: uri }, { subject: '오늘의 연애운' })
  } finally { await fs.deleteAsync(uri, { idempotent: true }).catch(() => {}) }
}
