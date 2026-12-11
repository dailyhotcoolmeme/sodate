import type { TextStyle } from 'react-native'

// false 한 곳으로 바꾸면 기존 시스템 글꼴로 돌아간다. 크기·줄간격·색상은 화면 값을 유지한다.
export const APP_FONT_ENABLED = true
export const APP_FEED_TITLE_WEIGHT = '500' as const
export const APP_FEED_LABEL_WEIGHT = '500' as const
export const APP_FEED_DETAIL_STYLE = { fontSize: 12, lineHeight: 18, includeFontPadding: false, fontWeight: APP_FEED_LABEL_WEIGHT } as const
export const APP_FONT_FAMILIES = { medium: 'GmarketSansMedium', bold: 'GmarketSansBold' } as const
export const APP_FONT_SOURCES = {
  [APP_FONT_FAMILIES.medium]: require('../assets/fonts/GmarketSansMedium.otf'),
  [APP_FONT_FAMILIES.bold]: require('../assets/fonts/GmarketSansBold.otf'),
}

export function appFontFamily(weight: TextStyle['fontWeight'] = '400'): string {
  const bold = weight === 'bold' || (typeof weight === 'number' ? weight >= 600 : Number(weight) >= 600)
  return bold ? APP_FONT_FAMILIES.bold : APP_FONT_FAMILIES.medium
}
