import { Text } from '@/components/AppTypography'
import React from 'react'

import type { FortunePostContext } from '@/lib/fortunePost'
export default function FortunePostLabel({ context, color }: { context: FortunePostContext; color: string }) {
  return <Text style={{ fontSize: 12, lineHeight: 18, color, marginTop: 3, marginBottom: 5 }}>{`오늘의 연애운 ${context.score}점 · ${context.title}`}</Text>
}
