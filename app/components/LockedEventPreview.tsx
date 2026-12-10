import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useColors } from '@/hooks/useColors'
import type { EventWithCompany } from '@/lib/supabase'
import EventListItem from './EventListItem'

export default function LockedEventPreview({ events }: { events: EventWithCompany[] }) {
  const colors = useColors()
  return <View testID="locked-next-events" style={[s.section, { backgroundColor: colors.background }]}>
    <View style={s.heading}><Text style={[s.title, { color: colors.textPrimary }]}>다음 소개팅</Text><Ionicons name="chevron-down" size={16} color={colors.textTertiary} /></View>
    <View style={s.clip}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ opacity: 0.32 }}>
        {events.slice(0, 2).map(event => <EventListItem key={event.id} event={event} />)}
      </View>
      <View style={[s.cover, { backgroundColor: `${colors.surface}55` }]} pointerEvents="none">
        <View style={[s.label, { backgroundColor: colors.surface }]}><Ionicons name="lock-closed-outline" size={16} color={colors.primaryDark} />
          <Text style={[s.labelText, { color: colors.textPrimary }]}>참여하면 아래 일정이 열려요</Text>
        </View>
      </View>
    </View>
  </View>
}
const s = StyleSheet.create({
  section: { paddingTop: 10, paddingBottom: 6 }, heading: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 18, marginBottom: 4 },
  title: { fontSize: 13, fontWeight: '600' }, clip: { height: 154, overflow: 'hidden', position: 'relative' },
  cover: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  label: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }, labelText: { fontSize: 12, fontWeight: '600' },
})
