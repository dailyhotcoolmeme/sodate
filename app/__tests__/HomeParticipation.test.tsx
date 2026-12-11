import React from 'react'
import { FlatList, Text } from 'react-native'
import { useFortuneStore } from '../stores/fortuneStore'
import { useParticipationStore } from '../stores/participationStore'
import { fortuneDay } from '../lib/loveFortune'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { render, fireEvent, act } from '@testing-library/react-native'
import HomeScreen from '../app/index'
let mockLocked=true,mockCount=8,mockHasMore=true,mockRealGate=false
const mockLoadMore=jest.fn(),mockNoop=jest.fn()
jest.mock('expo-router',()=>({useRouter:()=>({push:mockNoop,setParams:mockNoop}),useLocalSearchParams:()=>({}),useFocusEffect:(effect:any)=>require('react').useEffect(effect,[effect])}))
jest.mock('react-native-safe-area-context',()=>({useSafeAreaInsets:()=>({top:0,bottom:24})}))
jest.mock('react-native-keyboard-controller',()=>({KeyboardAwareScrollView:require('react-native').ScrollView}))
jest.mock('@expo/vector-icons',()=>({Ionicons:'Icon'}))
jest.mock('expo-image',()=>({Image:'Image'}))
jest.mock('@/hooks/useEvents',()=>({useEvents:()=>({events:Array.from({length:mockCount},(_,i)=>({id:String(i),title:`일정${i+1}`})),loading:false,loadingMore:false,error:null,hasMore:mockHasMore,refetch:mockNoop,loadMore:mockLoadMore})}))
jest.mock('@/hooks/useParticipationGate',()=>({useParticipationGate:()=>mockRealGate?jest.requireActual('../hooks/useParticipationGate').useParticipationGate():({card:mockLocked?null:{score:82},status:null,locked:mockLocked,loading:false,error:'',refresh:mockNoop,vote:mockNoop,posted:mockNoop})}))
jest.mock('@/hooks/useFilter',()=>({useFilter:()=>({regions:[],themes:[],hashtags:[],ageGroups:[],days:[],timeSlots:[],companies:[],regionLabels:[],ageGroupLabels:[],activeFilterCount:0,toggleRegion:mockNoop,setRegionsBulk:mockNoop,toggleTheme:mockNoop,toggleHashtag:mockNoop,toggleAgeGroup:mockNoop,toggleDay:mockNoop,toggleTimeSlot:mockNoop,toggleCompany:mockNoop,resetFilters:mockNoop})}))
jest.mock('@/stores/filterStore',()=>({useFilterStore:()=>({sortBy:'date',setSortBy:mockNoop,excludeClosed:false,setExcludeClosed:mockNoop}),useFilterHydrated:()=>true}))
jest.mock('@/stores/profileStore',()=>({useProfileStore:()=>({})}))
jest.mock('@/stores/themeStore',()=>({useThemeStore:(selector:any)=>selector({isDark:false})}))
jest.mock('@/stores/startupStore',()=>({useStartupStore:(selector:any)=>selector({redirecting:false})}))
jest.mock('@/hooks/useFavorites',()=>({useFavorites:()=>({favoriteIds:new Set(),toggle:mockNoop})}))
jest.mock('@/hooks/useRegions',()=>({useRegions:()=>[]}))
jest.mock('@/hooks/useCompanies',()=>({useCompanies:()=>[]}))
jest.mock('@/hooks/useColors',()=>({useColors:()=>require('../constants/colors').LightColors}))
jest.mock('@/hooks/useRefreshIndicator',()=>({useRefreshIndicator:()=>({refreshing:false,onRefresh:mockNoop})}))
jest.mock('@/lib/analytics',()=>({track:jest.fn()}))
jest.mock('@/lib/ads',()=>({warmNativeAdPool:jest.fn(),getFeedNativeAdUnitId:()=>''}))
jest.mock('@/lib/eventSearchHistory',()=>({getRecentSearches:async()=>[]}))
jest.mock('@/lib/participation',()=>({FREE_EVENT_COUNT:4,koreaDay:()=> '2026-12-10'}))
jest.mock('@/components/SwipeSegment',()=>({children}:any)=>children)
jest.mock('@/components/TopBar',()=>()=>null)
jest.mock('@/components/BottomNav',()=>()=>null)
jest.mock('@/components/FilterSheet',()=>()=>null)
jest.mock('@/components/EventSearchModal',()=>()=>null)
jest.mock('@/components/BannerCarousel',()=>()=>null)
jest.mock('@/components/EventCard',()=>({event}:any)=>{const{Text}=require('react-native');return <Text testID="event">{event.title}</Text>})
jest.mock('@/components/EventListItem',()=>({event}:any)=>{const{Text}=require('react-native');return <Text testID="event">{event.title}</Text>})
jest.mock('@/components/AdListItem',()=>()=>{const{Text}=require('react-native');return <Text testID="ad">광고</Text>})
jest.mock('@/components/ParticipationPopup',()=>({visible,onClose}:any)=>{const{Text,View}=require('react-native');return visible?<View testID="popup"><Text onPress={onClose}>닫기</Text></View>:null})
const scroll=(y:number)=>({nativeEvent:{contentOffset:{y},layoutMeasurement:{height:600},contentSize:{height:1000}}})
const touch=(y:number)=>({nativeEvent:{pageY:y}})
beforeEach(()=>{mockRealGate=false;mockLocked=true;mockCount=8;mockHasMore=true;jest.clearAllMocks();jest.useFakeTimers();useParticipationStore.setState({postedDay:null,loaded:true})})
afterEach(()=>{act(()=>jest.runOnlyPendingTimers());jest.useRealTimers()})
it('keeps the feed free of inline cards and waits for an intentional forward gesture',()=>{
 const screen=render(<HomeScreen/>),list=screen.UNSAFE_getByType(FlatList);expect(screen.getAllByTestId('event')).toHaveLength(4);expect(screen.queryByText('일정5')).toBeNull();expect(screen.queryByTestId('popup')).toBeNull();expect(screen.queryByTestId('home-community')).toBeNull();expect(screen.getAllByTestId('ad').length).toBeGreaterThan(0)
 fireEvent(list,'endReached');expect(mockLoadMore).not.toHaveBeenCalled();expect(screen.queryByTestId('popup')).toBeNull()
 fireEvent(list,'scroll',scroll(400));expect(screen.queryByTestId('popup')).toBeNull();fireEvent(list,'touchStart',touch(500));fireEvent(list,'touchMove',touch(450));expect(screen.getByTestId('popup')).toBeTruthy()
 fireEvent.press(screen.getByText('닫기'));fireEvent(list,'endReached');expect(screen.queryByTestId('popup')).toBeNull();expect(screen.getAllByTestId('event')).toHaveLength(4)
})
it('remembers completed participation when the user returns, without automatic navigation or scrolling',()=>{
 const scroll=jest.spyOn(FlatList.prototype,'scrollToIndex').mockImplementation(()=>{});
 try { const screen=render(<HomeScreen/>);fireEvent.press(screen.getByLabelText('연애운 조회하고 더 보기'));expect(screen.getByTestId('popup')).toBeTruthy();fireEvent.press(screen.getByText('닫기'));
 mockLocked=false;screen.rerender(<HomeScreen/>);expect(screen.getAllByTestId('event')).toHaveLength(8);expect(screen.queryByTestId('popup')).toBeNull();fireEvent(screen.UNSAFE_getByType(FlatList),'endReached');expect(mockLoadMore).toHaveBeenCalledTimes(1);expect(scroll).not.toHaveBeenCalled()
 }finally{scroll.mockRestore()}
})
it('hides scroll-to-top beside the locked footer and restores it for the normal feed',()=>{
 const toTop=jest.spyOn(FlatList.prototype,'scrollToOffset').mockImplementation(()=>{})
 try {
  const screen=render(<HomeScreen/>),list=screen.UNSAFE_getByType(FlatList)
  fireEvent(list,'scroll',scroll(400));expect(screen.queryByLabelText('맨 위로 이동')).toBeNull()
  mockLocked=false;screen.rerender(<HomeScreen/>);fireEvent.press(screen.getByLabelText('맨 위로 이동'))
  expect(toTop).toHaveBeenCalledWith({offset:0,animated:true})
  fireEvent(screen.UNSAFE_getByType(FlatList),'scroll',scroll(0));expect(screen.queryByLabelText('맨 위로 이동')).toBeNull()
 }finally{toTop.mockRestore()}
})
it('does not gate complete short results, and fetches enough matches to reach four',()=>{
 mockCount=4;mockHasMore=false;const screen=render(<HomeScreen/>);expect(screen.queryByLabelText('연애운 조회하고 더 보기')).toBeNull();expect(screen.queryByTestId('popup')).toBeNull()
 mockCount=3;mockHasMore=true;screen.rerender(<HomeScreen/>);fireEvent(screen.UNSAFE_getByType(FlatList),'endReached');expect(mockLoadMore).toHaveBeenCalledTimes(1)
})

it('hides the header entry before today lookup while preserving the normal scroll prompt',()=>{
 const screen=render(<HomeScreen/>), list=screen.UNSAFE_getByType(FlatList)
 expect(screen.getAllByTestId('event')).toHaveLength(4)
 expect(list.props.data[0]).toMatchObject({type:'event'})
 expect(screen.queryByLabelText('오늘의 연애운 열기')).toBeNull()
 expect(screen.queryByText(/오늘 연애운 .*점 · 다시 보기/)).toBeNull()
 expect(screen.getByLabelText('연애운 조회하고 더 보기')).toBeTruthy()
})
it('offers either action and unlocks after community posting without inventing a fortune result or redirecting',async()=>{
 mockRealGate=true;useFortuneStore.setState({profile:null,viewedDay:null,loaded:true,error:''})
 const screen=render(<HomeScreen/>);await act(async()=>{})
 expect(screen.getByText('또는')).toBeTruthy();expect(screen.getAllByTestId('event')).toHaveLength(4)
 fireEvent.press(screen.getByLabelText('오늘 한마디 남기고 더 보기'))
 expect(mockNoop).toHaveBeenCalledWith({pathname:'/board',params:{compose:'participation'}})
 expect(screen.getAllByTestId('event')).toHaveLength(4);expect(screen.queryByTestId('popup')).toBeNull()
 mockNoop.mockClear();await act(async()=>{await useParticipationStore.getState().recordPost('community-post')})
 expect(screen.getAllByTestId('event')).toHaveLength(8);expect(screen.queryByText('또는')).toBeNull()
 expect(screen.queryByText(/오늘 연애운 .*점 · 다시 보기/)).toBeNull();expect(mockNoop).not.toHaveBeenCalled()
})

it('keeps the fortune result popup open when a successful lookup unlocks the list',()=>{
 const screen=render(<HomeScreen/>);fireEvent.press(screen.getByLabelText('연애운 조회하고 더 보기'));expect(screen.getByTestId('popup')).toBeTruthy();mockLocked=false;screen.rerender(<HomeScreen/>);expect(screen.getAllByTestId('event')).toHaveLength(8);expect(screen.getByTestId('popup')).toBeTruthy();fireEvent.press(screen.getByText('닫기'));expect(screen.queryByTestId('popup')).toBeNull()
})

it('places reopen in the header, preserves ads, and opens the result without locking',()=>{
 mockLocked=false;const screen=render(<HomeScreen/>),list=screen.UNSAFE_getByType(FlatList)
 const rows=list.props.data
 expect(rows.filter((r:any)=>r.type==='event')).toHaveLength(8)
 expect(rows.some((r:any)=>r.type==='ad')).toBe(true)
 expect(rows.some((r:any)=>r.type==='fortune')).toBe(false)
 expect(list.props.ListHeaderComponent.props.children[1].props.score).toBe(82)
 fireEvent.press(screen.getByLabelText('오늘 연애운 82점 다시 보기'));expect(screen.getByTestId('popup')).toBeTruthy();expect(screen.getAllByTestId('event')).toHaveLength(8)
 fireEvent.press(screen.getByText('닫기'));fireEvent(list,'endReached');expect(screen.queryByTestId('popup')).toBeNull()
})

it('shows the feed entry only after a successful daily lookup and hides it at Korean midnight',async()=>{
 mockRealGate=true;jest.setSystemTime(new Date('2026-12-10T14:59:40Z'));await AsyncStorage.clear()
 const profile:any={birthday:'1996-05-21',gender:'male',calendar:'solar',leapMonth:false,birthTime:null,region:null}
 useFortuneStore.setState({profile,viewedDay:'2026-12-09',loaded:true,error:''})
 const screen=render(<HomeScreen/>);await act(async()=>{})
 expect(screen.queryByText(/오늘 연애운 .*점 · 다시 보기/)).toBeNull()
 let first:any;await act(async()=>{first=await useFortuneStore.getState().view(profile)})
 expect(screen.getByLabelText(`오늘 연애운 ${first.score}점 다시 보기`)).toBeTruthy()
 expect(screen.getAllByTestId('event')).toHaveLength(8)
 await act(async()=>{jest.advanceTimersByTime(20001)})
 expect(fortuneDay()).toBe('2026-12-11')
 expect(screen.queryByText(/오늘 연애운 .*점 · 다시 보기/)).toBeNull()
 expect(screen.getAllByTestId('event')).toHaveLength(4)
 expect(useFortuneStore.getState().profile).toEqual(profile)
 screen.unmount()
 const reopened=render(<HomeScreen/>);await act(async()=>{})
 expect(reopened.queryByText(/오늘 연애운 .*점 · 다시 보기/)).toBeNull()
 let second:any;await act(async()=>{second=await useFortuneStore.getState().view(profile)})
 expect(second.date).toBe('2026-12-11');expect(reopened.getByLabelText(`오늘 연애운 ${second.score}점 다시 보기`)).toBeTruthy()
})
