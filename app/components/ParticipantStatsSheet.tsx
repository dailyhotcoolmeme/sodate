import { Text } from '@/components/AppTypography'
import AppPopup from './AppPopup'
import React from 'react'
import { View, StyleSheet } from 'react-native'
import { useColors } from '@/hooks/useColors'
import type { ParticipantStats, ParticipantPerson } from '@/types/database.types'

interface Props {
  visible: boolean
  onClose: () => void
  stats: ParticipantStats
}

function formatPerson(p: ParticipantPerson): string {
  const parts: string[] = []
  if (p.birth_year) {
    parts.push(`${String(p.birth_year).slice(2)}년생`)
  } else if (p.generation) {
    parts.push(p.generation)
  }
  if (p.job) parts.push(p.job)
  if (p.height) parts.push(`${p.height}cm`)
  return parts.join(' · ')
}

export default function ParticipantStatsSheet({ visible, onClose, stats }: Props) {
  const colors = useColors()
  const closeSheet = onClose

  const styles = StyleSheet.create({
    scrollContent: {
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 8,
    },
    genderSection: {
      marginBottom: 20,
    },
    genderHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 12,
    },
    genderIcon: {
      fontSize: 20,
    },
    genderTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    personRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 9,
      paddingHorizontal: 14,
      backgroundColor: colors.surfaceHigh,
      borderRadius: 10,
      marginBottom: 6,
    },
    bullet: {
      width: 6,
      height: 6,
      borderRadius: 3,
      marginRight: 10,
    },
    personText: {
      fontSize: 14,
      color: colors.textSecondary,
      fontWeight: '500',
      flex: 1,
    },
    emptyText: {
      fontSize: 13,
      color: colors.textTertiary,
      textAlign: 'center',
      paddingVertical: 12,
    },
    divider: {
      height: 1,
      backgroundColor: colors.divider,
      marginVertical: 4,
      marginHorizontal: -20,
    },
    statsRow: {
      flexDirection: 'row',
      gap: 12,
      marginBottom: 20,
    },
    statBox: {
      flex: 1,
      backgroundColor: colors.surfaceHigh,
      borderRadius: 12,
      padding: 14,
      alignItems: 'center',
      gap: 4,
    },
    statLabel: {
      fontSize: 12,
      color: colors.textTertiary,
      fontWeight: '500',
    },
    statValue: {
      fontSize: 20,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    statUnit: {
      fontSize: 11,
      color: colors.textTertiary,
    },
  })

  const maleBulletColor = '#5B8BF5'
  const femaleBulletColor = '#FF6B9D'

  const hasStats =
    (stats.male && stats.male.length > 0) ||
    (stats.female && stats.female.length > 0) ||
    stats.total_count !== undefined

  return (
    <AppPopup visible={visible} scroll title="현재 참가자 현황" onClose={closeSheet}
      cardStyle={{ paddingHorizontal: 0, paddingTop: 0 }}>
      <View style={styles.scrollContent}>
            {/* 요약 통계 (있을 경우) */}
            {(stats.total_count !== undefined ||
              stats.seats_left_male !== undefined ||
              stats.seats_left_female !== undefined) && (
              <View style={styles.statsRow}>
                {stats.total_count !== undefined && (
                  <View style={styles.statBox}>
                    <Text style={styles.statLabel}>총 참가자</Text>
                    <Text style={styles.statValue}>{stats.total_count}</Text>
                    <Text style={styles.statUnit}>명</Text>
                  </View>
                )}
                {stats.seats_left_male !== undefined && (
                  <View style={styles.statBox}>
                    <Text style={[styles.statLabel, { color: maleBulletColor }]}>남성 잔여</Text>
                    <Text style={[styles.statValue, { color: maleBulletColor }]}>
                      {stats.seats_left_male}
                    </Text>
                    <Text style={styles.statUnit}>석</Text>
                  </View>
                )}
                {stats.seats_left_female !== undefined && (
                  <View style={styles.statBox}>
                    <Text style={[styles.statLabel, { color: femaleBulletColor }]}>여성 잔여</Text>
                    <Text style={[styles.statValue, { color: femaleBulletColor }]}>
                      {stats.seats_left_female}
                    </Text>
                    <Text style={styles.statUnit}>석</Text>
                  </View>
                )}
              </View>
            )}

            {/* 남성 참가자 */}
            <View style={styles.genderSection}>
              <View style={styles.genderHeader}>
                <Text style={styles.genderIcon}>👨</Text>
                <Text style={[styles.genderTitle, { color: maleBulletColor }]}>남성 참가자</Text>
              </View>
              {stats.male && stats.male.length > 0 ? (
                stats.male.map((p, i) => (
                  <View key={i} style={styles.personRow}>
                    <View style={[styles.bullet, { backgroundColor: maleBulletColor }]} />
                    <Text style={styles.personText}>{formatPerson(p)}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.emptyText}>참가자 정보가 없습니다</Text>
              )}
            </View>

            <View style={styles.divider} />

            {/* 여성 참가자 */}
            <View style={[styles.genderSection, { marginTop: 20 }]}>
              <View style={styles.genderHeader}>
                <Text style={styles.genderIcon}>👩</Text>
                <Text style={[styles.genderTitle, { color: femaleBulletColor }]}>여성 참가자</Text>
              </View>
              {stats.female && stats.female.length > 0 ? (
                stats.female.map((p, i) => (
                  <View key={i} style={styles.personRow}>
                    <View style={[styles.bullet, { backgroundColor: femaleBulletColor }]} />
                    <Text style={styles.personText}>{formatPerson(p)}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.emptyText}>참가자 정보가 없습니다</Text>
              )}
            </View>
      </View>
    </AppPopup>
  )
}
