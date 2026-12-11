import { Text, TextInput } from '@/components/AppTypography'
import React, { forwardRef, useImperativeHandle, useState } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import { useColors } from '@/hooks/useColors'
import { BIRTH_REGIONS, type FortuneProfile } from '@/lib/loveFortune'
import { useProfileStore } from '@/stores/profileStore'

export type FortuneProfileFormHandle = { submit: () => void }
const FortuneProfileForm = forwardRef<FortuneProfileFormHandle, {
  profile: FortuneProfile | null; busy: boolean; onSave: (value: FortuneProfile) => void; onError: (message: string) => void; onCancel?: () => void; onDelete?: () => void
}>(function FortuneProfileForm({ profile, busy, onSave, onError, onCancel, onDelete }, ref) {
  const colors = useColors(), genderDefault = useProfileStore(s => s.myGender)
  const [birthday, setBirthday] = useState(profile?.birthday.replaceAll('-', '') || '')
  const [gender, setGender] = useState(profile?.gender || genderDefault)
  const [calendar, setCalendar] = useState<FortuneProfile['calendar']>(profile?.calendar || 'solar')
  const [leap, setLeap] = useState(profile?.leapMonth || false), [time, setTime] = useState(profile?.birthTime?.replace(':', '') || '')
  const [region, setRegion] = useState<string | null>(profile?.region || null)
  const choice = (label: string, selected: boolean, onPress: () => void) => <TouchableOpacity key={label} accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} disabled={busy}
    style={[s.choice, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? `${colors.primary}14` : colors.surface }]}>
    <Text style={{ color: selected ? colors.primaryDark : colors.textPrimary, fontSize: 14 }}>{label}</Text></TouchableOpacity>
  const save = () => {
    if (busy) return
    if (!/^\d{8}$/.test(birthday)) { onError('생년월일 8자리를 입력해주세요.'); return }
    if (!gender) { onError('성별을 선택해주세요.'); return }
    if (time && !/^\d{4}$/.test(time)) { onError('시간은 시·분 4자리로 입력해주세요.'); return }
    onError(''); onSave({ birthday: `${birthday.slice(0, 4)}-${birthday.slice(4, 6)}-${birthday.slice(6)}`, gender, calendar,
      leapMonth: calendar === 'lunar' && leap, birthTime: time ? `${time.slice(0, 2)}:${time.slice(2)}` : null, region })
  }
  useImperativeHandle(ref, () => ({ submit: save }))
  return <View style={s.form}>
    <Text style={[s.label, { color: colors.textPrimary }]}>생년월일 <Text style={{ color: colors.primaryDark }}>필수</Text></Text>
    <TextInput accessibilityLabel="생년월일" placeholder="예: 19960521" placeholderTextColor={colors.textTertiary} value={birthday} keyboardType="number-pad" maxLength={8}
      editable={!busy} underlineColorAndroid="transparent" onChangeText={v => setBirthday(v.replace(/\D/g, ''))} style={[s.input, { color: colors.textPrimary, backgroundColor: colors.surfaceHigh }]} />
    <View style={s.row}>{choice('양력', calendar === 'solar', () => { setCalendar('solar'); setLeap(false) })}{choice('음력', calendar === 'lunar', () => setCalendar('lunar'))}
      {calendar === 'lunar' && choice('윤달', leap, () => setLeap(!leap))}</View>
    <Text style={[s.label, { color: colors.textPrimary }]}>성별 <Text style={{ color: colors.primaryDark }}>필수</Text></Text>
    <View style={s.row}>{choice('남성', gender === 'male', () => setGender('male'))}{choice('여성', gender === 'female', () => setGender('female'))}</View>
      <Text style={[s.label, { color: colors.textPrimary }]}>태어난 시간 <Text style={{ color: colors.textSecondary, fontWeight: '400' }}>선택 · 24시간 기준</Text></Text>
      <Text style={[s.note, { color: colors.textSecondary }]}>태어난 시간과 지역을 입력하면 더 정확하게 풀이할 수 있어요.</Text>
      <TextInput accessibilityLabel="태어난 시간" placeholder="예: 1430" placeholderTextColor={colors.textTertiary} value={time} maxLength={4} keyboardType="number-pad"
        editable={!busy} underlineColorAndroid="transparent" onChangeText={v => setTime(v.replace(/\D/g, ''))} style={[s.input, { color: colors.textPrimary, backgroundColor: colors.surfaceHigh }]} />
      <Text style={[s.label, { color: colors.textPrimary }]}>출생 지역 <Text style={{ color: colors.textSecondary, fontWeight: '400' }}>선택 · 국내</Text></Text>
      <View style={s.regions}>{choice('선택 안 함', region === null, () => setRegion(null))}{BIRTH_REGIONS.map(r => choice(r.label, region === r.id, () => setRegion(r.id)))}</View>
    <Text style={[s.note, { color: colors.textSecondary }]}>출생 정보는 이 기기에만 저장돼요. 조회 시각·점수·풀이 결과는 서비스 운영을 위해 12개월 보관해요.</Text>
    {onCancel && <TouchableOpacity onPress={onCancel} disabled={busy} style={s.textButton}><Text style={{ color: colors.textSecondary }}>돌아가기</Text></TouchableOpacity>}
    {onDelete && <TouchableOpacity onPress={onDelete} disabled={busy} style={s.textButton}><Text style={{ color: colors.error }}>저장 정보 삭제</Text></TouchableOpacity>}
  </View>
})
export default FortuneProfileForm
const s = StyleSheet.create({
  form: { gap: 10, paddingVertical: 12 }, label: { fontSize: 14, fontWeight: '600', marginTop: 6 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, minHeight: 48 }, row: { flexDirection: 'row', gap: 8 },
  choice: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, borderWidth: 1 }, note: { fontSize: 12, lineHeight: 19 },
  regions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, textButton: { alignItems: 'center', padding: 10 },
})
