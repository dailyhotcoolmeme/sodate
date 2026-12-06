import { Text, View, Pressable } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '@/hooks/useColors'
export default function SimpleHeader({ title }: { title: string }) {
  const c = useColors(),
    insets = useSafeAreaInsets(),
    router = useRouter()
  return (
    <View style={{ paddingTop: insets.top, backgroundColor: c.background }}>
      <View
        style={{
          height: 56,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 16,
          gap: 8,
        }}
      >
        <Pressable
          accessibilityLabel="뒤로"
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/')
          }
          style={{ padding: 8 }}
        >
          <Ionicons name="chevron-back" size={25} color={c.textPrimary} />
        </Pressable>
        <Text style={{ fontSize: 18, fontWeight: '700', color: c.textPrimary }}>
          {title}
        </Text>
      </View>
    </View>
  )
}
