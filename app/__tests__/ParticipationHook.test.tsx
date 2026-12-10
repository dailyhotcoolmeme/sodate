import { renderHook, waitFor, act } from '@testing-library/react-native'
import { useParticipationGate } from '../hooks/useParticipationGate'
import { getParticipationStatus } from '../lib/participation'
jest.mock('expo-router',()=>({useFocusEffect:(effect:any)=>require('react').useEffect(effect,[effect])}))
jest.mock('@/lib/participation',()=>({...jest.requireActual('../lib/participation'),getParticipationStatus:jest.fn()}))
jest.mock('@/lib/supabase',()=>({supabase:{}}))
beforeEach(()=>jest.clearAllMocks())
it('does not invent a registration on read failure and retries the durable server record',async()=>{
 (getParticipationStatus as jest.Mock).mockRejectedValueOnce(new Error('확인 실패')).mockResolvedValue({requiresFirstPost:false,unlocked:true});
 const screen=renderHook(()=>useParticipationGate());await waitFor(()=>expect(screen.result.current.loading).toBe(false));expect(screen.result.current.locked).toBe(true);expect(screen.result.current.error).toBe('확인 실패');await act(async()=>{await screen.result.current.refresh()});expect(screen.result.current.locked).toBe(false)
})
it('keeps a completed device unlocked on a new mount and across a date change',async()=>{
 jest.useFakeTimers();jest.setSystemTime(new Date('2026-12-10T14:59:59Z'));
 try{(getParticipationStatus as jest.Mock).mockResolvedValue({requiresFirstPost:false,unlocked:true});const first=renderHook(()=>useParticipationGate());await act(async()=>{});expect(first.result.current.locked).toBe(false);await act(async()=>{jest.advanceTimersByTime(86400000)});expect(first.result.current.locked).toBe(false);expect(getParticipationStatus).toHaveBeenCalledTimes(1);first.unmount();const next=renderHook(()=>useParticipationGate());await act(async()=>{});expect(next.result.current.locked).toBe(false);next.unmount()}finally{jest.useRealTimers()}
})
it('unlocks when returning from the community after a real server record appears',async()=>{
 (getParticipationStatus as jest.Mock).mockResolvedValueOnce({requiresFirstPost:true,unlocked:false}).mockResolvedValue({requiresFirstPost:false,unlocked:true});const screen=renderHook(()=>useParticipationGate());await waitFor(()=>expect(screen.result.current.loading).toBe(false));expect(screen.result.current.locked).toBe(true);await act(async()=>{await screen.result.current.refresh()});expect(screen.result.current.locked).toBe(false)
})
