import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import {
  View,
  Image,
  Text,
  Pressable,
  TextInput,
  FlatList,
  ScrollView,
  Alert,
  Keyboard,
  RefreshControl,
  Modal,
} from 'react-native'
import {
  KeyboardAvoidingView,
  useKeyboardState,
} from 'react-native-keyboard-controller'
import { useFocusEffect, useRouter } from 'expo-router'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useColors } from '@/hooks/useColors'
import { useThemeStore } from '@/stores/themeStore'
import { useStartupStore } from '@/stores/startupStore'
import { useEvents } from '@/hooks/useEvents'
import { useFavorites } from '@/hooks/useFavorites'
import DatingFilters from '@/components/DatingFilters'
import EventCard from '@/components/EventCard'
import EventListItem from '@/components/EventListItem'
import FilterSheet from '@/components/FilterSheet'
import ReportSheet from '@/components/ReportSheet'
import LoadingOverlay from '@/components/LoadingOverlay'
import AppSpinner from '@/components/AppSpinner'
import { call, deletePost } from '@/lib/board'
import { getBlockedAuthors, blockAuthor } from '@/lib/boardIdentity'
import AdListItem from '@/components/AdListItem'
import BannerCarousel from '@/components/BannerCarousel'
import { hasNativeAds } from '@/lib/nativeAds'

type Note = {
  id: string
  content: string
  created_at: string
  owner_token: string
  mine: boolean
}
const AGREEMENT = 'dating-home-terms-2026-12'
// Exact opaque color in logo-dating-wordmark.png; background mixes it with 70% white.
const LOGO_PINK = '#EA6491'
const MESSAGE_PINK = '#F9D1DE'
function stamp(value: string, now: number) {
  const created = Date.parse(value)
  if (!Number.isFinite(created)) return ''
  const seconds = Math.max(0, Math.floor((now - created) / 1000))
  if (seconds < 60) return '방금 전'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}분 전`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}시간 전`
  return `${Math.floor(seconds / 86400)}일 전`
}
export default function Home() {
  const [clockNow, setClockNow] = useState(Date.now)
  const [noteHeights, setNoteHeights] = useState<Record<string, number>>({})
  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const keyboardVisible = useKeyboardState((s) => s.isVisible)
  const c = useColors(),
    dark = useThemeStore((s) => s.isDark),
    ins = useSafeAreaInsets(),
    router = useRouter()
  const noteColors = {
    background: `${MESSAGE_PINK}E6`,
    text: '#111111',
    secondary: '#111111',
    border: `${LOGO_PINK}20`,
  }
  const feed = useEvents('', 'dating'),
    favorites = useFavorites(),
    [viewMode, setViewMode] = useState<'card' | 'list'>('list')
  useEffect(() => {
    if (!hasNativeAds()) return
    const ads = require('@/lib/ads') as typeof import('@/lib/ads')
    ads.warmNativeAdPool(ads.getFeedNativeAdUnitId(), 'feed')
  }, [])
  const listData = useMemo(() => {
    const rows: ({ type: 'event'; event: (typeof feed.events)[number]; key: string } | { type: 'ad'; key: string; adIndex: number })[] = []
    const first = viewMode === 'card' ? 1 : 3
    const interval = viewMode === 'card' ? 3 : 8
    let adIndex = 0
    feed.events.forEach((event, i) => {
      rows.push({ type: 'event', event, key: event.id })
      if (i >= first - 1 && (i - first + 1) % interval === 0 && i < feed.events.length - 1)
        rows.push({ type: 'ad', key: `ad-${i}`, adIndex: adIndex++ })
    })
    if (feed.events.length >= 2 && !adIndex) rows.push({ type: 'ad', key: 'ad-tail', adIndex: 0 })
    return rows
  }, [feed.events, viewMode])
  const [filterOpen, setFilterOpen] = useState(false)
  const [notes, setNotes] = useState<Note[]>([]),
    [blocked, setBlocked] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState(false),
    [draft, setDraft] = useState(''),
    [busy, setBusy] = useState(false)
  const [agreeOpen, setAgreeOpen] = useState(false)
  const [noteError, setNoteError] = useState(''),
    [reportId, setReportId] = useState<string | null>(null)
  const [inputFocused, setInputFocused] = useState(false)
  const setUpdateBlocked = useStartupStore((s) => s.setUpdateBlocked)
  useEffect(() => {
    setUpdateBlocked(inputFocused || draft.length > 0 || busy || agreeOpen || filterOpen || reportId !== null)
  }, [inputFocused, draft, busy, agreeOpen, filterOpen, reportId, setUpdateBlocked])
  useEffect(() => () => setUpdateBlocked(false), [setUpdateBlocked])
  const loadingNotes = useRef(false),
    cursor = useRef<Note | null>(null),
    hasMore = useRef(true),
    sending = useRef(false)
  const loadNotes = useCallback(async (more = false) => {
    if (loadingNotes.current || (more && !hasMore.current)) return
    loadingNotes.current = true
    try {
      const list = await getBlockedAuthors()
      setBlocked(new Set(list.map((x) => x.key)))
      const last = cursor.current
      const r = await call({
        action: 'listHomeMessages',
        ...(more && last
          ? { before: { at: last.created_at, id: last.id } }
          : {}),
      })
      if (r.error) {
        setNoteError(r.error)
        return
      }
      const rows: Note[] = r.messages ?? []
      cursor.current = rows.at(-1) ?? null
      hasMore.current = rows.length === 30
      setNotes((prev) =>
        more
          ? [...prev, ...rows.filter((n) => !prev.some((p) => p.id === n.id))]
          : rows,
      )
      setNoteError('')
    } catch {
      setNoteError('글을 불러오지 못했습니다. 눌러서 다시 시도해주세요.')
    } finally {
      loadingNotes.current = false
    }
  }, [])
  useFocusEffect(
    useCallback(() => {
      void loadNotes()
    }, [loadNotes]),
  )
  const submit = async () => {
    if (!draft.trim() || sending.current) return
    if (!(await AsyncStorage.getItem(AGREEMENT))) {
      setAgreeOpen(true)
      return
    }
    sending.current = true
    setBusy(true)
    try {
      const r = await call({
        action: 'createHomeMessage',
        content: draft.trim(),
      })
      if (r.error) Alert.alert('등록하지 못했습니다', r.error)
      else {
        setDraft('')
        Keyboard.dismiss()
        await loadNotes()
      }
    } catch {
      Alert.alert('등록하지 못했습니다', '연결을 확인한 뒤 다시 시도해주세요.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  const act = (n: Note) =>
    Alert.alert('글 관리', n.content, [
      { text: '취소', style: 'cancel' },
      ...(n.mine
        ? [
            {
              text: '삭제',
              style: 'destructive' as const,
              onPress: async () => {
                setBusy(true)
                try {
                  const r = await deletePost(n.id)
                  if ('error' in r) Alert.alert('삭제하지 못했습니다', r.error)
                  else await loadNotes()
                } finally {
                  setBusy(false)
                }
              },
            },
          ]
        : [
            { text: '신고', onPress: () => setReportId(n.id) },
            {
              text: '작성자 차단',
              style: 'destructive' as const,
              onPress: async () => {
                setBusy(true)
                try {
                  await blockAuthor(n.owner_token, n.content.slice(0, 50))
                  setBlocked((prev) => new Set([...prev, n.owner_token]))
                } finally {
                  setBusy(false)
                }
              },
            },
          ]),
    ])
  const visible = notes.filter((n) => !blocked.has(n.owner_token))
  const messageListHeight = Math.min(
    360,
    visible
      .slice(0, 10)
      .reduce((height, n) => height + (noteHeights[n.id] ?? 28), 0),
  )
  const refresh = async () => {
    await Promise.all([feed.refetch(), loadNotes()])
  }
  const EventRow = viewMode === 'card' ? EventCard : EventListItem
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: c.background }}
      behavior="padding"
    >
      <View
        style={{
          paddingTop: ins.top,
          paddingHorizontal: 20,
          height: ins.top + 62,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Image
          accessibilityLabel="소개팅모아"
          source={require('../assets/logo-dating-wordmark.png')}
          onLoadEnd={() => useStartupStore.getState().markLogoLoaded()}
          resizeMode="contain"
          style={{ width: Math.round((28 * 1042) / 231), height: 28 }}
        />
        <Pressable
          accessibilityLabel="설정"
          onPress={() => router.push('/settings')}
          hitSlop={12}
          style={{ padding: 8 }}
        >
          <Ionicons name="settings-outline" size={22} color={c.textPrimary} />
        </Pressable>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ paddingTop: 52 }}>
          <DatingFilters
            onOpen={() => setFilterOpen(true)}
            viewMode={viewMode}
            setViewMode={setViewMode}
          />
        </View>
        <FlatList
          data={listData}
          removeClippedSubviews={false}
          keyExtractor={(item) => item.key}
          contentContainerStyle={{ paddingBottom: 14 }}
          renderItem={({ item }) => {
            if (item.type === 'ad') return <AdListItem variant={item.adIndex % 2 === 0 ? 'thumb' : 'wide'} />
            const event = item.event
            return <EventRow
              event={event}
              isFavorite={favorites.favoriteIds.has(event.id)}
              onToggleFavorite={() => favorites.toggle(event.id)}
              onPress={() => router.push(`/event/${event.id}`)}
            />
          }}
          onEndReached={() => {
            if (feed.hasMore) feed.loadMore()
          }}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={false}
              onRefresh={refresh}
              tintColor={c.primary}
            />
          }
          ListHeaderComponent={<BannerCarousel menu="dating" />}
          ListEmptyComponent={
            <View style={{ padding: 42, alignItems: 'center' }}>
              {feed.loading ? (
                <AppSpinner />
              ) : (
                <Text style={{ color: c.textSecondary }}>
                  {feed.error || '조건에 맞는 소개팅 일정이 없습니다'}
                </Text>
              )}
            </View>
          }
          ListFooterComponent={feed.loadingMore ? <AppSpinner /> : null}
        />
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 16,
            right: 16,
            borderRadius: 14,
            overflow: 'hidden',
            backgroundColor: noteColors.background,
          }}
        >
          <View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                minHeight: 42,
                paddingLeft: 12,
              }}
            >
              <Pressable
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  gap: 8,
                  alignItems: 'center',
                }}
                onPress={() =>
                  noteError ? loadNotes() : setExpanded(!expanded)
                }
                onLongPress={() => visible[0] && act(visible[0])}
              >
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontSize: 13, color: noteColors.text }}
                >
                  {noteError ||
                    (!expanded ? visible[0]?.content : '오늘 한마디') ||
                    '아직 올라온 글이 없어요'}
                </Text>
                {!expanded && visible[0] && (
                  <Text style={{ fontSize: 10, color: noteColors.secondary }}>
                    {stamp(visible[0].created_at, clockNow)}
                  </Text>
                )}
              </Pressable>
              <Pressable
                accessibilityLabel={expanded ? '글 접기' : '글 펼치기'}
                accessibilityState={{ expanded }}
                onPress={() => setExpanded(!expanded)}
                style={{ padding: 12 }}
              >
                <Ionicons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={17}
                  color={noteColors.secondary}
                />
              </Pressable>
            </View>
            {expanded && (
              <ScrollView
                style={{ maxHeight: messageListHeight }}
                showsVerticalScrollIndicator={false}
                onScroll={({ nativeEvent: n }) => {
                  if (
                    n.layoutMeasurement.height + n.contentOffset.y >=
                    n.contentSize.height - 60
                  )
                    void loadNotes(true)
                }}
                scrollEventThrottle={100}
                onContentSizeChange={(_, height) => {
                  if (height < 360 && hasMore.current) void loadNotes(true)
                }}
              >
                {visible.map((n) => (
                  <Pressable
                    key={n.id}
                    onLayout={({ nativeEvent: { layout } }) =>
                      setNoteHeights((previous) =>
                        previous[n.id] === layout.height
                          ? previous
                          : { ...previous, [n.id]: layout.height },
                      )
                    }
                    onPress={() => act(n)}
                    onLongPress={() => act(n)}
                    accessibilityHint="길게 눌러 글 관리"
                    style={{
                      minHeight: 28,
                      paddingVertical: 4,
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      paddingHorizontal: 12,
                      borderTopWidth: 0.5,
                      borderColor: noteColors.border,
                      gap: 8,
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 13,
                        lineHeight: 18,
                        color: noteColors.text,
                      }}
                    >
                      {n.content}
                    </Text>
                    <Text
                      style={{
                        fontSize: 10,
                        lineHeight: 18,
                        color: noteColors.secondary,
                      }}
                    >
                      {stamp(n.created_at, clockNow)}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </View>
      <View
        style={{
          paddingHorizontal: 16,
          paddingTop: 10,
          paddingBottom: keyboardVisible ? 10 : Math.max(ins.bottom, 10),
          borderTopWidth: 1,
          borderColor: c.border,
          backgroundColor: c.background,
          flexDirection: 'row',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <TextInput
          accessibilityLabel="공개 글 입력"
          value={draft}
          onChangeText={setDraft}
          maxLength={300}
          onFocus={() => setInputFocused(true)}
          onBlur={() => setInputFocused(false)}
          placeholder="오늘 한마디"
          placeholderTextColor={c.textTertiary}
          style={{
            flex: 1,
            height: 46,
            borderRadius: 24,
            paddingHorizontal: 16,
            backgroundColor: c.surface,
            color: c.textPrimary,
            fontSize: 14,
          }}
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
        />
        <Pressable
          accessibilityLabel="글 발송"
          disabled={!draft.trim() || busy}
          onPress={() => void submit()}
          style={{
            backgroundColor: c.primary,
            opacity: draft.trim() ? 1 : 0.4,
            borderRadius: 23,
            width: 46,
            height: 46,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="arrow-up" size={24} color="white" />
        </Pressable>
      </View>
      <FilterSheet visible={filterOpen} onClose={() => setFilterOpen(false)} />
      <ReportSheet
        visible={!!reportId}
        reviewId={null}
        board={reportId ? { type: 'post', id: reportId } : null}
        onClose={() => setReportId(null)}
        onReported={() => {
          setReportId(null)
          void loadNotes()
          Alert.alert('신고가 접수되었습니다', '확인 후 조치하겠습니다.')
        }}
      />
      <Modal
        visible={agreeOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAgreeOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'center',
            padding: 24,
          }}
        >
          <View
            style={{
              backgroundColor: c.surface,
              borderRadius: 20,
              padding: 24,
              gap: 18,
            }}
          >
            <Text
              style={{ color: c.textPrimary, fontSize: 19, fontWeight: '700' }}
            >
              공개 글 작성 안내
            </Text>
            <Text style={{ color: c.textSecondary, lineHeight: 23 }}>
              만 19세 이상만 이용할 수 있습니다. 남긴 글은 누구나 볼 수
              있습니다. 욕설·광고·개인정보 게시를 금지하며 신고에 따라 글 숨김
              또는 이용 제한이 적용됩니다.
            </Text>
            <View style={{ flexDirection: 'row', gap: 20 }}>
              <Pressable
                onPress={() => {
                  setAgreeOpen(false)
                  router.push('/terms')
                }}
              >
                <Text style={{ color: c.primary }}>이용약관</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setAgreeOpen(false)
                  router.push('/privacy')
                }}
              >
                <Text style={{ color: c.primary }}>개인정보처리방침</Text>
              </Pressable>
            </View>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'flex-end',
                gap: 24,
              }}
            >
              <Pressable onPress={() => setAgreeOpen(false)}>
                <Text style={{ color: c.textSecondary, padding: 8 }}>취소</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await AsyncStorage.setItem(AGREEMENT, 'yes')
                  setAgreeOpen(false)
                  void submit()
                }}
              >
                <Text
                  style={{ color: c.primary, fontWeight: '700', padding: 8 }}
                >
                  동의하고 작성
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <LoadingOverlay visible={busy} />
    </KeyboardAvoidingView>
  )
}
