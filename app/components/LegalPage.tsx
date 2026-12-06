import { ScrollView, Text, View } from 'react-native'
import SimpleHeader from './SimpleHeader'
import { useColors } from '@/hooks/useColors'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
export default function LegalPage({
  title,
  sections,
}: {
  title: string
  sections: [string, string][]
}) {
  const c = useColors(),
    ins = useSafeAreaInsets()
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <SimpleHeader title={title} />
      <ScrollView
        contentContainerStyle={{ padding: 24, paddingBottom: ins.bottom + 32 }}
      >
        {sections.map(([heading, body]) => (
          <View key={heading} style={{ marginBottom: 26 }}>
            <Text
              style={{
                fontSize: 16,
                fontWeight: '700',
                color: c.textPrimary,
                marginBottom: 10,
              }}
            >
              {heading}
            </Text>
            <Text
              style={{ fontSize: 14, lineHeight: 23, color: c.textSecondary }}
            >
              {body}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  )
}
