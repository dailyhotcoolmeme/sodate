import { useMemo } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useColors } from '@/hooks/useColors'
import { useFilter } from '@/hooks/useFilter'
import { useRegions } from '@/hooks/useRegions'
import { useCompanies } from '@/hooks/useCompanies'
import { useFilterStore, useFilterHydrated } from '@/stores/filterStore'
import { REGION_GROUP_ORDER, regionGroupKey } from '@/constants/chipGroups'
import { AGE_GROUP_FILTERS } from '@/constants/ageGroups'
import { DAY_OPTIONS, TIME_SLOTS } from '@/constants/filters'
const SORT_OPTIONS = [
  { id: 'date', label: '날짜순' },
  { id: 'price_low', label: '가격 낮은순' },
  { id: 'price_high', label: '가격 높은순' },
] as const
// Original Moit region/age/active-filter/sort rows, kept in one fixed header.
export default function DatingFilters({
  onOpen,
  viewMode,
  setViewMode,
}: {
  onOpen: () => void
  viewMode: 'card' | 'list'
  setViewMode: (v: 'card' | 'list') => void
}) {
  const colors = useColors()
  const setFilterVisible = (_: boolean) => onOpen()
  const {
    regions,
    themes,
    minPrice,
    maxPrice,
    dateStart,
    dateEnd,
    hashtags,
    ageGroups,
    days,
    timeSlots,
    companies,
    ageGroupLabels,
    activeFilterCount,
    regionLabels,
    toggleRegion,
    setRegionsBulk,
    toggleTheme,
    toggleHashtag,
    toggleAgeGroup,
    toggleDay,
    toggleTimeSlot,
    toggleCompany,
    resetFilters,
  } = useFilter()
  const regionOptions = useRegions('dating')
  const filterHydrated = useFilterHydrated() // persist 로드 완료 전엔 필터칩 렌더 보류(깜빡임 방지)

  // 홈 지역 빠른탭 = 군(강남권·강북권·강서권·경기·인천·충청·호남·경북·경남·기타) 순서
  const regionGroupChips = useMemo(() => {
    const buckets: Record<string, string[]> = {}
    for (const r of regionOptions)
      (buckets[regionGroupKey(r.label)] ??= []).push(r.id)
    return REGION_GROUP_ORDER.filter((g) => buckets[g.key]?.length).map(
      (g) => ({ key: g.key, ids: buckets[g.key] }),
    )
  }, [regionOptions])
  const companyOptions = useCompanies('dating')
  const { sortBy, setSortBy, excludeClosed, setExcludeClosed } =
    useFilterStore()

  const handleRegionGroupToggle = (_: string, ids: string[], active: boolean) =>
    setRegionsBulk(ids, !active)
  const handleAgeGroupChange = toggleAgeGroup
  const handleSortChange = setSortBy
  const styles = useMemo(
    () =>
      StyleSheet.create({
        regionScroll: {
          height: 34,
          marginBottom: 2,
          flexDirection: 'row',
          alignItems: 'center',
        },
        // 지역 칩과 같은 모양이어야 한다 — 여백·글자 값은 regionChip/regionChipText 를
        // 그대로 쓰고, 여기서는 줄 끝에 놓기 위한 것만 더한다(2026-07-31 오너 지적).
        filterBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          marginRight: 16,
          marginLeft: 4,
        },
        filterBtnBadge: {
          minWidth: 15,
          height: 15,
          paddingHorizontal: 3,
          borderRadius: 8,
          backgroundColor: colors.primary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        filterBtnBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
        regionRow: {
          paddingHorizontal: 16,
          alignItems: 'center',
          gap: 6,
        },
        regionChip: {
          paddingHorizontal: 14,
          paddingVertical: 5,
          borderRadius: 18,
          backgroundColor: colors.surfaceHigh,
          borderWidth: 1,
          borderColor: colors.border,
        },
        regionChipActive: {
          backgroundColor: colors.primary,
          borderColor: colors.primary,
        },
        regionChipText: {
          fontSize: 13,
          color: colors.textSecondary,
          fontWeight: '500',
        },
        regionChipTextActive: {
          color: '#fff',
          fontWeight: '700',
        },
        // 테마 칩
        ageGroupScroll: {
          height: 34,
          marginBottom: 2,
        },
        ageGroupRow: {
          paddingHorizontal: 16,
          alignItems: 'center',
          gap: 6,
        },
        ageGroupChip: {
          paddingHorizontal: 13,
          paddingVertical: 5,
          borderRadius: 18,
          backgroundColor: colors.surfaceHigh,
          borderWidth: 1,
          borderColor: colors.border,
        },
        ageGroupChipActive: {
          backgroundColor: colors.primary,
          borderColor: colors.primary,
        },
        ageGroupChipText: {
          fontSize: 13,
          color: colors.textSecondary,
          fontWeight: '500',
        },
        ageGroupChipTextActive: {
          color: '#fff',
          fontWeight: '700',
        },
        // 활성 필터
        activeFilterRow: {
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: 16,
          paddingRight: 8,
          paddingVertical: 6,
          gap: 8,
        },
        activeChip: {
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.primary + '22',
          borderRadius: 14,
          paddingHorizontal: 10,
          paddingVertical: 5,
          borderWidth: 1,
          borderColor: colors.primary + '44',
        },
        activeChipText: {
          fontSize: 12,
          color: colors.primary,
          fontWeight: '600',
        },
        resetBtn: {
          paddingHorizontal: 8,
          paddingVertical: 4,
        },
        resetText: {
          fontSize: 12,
          color: colors.textSecondary,
        },
        // 결과 수 + 정렬
        resultRow: {
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: 16,
          paddingRight: 4,
          paddingVertical: 6,
        },
        sortRow: {
          gap: 6,
          alignItems: 'center',
          paddingRight: 12,
        },
        sortChip: {
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: 'transparent',
        },
        sortChipActive: {
          backgroundColor: '#FF6B9D18',
          borderColor: colors.primary,
        },
        sortChipText: {
          fontSize: 12,
          color: colors.textTertiary,
          fontWeight: '500',
        },
        sortChipTextActive: {
          color: colors.primary,
          fontWeight: '700',
        },
        // 마감제외 체크칩 — 비활성은 체크박스 때문에 넓어보이지 않게 왼쪽 여백 축소(2).
        excludeChip: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingLeft: 2,
        },
        // 활성(체크)일 때만 테두리가 생기므로 왼쪽 패딩을 오른쪽(10)과 동일하게 → 테두리가 체크박스에 붙지 않음
        excludeChipActive: {
          backgroundColor: '#FF6B9D18',
          borderColor: colors.primary,
          paddingLeft: 10,
        },
        checkbox: {
          width: 15,
          height: 15,
          borderRadius: 4,
          borderWidth: 1.5,
          borderColor: colors.textTertiary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        checkboxOn: {
          borderColor: colors.primary,
          backgroundColor: colors.primary,
        },
        viewToggle: {
          flexDirection: 'row',
          gap: 2,
          marginLeft: 6,
          marginRight: 4,
        },
        viewBtn: {
          width: 30,
          height: 28,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 6,
        },
        viewBtnActive: {
          backgroundColor: colors.surfaceHigh,
        },
      }),
    [colors],
  )
  const activeChips: { label: string; onRemove: () => void }[] = []
  // 지역: 완전히 선택된 군은 군 이름 하나로 묶어 표시, 나머지는 개별
  const _remainRegions = new Set(regions)
  for (const g of regionGroupChips) {
    if (g.ids.every((id) => _remainRegions.has(id))) {
      activeChips.push({
        label: g.key,
        onRemove: () => setRegionsBulk(g.ids, false),
      })
      g.ids.forEach((id) => _remainRegions.delete(id))
    }
  }
  _remainRegions.forEach((r) =>
    activeChips.push({ label: r, onRemove: () => toggleRegion(r) }),
  )
  hashtags.forEach((t) =>
    activeChips.push({ label: t, onRemove: () => toggleHashtag(t) }),
  )
  ageGroups.forEach((id) => {
    const label = AGE_GROUP_FILTERS.find((a) => a.id === id)?.label ?? id
    activeChips.push({ label, onRemove: () => toggleAgeGroup(id) })
  })
  days.forEach((d) => {
    const label = (DAY_OPTIONS.find((o) => o.id === d)?.label ?? '') + '요일'
    activeChips.push({ label, onRemove: () => toggleDay(d) })
  })
  timeSlots.forEach((s) => {
    const label = TIME_SLOTS.find((o) => o.id === s)?.label ?? s
    activeChips.push({ label, onRemove: () => toggleTimeSlot(s) })
  })
  companies.forEach((id) => {
    // 업체명이 아직 해석 안 됐으면(캐시·DB 미로드) UUID를 칩으로 노출하지 말고 생략.
    // 캐시 우선(useCompanies)이라 거의 즉시 이름으로 뜨고, 미해석 순간에도 코드가 안 보임.
    const name = companyOptions.find((c) => c.id === id)?.name
    if (!name) return
    activeChips.push({ label: name, onRemove: () => toggleCompany(id) })
  })
  if (minPrice !== null || maxPrice !== null) {
    const won = (n: number) => `${(n / 10000).toFixed(0)}만원`
    const priceLabel =
      minPrice !== null && maxPrice !== null
        ? `${won(minPrice)}~${won(maxPrice)}`
        : minPrice !== null
          ? `${won(minPrice)} 이상`
          : `${won(maxPrice!)} 이하`
    activeChips.push({
      label: priceLabel,
      onRemove: () => {
        useFilterStore.getState().setMinPrice(null)
        useFilterStore.getState().setMaxPrice(null)
      },
    })
  }
  if (dateStart && dateEnd) {
    const fmt = (d: string) => d.slice(5).replace('-', '.')
    activeChips.push({
      label: `${fmt(dateStart)}~${fmt(dateEnd)}`,
      onRemove: () => useFilterStore.getState().setDateRange(null, null),
    })
  }

  return (
    <View style={{ backgroundColor: colors.background, paddingTop: 6 }}>
      <View>
        <View style={styles.regionScroll}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.regionRow}
            style={{ flex: 1 }}
          >
            {filterHydrated &&
              regionGroupChips.map((g) => {
                const active = g.ids.every((id) => regions.includes(id))
                return (
                  <TouchableOpacity
                    key={g.key}
                    style={[
                      styles.regionChip,
                      active && styles.regionChipActive,
                    ]}
                    onPress={() =>
                      handleRegionGroupToggle(g.key, g.ids, active)
                    }
                  >
                    <Text
                      style={[
                        styles.regionChipText,
                        active && styles.regionChipTextActive,
                      ]}
                    >
                      {g.key}
                    </Text>
                  </TouchableOpacity>
                )
              })}
          </ScrollView>
          {/* 필터는 톱바에서 여기로 내려왔다. 톱바는 로고·소개팅/커뮤니티·메뉴만 둔다
          (2026-07-31 오너 확정). 지역 칩과 같은 줄 오른쪽 끝. */}
          <TouchableOpacity
            style={[styles.regionChip, styles.filterBtn]}
            onPress={() => setFilterVisible(true)}
            activeOpacity={0.8}
          >
            <Ionicons
              name="funnel-outline"
              size={13}
              color={colors.textSecondary}
            />
            <Text style={styles.regionChipText}>필터</Text>
            {activeFilterCount > 0 && (
              <View style={styles.filterBtnBadge}>
                <Text style={styles.filterBtnBadgeText}>
                  {activeFilterCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* ── 나이대 필터 칩 ── */}
        <View style={styles.ageGroupScroll}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.ageGroupRow}
            style={{ flex: 1 }}
          >
            {AGE_GROUP_FILTERS.map((ag) => (
              <TouchableOpacity
                key={ag.id}
                style={[
                  styles.ageGroupChip,
                  ageGroups.includes(ag.id) && styles.ageGroupChipActive,
                ]}
                onPress={() => handleAgeGroupChange(ag.id)}
              >
                <Text
                  style={[
                    styles.ageGroupChipText,
                    ageGroups.includes(ag.id) && styles.ageGroupChipTextActive,
                  ]}
                >
                  {ag.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </View>

      {/* ── 활성 필터 칩 + 초기화 ── */}
      {activeChips.length > 0 && (
        <View style={styles.activeFilterRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingRight: 8 }}
          >
            {activeChips.map((chip, i) => (
              <TouchableOpacity
                key={i}
                style={styles.activeChip}
                onPress={chip.onRemove}
              >
                <Text style={styles.activeChipText}>{chip.label}</Text>
                <Ionicons
                  name="close"
                  size={11}
                  color={colors.primary}
                  style={{ marginLeft: 4 }}
                />
              </TouchableOpacity>
            ))}
          </ScrollView>
          <TouchableOpacity
            onPress={() => {
              resetFilters()
            }}
            style={styles.resetBtn}
          >
            <Text style={styles.resetText}>초기화</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* ── 결과 수 + 정렬 + 뷰 토글 ── */}
      <View style={styles.resultRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sortRow}
          style={{ flex: 1 }}
        >
          {SORT_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt.id}
              style={[
                styles.sortChip,
                sortBy === opt.id && styles.sortChipActive,
              ]}
              onPress={() => handleSortChange(opt.id)}
            >
              <Text
                style={[
                  styles.sortChipText,
                  sortBy === opt.id && styles.sortChipTextActive,
                ]}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
          {/* 마감제외 체크칩 — 가격높은순 옆. is_closed 이벤트 숨김 */}
          <TouchableOpacity
            style={[
              styles.sortChip,
              styles.excludeChip,
              excludeClosed && styles.excludeChipActive,
            ]}
            onPress={() => setExcludeClosed(!excludeClosed)}
          >
            <View style={[styles.checkbox, excludeClosed && styles.checkboxOn]}>
              {excludeClosed && (
                <Ionicons name="checkmark-sharp" size={11} color="#fff" />
              )}
            </View>
            <Text
              style={[
                styles.sortChipText,
                excludeClosed && styles.sortChipTextActive,
              ]}
            >
              마감제외
            </Text>
          </TouchableOpacity>
        </ScrollView>
        <View style={styles.viewToggle}>
          <TouchableOpacity
            style={[
              styles.viewBtn,
              viewMode === 'card' && styles.viewBtnActive,
            ]}
            onPress={() => setViewMode('card')}
          >
            <Ionicons
              name="grid-outline"
              size={18}
              color={
                viewMode === 'card' ? colors.textPrimary : colors.textTertiary
              }
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.viewBtn,
              viewMode === 'list' && styles.viewBtnActive,
            ]}
            onPress={() => setViewMode('list')}
          >
            <Ionicons
              name="list-outline"
              size={18}
              color={
                viewMode === 'list' ? colors.textPrimary : colors.textTertiary
              }
            />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  )
}
