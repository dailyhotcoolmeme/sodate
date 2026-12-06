import { useEffect, useState } from 'react'
import { Appearance, Platform, View } from 'react-native'
import * as SplashScreen from 'expo-splash-screen'
import * as Font from 'expo-font'
import Ionicons from '@expo/vector-icons/Ionicons'
import { requireOptionalNativeModule } from 'expo-modules-core'
import * as SystemUI from 'expo-system-ui'
import * as NavigationBar from 'expo-navigation-bar'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from '@/lib/supabase'
import { Stack, usePathname, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { useThemeStore } from '@/stores/themeStore'
import { useStartupStore } from '@/stores/startupStore'
import { initializeDatingAds } from '@/lib/initAds'
import { useAppUpdates } from '@/hooks/useAppUpdates'

void SplashScreen.preventAutoHideAsync()
const nativeAppearance = requireOptionalNativeModule<{
  hideSplash: () => Promise<void>
}>('DatingAppearance')

export default function RootLayout() {
  const [ready, setReady] = useState(false)
  const [laidOut, setLaidOut] = useState(false)
  const logoLoaded = useStartupStore((s) => s.logoLoaded)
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
        '/board/blocked',
      ].includes(pathname) && !/^\/(event|company)\/[^/]+$/.test(pathname)
    )
      router.replace('/')
  }, [pathname])
  const { isDark, colors, load } = useThemeStore()
  useEffect(() => {
    if (!ready) return
    Appearance.setColorScheme(isDark ? 'dark' : 'light')
    void SystemUI.setBackgroundColorAsync(colors.background)
    if (Platform.OS === 'android')
      NavigationBar.setStyle(isDark ? 'dark' : 'light')
  }, [colors.background, isDark, ready])
  useEffect(() => {
    async function prepare() {
      try {
        await Promise.all([load(), Font.loadAsync(Ionicons.font)])
      } catch {
        // Keep the default theme if local preferences cannot be read.
      } finally {
        const theme = useThemeStore.getState()
        Appearance.setColorScheme(theme.isDark ? 'dark' : 'light')
        await SystemUI.setBackgroundColorAsync(theme.colors.background).catch(
          () => {},
        )
        useStartupStore.getState().done()
        setReady(true)
      }
    }
    void prepare()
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
  useEffect(() => {
    if (!ready || !laidOut || (pathname === '/' && !logoLoaded)) return
    const frame = requestAnimationFrame(() => {
      if (Platform.OS === 'android') void nativeAppearance?.hideSplash()
      else SplashScreen.hide()
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, laidOut, logoLoaded, pathname])
  useEffect(() => {
    if (ready && logoLoaded) void initializeDatingAds().catch(() => {})
  }, [ready, logoLoaded])
  const updateBlocked = useStartupStore((s) => s.updateBlocked)
  useAppUpdates(ready, ready && laidOut && logoLoaded && pathname === '/' && !updateBlocked)
  if (!ready) return null
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.background }}
      onLayout={() => setLaidOut(true)}
    >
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
    </View>
  )
}
