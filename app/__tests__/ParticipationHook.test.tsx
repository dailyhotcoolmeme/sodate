import { renderHook, waitFor, act } from '@testing-library/react-native'
import { useParticipationGate } from '../hooks/useParticipationGate'
import { getParticipationStatus, submitParticipationVote, koreaDay } from '../lib/participation'
jest.mock('expo-router',()=>({useFocusEffect:(effect:any)=>require('react').useEffect(effect,[effect])}))
jest.mock('@/lib/analytics',()=>({track:jest.fn()}))
jest.mock('@/lib/participation',()=>({...jest.requireActual('../lib/participation'),getParticipationStatus:jest.fn(),submitParticipationVote:jest.fn()}))
jest.mock('@/lib/supabase',()=>({supabase:{}}))
const status:any={day:koreaDay(),requiresFirstPost:false,unlocked:false,question:{id:'q',question:'질문',options:[{id:'a',label:'답'}]}}
beforeEach(()=>jest.clearAllMocks())
it('stays locked until a server response confirms today and never unlocks for a failed vote',async()=>{
 ;(getParticipationStatus as jest.Mock).mockResolvedValue(status);(submitParticipationVote as jest.Mock).mockRejectedValue(new Error('투표 저장 실패'));
 const screen=renderHook(()=>useParticipationGate());expect(screen.result.current.locked).toBe(true);await waitFor(()=>expect(screen.result.current.loading).toBe(false));
 await act(async()=>{expect(await screen.result.current.vote('a')).toBe(false)});expect(screen.result.current.locked).toBe(true);expect(screen.result.current.error).toBe('투표 저장 실패');
 ;(submitParticipationVote as jest.Mock).mockResolvedValue({...status,unlocked:true});await act(async()=>{expect(await screen.result.current.vote('a')).toBe(true)});expect(screen.result.current.locked).toBe(false);
})
it('rechecks after posting and offers a retry when confirmation fails without inventing success',async()=>{
 ;(getParticipationStatus as jest.Mock).mockResolvedValueOnce({...status,requiresFirstPost:true}).mockRejectedValueOnce(new Error('확인 실패')).mockResolvedValue({...status,unlocked:true});
 const screen=renderHook(()=>useParticipationGate());await waitFor(()=>expect(screen.result.current.loading).toBe(false));await act(async()=>{await screen.result.current.posted()});expect(screen.result.current.locked).toBe(true);expect(screen.result.current.error).toBe('확인 실패');await act(async()=>{await screen.result.current.refresh()});expect(screen.result.current.locked).toBe(false);
})
it('restores the server-confirmed daily completion on a fresh mount',async()=>{
 ;(getParticipationStatus as jest.Mock).mockResolvedValue({...status,unlocked:true});const first=renderHook(()=>useParticipationGate());await waitFor(()=>expect(first.result.current.locked).toBe(false));first.unmount();const second=renderHook(()=>useParticipationGate());await waitFor(()=>expect(second.result.current.locked).toBe(false));
})
it('expires a confirmed day at Korean midnight and requests the next day without restarting',async()=>{
 jest.useFakeTimers();jest.setSystemTime(new Date('2026-12-10T14:59:59.950Z'));
 try {
  ;(getParticipationStatus as jest.Mock).mockResolvedValueOnce({...status,day:'2026-12-10',unlocked:true}).mockResolvedValue({...status,day:'2026-12-11',unlocked:false});
  const screen=renderHook(()=>useParticipationGate());await act(async()=>{});expect(screen.result.current.locked).toBe(false);
  await act(async()=>{jest.advanceTimersByTime(150)});expect(screen.result.current.locked).toBe(true);expect(screen.result.current.status?.day).toBe('2026-12-11');screen.unmount();
 }finally{jest.useRealTimers()}
})
