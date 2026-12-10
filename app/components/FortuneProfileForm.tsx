import React, { useState } from 'react'
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useColors } from '@/hooks/useColors'
import { BIRTH_REGIONS, type FortuneProfile } from '@/lib/loveFortune'
import { useProfileStore } from '@/stores/profileStore'
import FortuneMethodInfo from './FortuneMethodInfo'

export default function FortuneProfileForm({ profile, busy, onSave, onCancel, onDelete }: {
  profile: FortuneProfile | null; busy: boolean; onSave: (value: FortuneProfile) => void; onCancel?: () => void; onDelete?: () => void
}) {
  const colors = useColors(), genderDefault = useProfileStore(s => s.myGender)
  const [birthday, setBirthday] = useState(profile?.birthday.replaceAll('-', '') || '')
  const [gender, setGender] = useState(profile?.gender || genderDefault)
  const [calendar, setCalendar] = useState<FortuneProfile['calendar']>(profile?.calendar || 'solar')
  const [leap, setLeap] = useState(profile?.leapMonth || false), [time, setTime] = useState(profile?.birthTime?.replace(':', '') || '')
  const [region, setRegion] = useState<string | null>(profile?.region || null), [optional, setOptional] = useState(!!profile?.birthTime || !!profile?.region)
  const [error, setError] = useState('')
  const choice = (label: string, selected: boolean, onPress: () => void) => <TouchableOpacity key={label} accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} disabled={busy}
    style={[s.choice, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? `${colors.primary}14` : colors.surface }]}>
    <Text style={{ color: selected ? colors.primaryDark : colors.textPrimary, fontSize: 14 }}>{label}</Text></TouchableOpacity>
  const save = () => {
    if (!/^\d{8}$/.test(birthday)) { setError('생년월일 8자리를 입력해주세요.'); return }
    if (!gender) { setError('성별을 선택해주세요.'); return }
    if (time && !/^\d{4}$/.test(time)) { setError('시간은 시·분 4자리로 입력해주세요.'); return }
    setError(''); onSave({ birthday: `${birthday.slice(0, 4)}-${birthday.slice(4, 6)}-${birthday.slice(6)}`, gender, calendar,
      leapMonth: calendar === 'lunar' && leap, birthTime: time ? `${time.slice(0, 2)}:${time.slice(2)}` : null, region })
  }
  return <View style={s.form}>
    <Text style={[s.intro, { color: colors.textPrimary }]}>내 사주로 보는 오늘의 연애운</Text>
    <Text style={[s.label, { color: colors.textPrimary }]}>생년월일 <Text style={{ color: colors.primaryDark }}>필수</Text></Text>
    <TextInput accessibilityLabel="생년월일" placeholder="예: 19960521" placeholderTextColor={colors.textTertiary} value={birthday} keyboardType="number-pad" maxLength={8}
      editable={!busy} underlineColorAndroid="transparent" onChangeText={v => setBirthday(v.replace(/\D/g, ''))} style={[s.input, { color: colors.textPrimary, backgroundColor: colors.surfaceHigh }]} />
    <View style={s.row}>{choice('양력', calendar === 'solar', () => { setCalendar('solar'); setLeap(false) })}{choice('음력', calendar === 'lunar', () => setCalendar('lunar'))}
      {calendar === 'lunar' && choice('윤달', leap, () => setLeap(!leap))}</View>
    <Text style={[s.label, { color: colors.textPrimary }]}>성별 <Text style={{ color: colors.primaryDark }}>필수</Text></Text>
    <View style={s.row}>{choice('남성', gender === 'male', () => setGender('male'))}{choice('여성', gender === 'female', () => setGender('female'))}</View>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: optional }} onPress={() => setOptional(!optional)} disabled={busy} style={s.optional}>
      <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '600' }}>태어난 시간·지역 <Text style={{ color: colors.textSecondary, fontWeight: '400' }}>선택 {optional ? '⌃' : '⌄'}</Text></Text>
    </TouchableOpacity>
    {optional && <>
      <Text style={[s.note, { color: colors.textSecondary }]}>태어난 시간과 지역을 입력하면 더 정확하게 풀이할 수 있어요.</Text>
      <TextInput accessibilityLabel="태어난 시간" placeholder="24시간 기준, 예: 1430 · 모르면 비워두세요" placeholderTextColor={colors.textTertiary} value={time} maxLength={4} keyboardType="number-pad"
        editable={!busy} underlineColorAndroid="transparent" onChangeText={v => setTime(v.replace(/\D/g, ''))} style={[s.input, { color: colors.textPrimary, backgroundColor: colors.surfaceHigh }]} />
      <Text style={[s.label, { color: colors.textPrimary }]}>출생 지역 (국내)</Text>
      <View style={s.regions}>{choice('선택 안 함', region === null, () => setRegion(null))}{BIRTH_REGIONS.map(r => choice(r.label, region === r.id, () => setRegion(r.id)))}</View>
    </>}
    {!!error && <Text accessibilityRole="alert" style={{ color: colors.error }}>{error}</Text>}
    <Text style={[s.note, { color: colors.textSecondary }]}>입력 정보는 이 기기에만 저장돼요. 공유 카드와 커뮤니티에는 공개되지 않아요.</Text>
    <TouchableOpacity accessibilityRole="button" onPress={save} disabled={busy} style={[s.save, { backgroundColor: colors.primary }]}><Text style={s.saveLabel}>{profile ? '저장하고 연애운 보기' : '오늘의 연애운 보기'}</Text></TouchableOpacity>
    {onCancel && <TouchableOpacity onPress={onCancel} disabled={busy} style={s.textButton}><Text style={{ color: colors.textSecondary }}>돌아가기</Text></TouchableOpacity>}
    {onDelete && <TouchableOpacity onPress={onDelete} disabled={busy} style={s.textButton}><Text style={{ color: colors.error }}>저장 정보 삭제</Text></TouchableOpacity>}
    <FortuneMethodInfo />
  </View>
}
const s = StyleSheet.create({
  form: { gap: 10, paddingVertical: 12 }, intro: { fontSize: 18, fontWeight: '700', marginBottom: 8 }, label: { fontSize: 14, fontWeight: '600', marginTop: 6 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, minHeight: 48 }, row: { flexDirection: 'row', gap: 8 },
  choice: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, borderWidth: 1 }, optional: { paddingVertical: 12 }, note: { fontSize: 12, lineHeight: 19 },
  regions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, save: { borderRadius: 14, alignItems: 'center', paddingVertical: 15, marginTop: 4 },
  saveLabel: { color: '#fff', fontWeight: '700', fontSize: 15 }, textButton: { alignItems: 'center', padding: 10 },
})
