import { View, Pressable, Image, Text } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '@/hooks/useColors'

export default function TopBar({ showBack, onLogoPress, title }: { showBack?: boolean; onLogoPress?: () => void; title?: string }) {
  const c = useColors(), ins = useSafeAreaInsets(), router = useRouter()
  return <View style={{ paddingTop: ins.top, backgroundColor: c.background }}>
    <View style={{ height: 56, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {showBack && <Pressable accessibilityLabel="뒤로" hitSlop={8} onPress={() => router.canGoBack() ? router.back() : router.replace('/')} style={{ padding: 4 }}>
        <Ionicons name="chevron-back" size={25} color={c.textPrimary} />
      </Pressable>}
      <Pressable accessibilityLabel="소개팅모아 홈" onPress={onLogoPress ?? (() => router.replace('/'))} style={{ flex: 1 }}>
        {title ? <Text style={{ color: c.textPrimary, fontSize: 18, fontWeight: '700' }}>{title}</Text> : <Image source={require('../assets/logo-dating-wordmark.png')} resizeMode="contain" style={{ width: 126, height: 28 }} />}
      </Pressable>
      <Pressable accessibilityLabel="설정" hitSlop={8} onPress={() => router.push('/settings')} style={{ padding: 8 }}>
        <Ionicons name="settings-outline" size={22} color={c.textPrimary} />
      </Pressable>
    </View>
  </View>
}
