import React, { useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { useColors } from '@/hooks/useColors'
import { FORTUNE_LICENSES } from '@/lib/fortuneNotices'

export default function FortuneMethodInfo() {
  const colors = useColors(), [open, setOpen] = useState(false), [license, setLicense] = useState(false)
  return <View style={{ alignSelf: 'stretch', paddingVertical: 6, gap: 10 }}>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}><Text style={{ color: colors.textSecondary, fontSize: 12 }}>풀이 안내 {open ? '⌃' : '⌄'}</Text></TouchableOpacity>
    {open && <>
      <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 19 }}>사주와 오늘의 간지·십성·합충 관계를 바탕으로 풀이해요. 점수는 연애 성공 확률이 아닌, 재미로 보는 서비스 자체 지표예요. 태어난 시간을 모르면 시주는 제외하며 절기가 바뀌는 날의 년주·월주는 달라질 수 있어요. 국내 지역은 대표 경도로 시각을 보정하고, 일주는 자정을 기준으로 바꿔요. 과거 서머타임과 진태양시 보정은 반영하지 않아요.</Text>
      <TouchableOpacity accessibilityRole="button" onPress={() => setLicense(!license)}><Text style={{ color: colors.textSecondary, fontSize: 12 }}>오픈소스 라이선스 {license ? '⌃' : '⌄'}</Text></TouchableOpacity>
      {license && <Text selectable style={{ color: colors.textSecondary, fontSize: 11, lineHeight: 17 }}>{FORTUNE_LICENSES}</Text>}
    </>}
  </View>
}
