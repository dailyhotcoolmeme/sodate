import { View, Text, Pressable, Linking } from 'react-native'
import SimpleHeader from '@/components/SimpleHeader'
import { useColors } from '@/hooks/useColors'
export default function Partner() {
  const c = useColors()
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <SimpleHeader title="제휴문의" />
      <View style={{ padding: 24 }}>
        <Text
          style={{
            fontSize: 22,
            fontWeight: '700',
            color: c.textPrimary,
            marginBottom: 16,
          }}
        >
          소개팅 일정을 함께 소개해요
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 24, color: c.textSecondary }}>
          업체 소개와 일정 안내 페이지를 보내주시면 확인 후 답변드리겠습니다.
        </Text>
        <Pressable
          onPress={() =>
            Linking.openURL(
              'mailto:admin@ourmine.co.kr?subject=소개팅모아%20제휴문의',
            )
          }
          style={{
            padding: 18,
            borderRadius: 14,
            backgroundColor: c.primary,
            marginTop: 28,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontWeight: '700', color: 'white' }}>제휴문의</Text>
        </Pressable>
        <Text
          selectable
          style={{ color: c.textSecondary, textAlign: 'center', marginTop: 16 }}
        >
          admin@ourmine.co.kr
        </Text>
      </View>
    </View>
  )
}
