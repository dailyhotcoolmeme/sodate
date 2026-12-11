import React, { useEffect, useRef } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Animated, Easing, AccessibilityInfo } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import Svg, { Path } from 'react-native-svg'
import { useColors } from '@/hooks/useColors'

export default function FortuneGateFooter({ onPress }: { onPress: () => void }) {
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
        animation = Animated.loop(Animated.timing(wave, { toValue: 3, duration: 1800, easing: Easing.linear, useNativeDriver: true }))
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
    <View style={styles.arrows} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map(index => <Animated.View key={index} style={[styles.arrow, {
        opacity: wave.interpolate({ inputRange: [0, 0.6, 1.2, 1.8, 2.4, 3], outputRange: [0.3, ...[0, 1, 2].map(step => step === index ? 1 : 0.3), 0.3, 0.3] }),
      }]}>
        <Svg width={22} height={14} viewBox="0 0 22 14">
          <Path d="M4 3 L11 10 L18 3" fill="none" stroke={colors.primary} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>)}
    </View>
  </View>
}

const styles = StyleSheet.create({
  space: { flex: 1, minHeight: 176, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 24 },
  button: { minHeight: 56, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  label: { color: '#fff', fontSize: 16, lineHeight: 24, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  arrows: { marginTop: 10, height: 48, alignItems: 'center', justifyContent: 'center' },
  arrow: { height: 16, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
})
