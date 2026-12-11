import { Text } from '@/components/AppTypography'
import React, { useState } from 'react'
import { View, TouchableOpacity, StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import PostHtmlView from './PostHtmlView'
import { useColors } from '@/hooks/useColors'

const PREVIEW_HEIGHT = 113
export default function ThreadBody({ content, textStyle, onPress }: { content: string; textStyle: StyleProp<TextStyle>; onPress: () => void }) {
  const colors = useColors()
  const [height, setHeight] = useState(0)
  const [expanded, setExpanded] = useState(false)
  return <View>
    <TouchableOpacity onPress={onPress} activeOpacity={0.8}>
      <View testID="thread-body-clip" style={!expanded ? styles.clip : undefined}>
        <View onLayout={e => setHeight(e.nativeEvent.layout.height)}>
          <PostHtmlView content={content} textStyle={textStyle} colors={colors} />
        </View>
      </View>
    </TouchableOpacity>
    {height > PREVIEW_HEIGHT + 1 && <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(v => !v)} style={styles.toggle}>
      <Text style={{ color: colors.textTertiary, fontSize: 13 }}>{expanded ? '접기' : '더보기'}</Text>
    </TouchableOpacity>}
  </View>
}
const styles = StyleSheet.create({ clip: { maxHeight: PREVIEW_HEIGHT, overflow: 'hidden' }, toggle: { alignSelf: 'flex-start', paddingVertical: 6, paddingRight: 16 } })
