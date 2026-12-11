import { Text } from '@/components/AppTypography'
import React, { useState } from 'react'
import { TouchableOpacity, View } from 'react-native'
import { useColors } from '@/hooks/useColors'
import { FORTUNE_LICENSES } from '@/lib/fortuneNotices'
import AppPopup from './AppPopup'

/** MIT 저작권 고지의 위치. 운세 조회 중에는 표시하지 않는다. */
export default function FortuneCredits() {
  const colors = useColors(), [open, setOpen] = useState(false)
  return <View style={{ paddingHorizontal: 20, paddingVertical: 4, alignItems: 'flex-end' }}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="운세 계산 출처와 라이선스" onPress={() => setOpen(true)} hitSlop={8} style={{ minHeight: 24, justifyContent: 'center' }}>
      <Text style={{ color: colors.textTertiary, opacity: 0.65, fontSize: 9, lineHeight: 14 }}>운세 계산 출처</Text>
    </TouchableOpacity>
    <AppPopup visible={open} onClose={() => setOpen(false)} title="오픈소스 라이선스" scroll>
      <Text selectable style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 19 }}>{FORTUNE_LICENSES}</Text>
    </AppPopup>
  </View>
}
