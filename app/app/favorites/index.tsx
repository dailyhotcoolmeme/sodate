import { View, FlatList, RefreshControl, Alert } from 'react-native'
import { useFavoriteEvents, useFavorites } from '@/hooks/useFavorites'
import { useColors } from '@/hooks/useColors'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import SimpleHeader from '@/components/SimpleHeader'
import EventListItem from '@/components/EventListItem'
import AppSpinner from '@/components/AppSpinner'
import { openOutlink } from '@/lib/outlink'
import EmptyState from '@/components/EmptyState'
export default function SavedDating() {
  const c = useColors(),
    ins = useSafeAreaInsets(),
    feed = useFavoriteEvents(),
    fav = useFavorites()
  const events = feed.events.filter((e) => e.event_type === 'dating')
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <SimpleHeader title="찜한 일정" />
      <FlatList
        data={events}
        keyExtractor={(e) => e.id}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: ins.bottom + 20, justifyContent: events.length ? undefined : 'center' }}
        renderItem={({ item }) => (
          <EventListItem
            event={item}
            isFavorite={fav.favoriteIds.has(item.id)}
            onToggleFavorite={() => fav.toggle(item.id)}
            onPress={() =>
              item.source_url
                ? openOutlink(item.source_url)
                : Alert.alert(
                    '연결할 수 없습니다',
                    '신청 링크를 확인하고 있습니다.',
                  )
            }
          />
        )}
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={feed.refetch}
            tintColor={c.primary}
          />
        }
        ListEmptyComponent={
          feed.loading ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <AppSpinner />
            </View>
          ) : (
            <EmptyState
              icon={feed.error ? 'alert-circle-outline' : 'heart-outline'}
              message={feed.error || '찜한 소개팅 일정이 없습니다'}
            />
          )
        }
      />
    </View>
  )
}
