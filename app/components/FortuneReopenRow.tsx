import React from 'react'
import { Text, TouchableOpacity } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useColors } from '@/hooks/useColors'
export default function FortuneReopenRow({ score, onPress }: { score?: number; onPress: () => void }) {
  const colors = useColors()
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={score == null ? '오늘의 연애운 열기' : `오늘 연애운 ${score}점 다시 보기`} onPress={onPress}
    style={{ marginHorizontal: 16, marginVertical: 10, paddingHorizontal: 14, paddingVertical: 13, backgroundColor: colors.primary, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <Ionicons name="sparkles-outline" size={18} color="#fff" />
    <Text style={{ color: '#fff', fontSize: 13, flex: 1 }}>{score == null ? '오늘의 연애운' : `오늘 연애운 ${score}점 · 다시 보기`}</Text>
    <Ionicons name="chevron-forward" size={16} color="#fff" />
  </TouchableOpacity>
}
