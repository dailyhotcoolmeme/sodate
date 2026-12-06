import {
  View,
  Text,
  Pressable,
  ScrollView,
  Switch,
  Platform,
  Linking,
} from 'react-native'
import { useRouter } from 'expo-router'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import SimpleHeader from '@/components/SimpleHeader'
import { useThemeStore } from '@/stores/themeStore'
import { openOutlink } from '@/lib/outlink'
export default function Settings() {
  const { colors: c, isDark, toggle } = useThemeStore(),
    router = useRouter(),
    ins = useSafeAreaInsets()
  const rows = [
    ['찜한 일정', '/favorites'],
    ['차단 관리', '/board/blocked'],
    ['이용약관', '/terms'],
    ['개인정보처리방침', '/privacy'],
    ['제휴문의', 'https://moitbiz.com/partner'],
    [
      '오류 제보',
      'mailto:admin@ourmine.co.kr?subject=소개팅모아%20오류%20제보',
    ],
  ]
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <SimpleHeader title="설정" />
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: ins.bottom + 24 }}
      >
        <View
          style={{
            backgroundColor: c.surface,
            borderRadius: 16,
            paddingHorizontal: 18,
            height: 64,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={{ color: c.textPrimary, fontSize: 16 }}>다크모드</Text>
          <Switch
            style={{ alignSelf: 'center' }}
            accessibilityLabel="다크모드"
            value={isDark}
            onValueChange={toggle}
            thumbColor={Platform.OS === 'android' ? '#FFFFFF' : undefined}
            trackColor={{ false: c.border, true: c.primary }}
          />
        </View>
        <Text
          style={{
            color: c.textSecondary,
            fontSize: 13,
            marginTop: 30,
            marginBottom: 12,
          }}
        >
          설정 및 안내
        </Text>
        <View
          style={{
            backgroundColor: c.surface,
            borderRadius: 16,
            overflow: 'hidden',
          }}
        >
          {rows.map(([label, path], i) => (
            <Pressable
              key={label}
              onPress={() =>
                path.startsWith('mailto:')
                  ? Linking.openURL(path)
                  : path.startsWith('https://')
                    ? openOutlink(path)
                    : router.push(path as any)
              }
              style={{
                paddingHorizontal: 18,
                height: 58,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderTopWidth: i ? 0.5 : 0,
                borderColor: c.border,
              }}
            >
              <Text style={{ color: c.textPrimary, fontSize: 15 }}>
                {label}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={17}
                color={c.textTertiary}
              />
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
