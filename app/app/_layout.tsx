import { useEffect } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from '@/lib/supabase'
import { Stack, usePathname, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { useThemeStore } from '@/stores/themeStore'
import { useStartupStore } from '@/stores/startupStore'
export default function RootLayout() {
  const pathname = usePathname(),
    router = useRouter()
  useEffect(() => {
    if (
      ![
        '/',
        '/settings',
        '/favorites',
        '/terms',
        '/privacy',
        '/partner',
        '/board/blocked',
      ].includes(pathname)
    )
      router.replace('/')
  }, [pathname])
  const { isDark, colors, load } = useThemeStore()
  useEffect(() => {
    load().finally(() => useStartupStore.getState().done())
    // Stop subscriptions left by the previous app without requesting notification permission.
    async function disableOldAlerts() {
      const token = await AsyncStorage.getItem('sodate_push_token')
      if (!token) return
      const results = await Promise.all(
        ['dating', 'socialing'].map((event_type) =>
          supabase.functions.invoke('save-alert-subscription', {
            body: { token, event_type, unsubscribe: true },
          }),
        ),
      )
      if (results.every((r) => !r.error))
        await AsyncStorage.removeItem('sodate_push_token')
    }
    disableOldAlerts().catch(() => {})
  }, [])
  return (
    <KeyboardProvider>
      <SafeAreaProvider>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        />
      </SafeAreaProvider>
    </KeyboardProvider>
  )
}
