import { APP_FEED_LABEL_WEIGHT } from '@/constants/typography'
import { Text } from '@/components/AppTypography'
import React, { useMemo } from 'react'
import { View, StyleSheet } from 'react-native'
import { useColors } from '@/hooks/useColors'

interface Props {
  daysLeft: number
}

export default function DeadlineBadge({ daysLeft }: Props) {
  const colors = useColors()
  const styles = useMemo(() => StyleSheet.create({
    badge: {
      position: 'absolute',
      top: 10,
      left: 10,
      backgroundColor: colors.deadline,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    text: {
      color: '#fff',
      fontSize: 11,
      fontWeight: APP_FEED_LABEL_WEIGHT,
    },
  }), [colors])

  const label = daysLeft === 0 ? '오늘 마감' : `D-${daysLeft}`
  return (
    <View style={styles.badge}>
      <Text style={styles.text}>{label}</Text>
    </View>
  )
}
