import { Text } from '@/components/AppTypography'
import React, { useEffect, useMemo } from 'react'
import { View, TouchableOpacity, StyleSheet, Platform } from 'react-native'
import { Image } from 'expo-image'
import { Ionicons } from '@expo/vector-icons'
import { useRouter, usePathname, type Href } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '@/hooks/useColors'
import { useNotificationStore } from '@/stores/notificationStore'

/** 현재 5탭 앱의 공용 톱바. 프로필과 설정은 마이페이지에서 제공한다. */
export default function TopBar({
  showBack = false, title, onLogoPress, onBeforeNavigate, segment,
  noSafeTop = false, onBeforeLeave, onSearchPress, backTo,
}: {
  showBack?: boolean
  title?: string
  onLogoPress?: () => void
  onBeforeNavigate?: () => void
  segment?: 'event' | 'board'
  noSafeTop?: boolean
  onBeforeLeave?: (proceed: () => void) => void
  onSearchPress?: () => void
  backTo?: Href
}) {
  const router = useRouter()
  const pathname = usePathname()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const unread = useNotificationStore(s => s.unread)
  const refreshUnread = useNotificationStore(s => s.refreshUnread)
  useEffect(() => { refreshUnread() }, [refreshUnread])
  const seg = segment ?? (pathname.startsWith('/board') ? 'board' : 'event')
  const goBack = () => {
    if (backTo) router.dismissTo(backTo)
    else router.back()
  }
  const openLogo = () => {
    const go = onLogoPress ?? (() => router.replace(seg === 'board' ? '/board' : '/'))
    if (onBeforeLeave) onBeforeLeave(go)
    else go()
  }
  const styles = useMemo(() => StyleSheet.create({
    wrap: { backgroundColor: colors.background, zIndex: 20 },
    bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10 },
    barWithBack: { paddingVertical: 5 },
    left: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0, flexShrink: 1 },
    leftWithBack: { marginLeft: -14 },
    backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    inlineTitle: { fontSize: 17, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.3 },
    logoBtn: { flexDirection: 'row', alignItems: 'center' },
    logoWordmark: { width: 126, height: 26 },
    iconBtn: { padding: 6, borderRadius: 8 },
    rightIcons: { flexDirection: 'row', alignItems: 'center' },
    bellBadge: {
      position: 'absolute', top: 2, right: 2, minWidth: 15, height: 15,
      paddingHorizontal: 3, borderRadius: 8, backgroundColor: colors.primary,
      alignItems: 'center', justifyContent: 'center',
    },
    bellBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  }), [colors])

  return <View style={[styles.wrap, { paddingTop: noSafeTop && Platform.OS === 'ios' ? 0 : insets.top }]}>
    <View style={[styles.bar, showBack && styles.barWithBack]}>
      <View style={[styles.left, showBack && styles.leftWithBack]}>
        {showBack && <TouchableOpacity accessibilityRole="button" accessibilityLabel="뒤로" onPress={goBack} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>}
        {title ? <Text style={styles.inlineTitle} numberOfLines={1}>{title}</Text>
          : <TouchableOpacity accessibilityLabel="소개팅모아 홈" style={styles.logoBtn} activeOpacity={0.7} onPress={openLogo}>
            <Image source={require('../assets/logo-dating-wordmark.png')} style={styles.logoWordmark}
              contentFit="contain" accessibilityLabel="소개팅모아" />
          </TouchableOpacity>}
      </View>
      <View style={styles.rightIcons}>
        {!!onSearchPress && <TouchableOpacity accessibilityLabel="검색" style={styles.iconBtn} onPress={onSearchPress} hitSlop={8}>
          <Ionicons name="search-outline" size={22} color={colors.textPrimary} />
        </TouchableOpacity>}
        <TouchableOpacity accessibilityLabel="알림" style={styles.iconBtn}
          onPress={() => { onBeforeNavigate?.(); router.push('/notifications') }} hitSlop={8}>
          <Ionicons name="notifications-outline" size={22} color={colors.textPrimary} />
          {unread > 0 && <View style={styles.bellBadge}><Text style={styles.bellBadgeText}>{unread > 99 ? '99+' : unread}</Text></View>}
        </TouchableOpacity>
      </View>
    </View>
  </View>
}
