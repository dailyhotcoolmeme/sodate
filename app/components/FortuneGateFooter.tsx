import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useColors } from '@/hooks/useColors'

export default function FortuneGateFooter({ onPress }: { onPress: () => void }) {
  const colors = useColors()
  return <View style={styles.space}>
    <TouchableOpacity onPress={onPress} activeOpacity={0.8}
      accessibilityRole="button" accessibilityLabel="연애운 조회하고 더 보기"
      style={[styles.button, { backgroundColor: colors.primary }]}>
      <Ionicons name="sparkles-outline" size={20} color="#fff" />
      <Text style={styles.label}>연애운 조회하고 더 보기</Text>
    </TouchableOpacity>
  </View>
}

const styles = StyleSheet.create({
  space: { flex: 1, minHeight: 152, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 28 },
  button: { minHeight: 56, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  label: { color: '#fff', fontSize: 16, lineHeight: 24, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
})
