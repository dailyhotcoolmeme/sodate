import React from 'react'
import { render, fireEvent, act, within } from '@testing-library/react-native'
import ParticipationGate from '../components/ParticipationGate'
import { koreaDay, isParticipationUnlocked, nextKoreaDay } from '../lib/participation'
jest.mock('@/hooks/useColors', () => ({ useColors: () => require('../constants/colors').LightColors }))
jest.mock('@/lib/supabase', () => ({ supabase: {} }))
jest.mock('@/components/AppSpinner', () => () => null)
jest.mock('@/components/LoadingOverlay', () => () => null)
jest.mock('@/components/BoardComposer', () => ({onSent,submitLabel}:any) => { const {Text}=require('react-native');return <Text onPress={onSent}>{submitLabel}</Text> })
const state:any={day:koreaDay(),requiresFirstPost:false,unlocked:false,question:{id:'q',question:'첫 만남은?',options:[{id:'a',label:'카페'},{id:'b',label:'식사'}]}}
it('requires an actual post for the first participation and does not expose voting as a bypass',()=>{
 const post=jest.fn(),vote=jest.fn(),screen=render(<ParticipationGate status={{...state,requiresFirstPost:true}} loading={false} error="" onRefresh={jest.fn()} onVote={vote} onPosted={post}/>);
 expect(screen.queryByText('투표')).toBeNull();expect(vote).not.toHaveBeenCalled();fireEvent.press(screen.getByText('등록하고 소개팅 더 보기'));expect(post).toHaveBeenCalledTimes(1);
 expect(screen.queryByText(/이모지만 남겨도/)).toBeNull();expect(screen.queryByText(/커뮤니티에도 공개/)).toBeNull();
})
it('sends the selected daily vote only once and permits choosing the post alternative',async()=>{
 let finish:any;const vote=jest.fn(()=>new Promise<boolean>(r=>{finish=r}));const screen=render(<ParticipationGate status={state} loading={false} error="" onRefresh={jest.fn()} onVote={vote} onPosted={jest.fn()}/>);
 const tabs=screen.getAllByRole('tab');expect(within(tabs[0]).getByText('오늘 한마디')).toBeTruthy();expect(tabs[0].props.accessibilityState.selected).toBe(true);expect(within(tabs[1]).getByText('투표')).toBeTruthy();expect(screen.getByText('짧게 한마디만 남겨주세요')).toBeTruthy();expect(screen.queryByText('소개팅이 더 있어요')).toBeNull();expect(screen.queryByText(state.question.question)).toBeNull();fireEvent.press(screen.getByText('투표'));expect(screen.getByText('이것 하나만 골라주세요')).toBeTruthy();
 fireEvent.press(screen.getByLabelText('투표하고 더보기'));expect(vote).not.toHaveBeenCalled();fireEvent.press(screen.getByLabelText('카페'));fireEvent.press(screen.getByLabelText('투표하고 더보기'));fireEvent.press(screen.getByLabelText('투표하고 더보기'));expect(vote).toHaveBeenCalledTimes(1);expect(vote).toHaveBeenCalledWith('a');await act(async()=>finish(false));
 fireEvent.press(screen.getByText('오늘 한마디'));expect(screen.getByText('등록하고 소개팅 더 보기')).toBeTruthy();
})
it('keeps an unverified device locked with a retry path rather than treating network errors as participation',()=>{
 const retry=jest.fn(),screen=render(<ParticipationGate status={null} loading={false} error="연결 오류" onRefresh={retry} onVote={jest.fn()} onPosted={jest.fn()}/>);
 expect(screen.getByText('연결 오류')).toBeTruthy();fireEvent.press(screen.getByText('다시 확인'));expect(retry).toHaveBeenCalledTimes(1);expect(screen.queryByText('등록하고 소개팅 더 보기')).toBeNull();
})
it('uses the Korean calendar day and expires a successful participation at Korean midnight',()=>{
 expect(koreaDay(Date.parse('2026-12-10T14:59:59Z'))).toBe('2026-12-10');expect(koreaDay(Date.parse('2026-12-10T15:00:00Z'))).toBe('2026-12-11');
 expect(nextKoreaDay(Date.parse('2026-12-10T14:59:59Z'))).toBe(Date.parse('2026-12-10T15:00:00Z'));
 expect(isParticipationUnlocked({...state,day:'2026-12-10',unlocked:true},Date.parse('2026-12-10T14:59:59Z'))).toBe(true);
 expect(isParticipationUnlocked({...state,day:'2026-12-10',unlocked:true},Date.parse('2026-12-10T15:00:00Z'))).toBe(false);expect(isParticipationUnlocked(null)).toBe(false);
})
it('does not ask for a second post when a saved post is waiting for confirmation',()=>{
 const screen=render(<ParticipationGate status={{...state,requiresFirstPost:true}} loading={false} error="확인 실패" postPending onRefresh={jest.fn()} onVote={jest.fn()} onPosted={jest.fn()}/>);
 expect(screen.getByText('등록한 한마디 확인 중')).toBeTruthy();expect(screen.queryByText('등록하고 소개팅 더 보기')).toBeNull();expect(screen.getByText('참여 상태 다시 확인')).toBeTruthy();
})
it('keeps participation available after unlocking and preserves the recorded daily vote',()=>{
 const vote=jest.fn(),screen=render(<ParticipationGate status={{...state,unlocked:true,voteOptionId:'a'}} requiresUnlock={false} loading={false} error="" onRefresh={jest.fn()} onVote={vote} onPosted={jest.fn()}/>);
 expect(screen.getByText('익명으로 남기기')).toBeTruthy();fireEvent.press(screen.getByText('투표'));expect(screen.getByText('오늘 투표 완료')).toBeTruthy();fireEvent.press(screen.getByLabelText('식사'));fireEvent.press(screen.getByLabelText('오늘 투표 완료'));expect(vote).not.toHaveBeenCalled();
})
