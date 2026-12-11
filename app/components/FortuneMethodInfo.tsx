import { Text } from '@/components/AppTypography'
import React, { useState } from 'react'
import { TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useColors } from '@/hooks/useColors'

export default function FortuneMethodInfo() {
  const colors = useColors(), [open, setOpen] = useState(false)
  return <View style={{ alignSelf: 'stretch', paddingVertical: 6, gap: 10 }}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`풀이 안내 ${open ? '접기' : '펼치기'}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} hitSlop={8}
      style={{ alignSelf: 'flex-end', flexDirection: 'row', gap: 4, minHeight: 40, alignItems: 'center' }}>
      <Text style={{ color: colors.textSecondary, fontSize: 12 }}>풀이 안내</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
    </TouchableOpacity>
    {open && <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 20 }}>전통 명리학의 사주 계산을 바탕으로, 사주와 오늘의 간지 사이의 오행·십성·합·충 관계를 살펴 연애운을 풀이합니다.{'\n\n'}생년월일·성별을 반영하며, 태어난 시간과 출생 지역을 입력하면 시주와 시간 보정도 함께 반영합니다.</Text>}
  </View>
}
