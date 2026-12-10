import React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useDailyFortune } from '@/hooks/useDailyFortune'
import { useColors } from '@/hooks/useColors'

/** 조회한 날에는 결과를 다시 열고, 미조회한 날에는 조회 화면을 연다. */
export default function LoveFortuneEntry({ onPress }: { onPress: () => void }) {
  const colors = useColors(), fortune = useDailyFortune()
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel="오늘의 연애운 열기" onPress={onPress} style={[s.entry, { backgroundColor: `${colors.primary}12` }]}>
    <Ionicons name="heart-outline" size={21} color={colors.primaryDark} />
    <View style={{ flex: 1, gap: 4 }}><Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 14 }}>오늘의 연애운</Text>
      {fortune.card && <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{fortune.card.score}점 · {fortune.card.title}</Text>}</View>
    <Text style={{ color: colors.primaryDark, fontSize: 13 }}>보기</Text>
  </TouchableOpacity>
}
const s = StyleSheet.create({ entry: { marginHorizontal: 16, marginVertical: 8, paddingHorizontal: 14, paddingVertical: 14, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 12 } })
