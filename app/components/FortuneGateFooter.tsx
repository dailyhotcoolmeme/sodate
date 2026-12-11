import { Text } from '@/components/AppTypography'
import React, { useEffect, useRef } from 'react'
import { View, TouchableOpacity, StyleSheet, Animated, Easing, AccessibilityInfo } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import Svg, { Path } from 'react-native-svg'
import { useColors } from '@/hooks/useColors'

export default function FortuneGateFooter({ onPress, onPostPress }: { onPress: () => void; onPostPress: () => void }) {
  const colors = useColors()
  const wave = useRef(new Animated.Value(0)).current
  useEffect(() => {
    let active = true
    let animation: Animated.CompositeAnimation | undefined
    const configure = (reduceMotion: boolean) => {
      if (!active) return
      animation?.stop()
      wave.setValue(0)
      if (!reduceMotion) {
        animation = Animated.loop(Animated.sequence([
          Animated.timing(wave, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(wave, { toValue: 0, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]))
        animation.start()
      }
    }
    void AccessibilityInfo.isReduceMotionEnabled().then(configure).catch(() => configure(false))
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', configure)
    return () => { active = false; animation?.stop(); subscription.remove() }
  }, [wave])
  return <View style={styles.space}>
    <TouchableOpacity onPress={onPress} activeOpacity={0.8}
      accessibilityRole="button" accessibilityLabel="연애운 조회하고 더 보기"
      style={[styles.button, { backgroundColor: colors.primary }]}>
      <Ionicons name="sparkles-outline" size={20} color="#fff" />
      <Text style={styles.label}>연애운 조회하고 더 보기</Text>
    </TouchableOpacity>
    <View style={styles.choice}>
      <View style={[styles.rule, { backgroundColor: colors.divider }]} />
      <Text style={[styles.or, { color: colors.textSecondary }]}>또는</Text>
      <View style={[styles.rule, { backgroundColor: colors.divider }]} />
    </View>
    <TouchableOpacity onPress={onPostPress} activeOpacity={0.8}
      accessibilityRole="button" accessibilityLabel="오늘 한마디 남기고 더 보기"
      style={[styles.button, { borderColor: colors.primary, backgroundColor: `${colors.primary}0A` }]}>
      <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primaryDark} />
      <Text style={[styles.label, { color: colors.primaryDark }]}>오늘 한마디 남기고 더 보기</Text>
    </TouchableOpacity>
    <View style={styles.arrows} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.arrow, {
        opacity: wave.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
      }]}>
        <Svg width={22} height={14} viewBox="0 0 22 14">
          <Path d="M4 3 L11 10 L18 3" fill="none" stroke={colors.primary} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    </View>
  </View>
}

const styles = StyleSheet.create({
  space: { flex: 1, minHeight: 208, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 16 },
  button: { minHeight: 56, borderWidth: 1, borderColor: 'transparent', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  label: { color: '#fff', fontSize: 16, lineHeight: 24, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 6, paddingHorizontal: 28 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  or: { fontSize: 12, lineHeight: 18 },
  arrows: { marginTop: 8, height: 16, alignItems: 'center', justifyContent: 'center' },
  arrow: { height: 16, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
})
