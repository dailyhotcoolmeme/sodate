import React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useDailyFortune } from '@/hooks/useDailyFortune'
import { useColors } from '@/hooks/useColors'

/** 한마디 등록 완료 후에도 매일 운세를 다시 열 수 있는 홈 진입점. */
export default function LoveFortuneEntry({ onPress }: { onPress: () => void }) {
  const colors = useColors(), fortune = useDailyFortune()
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel="오늘의 연애운 열기" onPress={onPress} style={[s.entry, { backgroundColor: `${colors.primary}12` }]}>
    <Ionicons name="heart-outline" size={21} color={colors.primaryDark} />
    <View style={{ flex: 1, gap: 4 }}><Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 14 }}>오늘의 연애운</Text>
      {fortune.card && <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{fortune.card.score}점 · {fortune.card.title}</Text>}</View>
    <Ionicons name="chevron-forward" size={17} color={colors.primaryDark} />
  </TouchableOpacity>
}
const s = StyleSheet.create({ entry: { marginHorizontal: 16, marginVertical: 8, paddingHorizontal: 14, paddingVertical: 14, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 12 } })
