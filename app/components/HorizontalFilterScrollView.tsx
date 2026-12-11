import React, { createContext, forwardRef, useContext, type MutableRefObject } from 'react'
import { ScrollView, StyleSheet, type ScrollViewProps } from 'react-native'

export const HorizontalFilterGestureContext = createContext<MutableRefObject<boolean> | null>(null)

/** 필터 행은 폭 안에 제한하고, 행 안의 좌우 스크롤이 화면 전환보다 우선한다. */
export default forwardRef<ScrollView, ScrollViewProps>(function HorizontalFilterScrollView(
  { style, contentContainerStyle, onTouchStart, ...props }, ref,
) {
  const filterTouch = useContext(HorizontalFilterGestureContext)
  return <ScrollView {...props} ref={ref} horizontal scrollEnabled nestedScrollEnabled directionalLockEnabled
    showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
    style={[styles.viewport, style]} contentContainerStyle={[styles.content, contentContainerStyle]}
    onTouchStart={event => { if (filterTouch) filterTouch.current = true; onTouchStart?.(event) }} />
})

const styles = StyleSheet.create({
  viewport: { minWidth: 0, flexShrink: 1 },
  content: { flexDirection: 'row', flexShrink: 0 },
})
