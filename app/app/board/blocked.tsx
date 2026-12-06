import { useState, useCallback } from 'react'
import { View, Text, Pressable, ScrollView, Alert } from 'react-native'
import { useFocusEffect } from 'expo-router'
import SimpleHeader from '@/components/SimpleHeader'
import LoadingOverlay from '@/components/LoadingOverlay'
import { useColors } from '@/hooks/useColors'
import {
  getBlockedAuthors,
  unblockAuthor,
  type BlockedAuthor,
} from '@/lib/boardIdentity'
export default function Blocked() {
  const c = useColors(),
    [items, setItems] = useState<BlockedAuthor[]>([]),
    [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    getBlockedAuthors().then(setItems)
  }, [])
  useFocusEffect(load)
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <SimpleHeader title="차단 관리" />
      <ScrollView contentContainerStyle={{ padding: 20 }}>
        {!items.length ? (
          <Text
            style={{
              textAlign: 'center',
              marginTop: 40,
              color: c.textSecondary,
            }}
          >
            차단한 작성자가 없습니다
          </Text>
        ) : (
          items.map((item, i) => (
            <View
              key={item.key}
              style={{
                flexDirection: 'row',
                gap: 15,
                alignItems: 'center',
                paddingVertical: 18,
                borderBottomWidth: 0.5,
                borderColor: c.border,
              }}
            >
              <Text numberOfLines={1} style={{ flex: 1, color: c.textPrimary }}>
                {item.nickname || `차단한 글 ${i + 1}`}
              </Text>
              <Pressable
                onPress={() =>
                  Alert.alert(
                    '차단을 해제하시겠어요?',
                    '이 작성자가 남긴 글이 다시 보입니다.',
                    [
                      { text: '취소', style: 'cancel' },
                      {
                        text: '해제',
                        onPress: async () => {
                          setBusy(true)
                          try {
                            await unblockAuthor(item.key)
                            load()
                          } finally {
                            setBusy(false)
                          }
                        },
                      },
                    ],
                  )
                }
              >
                <Text style={{ color: c.primary }}>차단 해제</Text>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
      <LoadingOverlay visible={busy} />
    </View>
  )
}
