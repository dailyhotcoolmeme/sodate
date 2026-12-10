import React, { useState } from 'react'
import { Text, TouchableOpacity, View } from 'react-native'
import { useColors } from '@/hooks/useColors'

export default function FortuneMethodInfo({ basis }: { basis: string }) {
  const colors = useColors(), [open, setOpen] = useState(false)
  return <View style={{ alignSelf: 'stretch', paddingVertical: 6, gap: 10 }}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`풀이 안내 ${open ? '접기' : '펼치기'}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 36, alignItems: 'center' }}>
      <Text style={{ color: colors.textSecondary, fontSize: 12 }}>풀이 안내</Text><Text style={{ color: colors.textSecondary, fontSize: 12 }}>{open ? '접기' : '펼치기'}</Text>
    </TouchableOpacity>
    {open && <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 19 }}>{basis}</Text>}
  </View>
}
