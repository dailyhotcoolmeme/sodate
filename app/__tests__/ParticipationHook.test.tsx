import { renderHook, act } from '@testing-library/react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useParticipationGate } from '../hooks/useParticipationGate'
import { useFortuneStore } from '../stores/fortuneStore'
import { useParticipationStore, POST_PARTICIPATION_KEY } from '../stores/participationStore'
import { fortuneDay } from '../lib/loveFortune'
import type { FortuneProfile } from '../lib/loveFortune'
jest.mock('expo-router',()=>({useFocusEffect:(effect:any)=>require('react').useEffect(effect,[effect])}))
const profile:FortuneProfile={birthday:'1996-05-21',gender:'female',calendar:'solar',leapMonth:false,birthTime:null,region:null}
beforeEach(async()=>{jest.useFakeTimers();jest.setSystemTime(new Date('2026-12-10T14:59:30Z'));await AsyncStorage.clear();useFortuneStore.setState({profile:null,viewedDay:null,loaded:true,error:''});useParticipationStore.setState({postedDay:null,loaded:false})})
afterEach(()=>{jest.restoreAllMocks();jest.useRealTimers()})
it('requires actual lookup even when a birth profile or past community post exists',async()=>{
 useFortuneStore.setState({profile});await AsyncStorage.setItem('community-posted','true');const screen=renderHook(()=>useParticipationGate());await act(async()=>{});expect(screen.result.current.locked).toBe(true)
})
it('unlocks only after lookup success and keeps completion on remount during the same Korean day',async()=>{
 const first=renderHook(()=>useParticipationGate());await act(async()=>{await useFortuneStore.getState().view(profile)});expect(first.result.current.locked).toBe(false);first.unmount();const next=renderHook(()=>useParticipationGate());await act(async()=>{});expect(next.result.current.locked).toBe(false);next.unmount()
})
it('requires a fresh lookup at Korean midnight and retains birth inputs',async()=>{
 await useFortuneStore.getState().view(profile);const screen=renderHook(()=>useParticipationGate());await act(async()=>{});expect(screen.result.current.locked).toBe(false);await act(async()=>{jest.advanceTimersByTime(31000)});expect(screen.result.current.locked).toBe(true);expect(useFortuneStore.getState().profile).toEqual(profile)
})
it('does not unlock the list after a failed lookup save',async()=>{
 const screen=renderHook(()=>useParticipationGate());jest.spyOn(AsyncStorage,'setItem').mockRejectedValueOnce(new Error('storage'));await act(async()=>{await expect(useFortuneStore.getState().view(profile)).rejects.toThrow()});expect(screen.result.current.locked).toBe(true)
})
it('does not treat a lookup completed for yesterday as today if midnight passes during storage',async()=>{
 let complete:(()=>void)|undefined;jest.spyOn(AsyncStorage,'setItem').mockImplementationOnce(()=>new Promise(resolve=>{complete=()=>resolve()}));const screen=renderHook(()=>useParticipationGate());let query:Promise<any>;act(()=>{query=useFortuneStore.getState().view(profile)});jest.setSystemTime(new Date('2026-12-10T15:00:01Z'));await act(async()=>{complete!();await query!});expect(screen.result.current.locked).toBe(true)
})
it('unlocks with a new post without birth inputs or a fortune result, restores it, and expires at Korean midnight',async()=>{
 const screen=renderHook(()=>useParticipationGate());await act(async()=>{});expect(screen.result.current.locked).toBe(true)
 await act(async()=>{await useParticipationStore.getState().recordPost('published-post')})
 expect(screen.result.current.locked).toBe(false);expect(screen.result.current.card).toBeNull();expect(useFortuneStore.getState().profile).toBeNull();screen.unmount()
 useParticipationStore.setState({postedDay:null,loaded:false});const reopened=renderHook(()=>useParticipationGate());await act(async()=>{})
 expect(reopened.result.current.locked).toBe(false)
 await act(async()=>{jest.advanceTimersByTime(31000)})
 expect(reopened.result.current.locked).toBe(true);expect(reopened.result.current.card).toBeNull()
})
it('does not unlock from an empty post id or yesterday post receipt',async()=>{
 await AsyncStorage.setItem(POST_PARTICIPATION_KEY,JSON.stringify({version:1,day:'2026-12-09',postId:'old'}))
 const screen=renderHook(()=>useParticipationGate());await act(async()=>{await useParticipationStore.getState().recordPost(' ')})
 expect(screen.result.current.locked).toBe(true)
})
it('does not overwrite a new completion when an older hydration finishes late',async()=>{
 let finish:(value:string|null)=>void=()=>{};jest.spyOn(AsyncStorage,'getItem').mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
 const screen=renderHook(()=>useParticipationGate());await act(async()=>{await useParticipationStore.getState().recordPost('new-post')})
 await act(async()=>{finish(JSON.stringify({version:1,day:'2026-12-09',postId:'old'}))})
 expect(useParticipationStore.getState().postedDay).toBe(fortuneDay());expect(screen.result.current.locked).toBe(false)
})
