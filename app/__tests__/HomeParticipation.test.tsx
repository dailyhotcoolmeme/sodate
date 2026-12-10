import React from 'react'
import { FlatList, Text } from 'react-native'
import { render, fireEvent, act } from '@testing-library/react-native'
import HomeScreen from '../app/index'
let mockLocked=true,mockCount=8,mockHasMore=true
const mockLoadMore=jest.fn(),mockNoop=jest.fn(),mockPreview=jest.fn()
jest.mock('expo-router',()=>({useRouter:()=>({push:mockNoop,setParams:mockNoop}),useLocalSearchParams:()=>({})}))
jest.mock('react-native-safe-area-context',()=>({useSafeAreaInsets:()=>({top:0,bottom:24})}))
jest.mock('react-native-keyboard-controller',()=>({KeyboardAwareScrollView:require('react-native').ScrollView}))
jest.mock('@expo/vector-icons',()=>({Ionicons:'Icon'}))
jest.mock('expo-image',()=>({Image:'Image'}))
jest.mock('@/hooks/useEvents',()=>({useEvents:()=>({events:Array.from({length:mockCount},(_,i)=>({id:String(i),title:`일정${i+1}`})),loading:false,loadingMore:false,error:null,hasMore:mockHasMore,refetch:mockNoop,loadMore:mockLoadMore})}))
jest.mock('@/hooks/useParticipationGate',()=>({useParticipationGate:()=>({status:null,locked:mockLocked,loading:false,error:'',refresh:mockNoop,vote:mockNoop,posted:mockNoop})}))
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
jest.mock('@/components/HomeCommunityCard',()=>({requiresUnlock,nextEvents,onConfirmed}:any)=>{mockPreview(nextEvents?.map((e:any)=>e.id));const{Text,View}=require('react-native');return <View testID="main-messages"><Text>다른 사람 한마디</Text><Text onPress={onConfirmed}>확인된 참여</Text>{requiresUnlock&&<Text testID="gate">참여 필요</Text>}</View>})
beforeEach(()=>{mockLocked=true;mockCount=8;mockHasMore=true;jest.clearAllMocks()})
it('stops at four real events, retains advertising, and blocks pagination while locked',()=>{
 const screen=render(<HomeScreen/>);expect(screen.getAllByTestId('event')).toHaveLength(4);expect(screen.queryByText('일정5')).toBeNull();expect(screen.getByTestId('gate')).toBeTruthy();expect(screen.getAllByTestId('ad').length).toBeGreaterThan(0);
 fireEvent(screen.UNSAFE_getByType(FlatList),'endReached');expect(mockLoadMore).not.toHaveBeenCalled();
})
it('reveals the remaining events and restores pagination only after confirmed participation',()=>{
 const screen=render(<HomeScreen/>);mockLocked=false;screen.rerender(<HomeScreen/>);expect(screen.getAllByTestId('event')).toHaveLength(8);expect(screen.queryByTestId('gate')).toBeNull();expect(screen.getByTestId('main-messages')).toBeTruthy();expect(screen.getByText('다른 사람 한마디')).toBeTruthy();fireEvent(screen.UNSAFE_getByType(FlatList),'endReached');expect(mockLoadMore).toHaveBeenCalledTimes(1);
})
it('does not show a dead-end participation card when the complete filtered result has four or fewer events',()=>{
 mockCount=4;mockHasMore=false;const screen=render(<HomeScreen/>);expect(screen.getAllByTestId('event')).toHaveLength(4);expect(screen.queryByTestId('gate')).toBeNull();expect(screen.getByTestId('main-messages')).toBeTruthy();
})
it('can fetch enough matches to reach four and does not mistake ads for free events',()=>{
 mockCount=3;const screen=render(<HomeScreen/>);expect(screen.getAllByTestId('event')).toHaveLength(3);expect(screen.queryByTestId('gate')).toBeNull();expect(screen.getByTestId('main-messages')).toBeTruthy();expect(screen.getByText('다른 사람 한마디')).toBeTruthy();fireEvent(screen.UNSAFE_getByType(FlatList),'endReached');expect(mockLoadMore).toHaveBeenCalledTimes(1);
})

it('previews the actual next two events and scrolls to the fifth event only after confirmed unlocking',()=>{
 jest.useFakeTimers();const scroll=jest.spyOn(FlatList.prototype,'scrollToIndex').mockImplementation(()=>{}),offset=jest.spyOn(FlatList.prototype,'scrollToOffset').mockImplementation(()=>{});
 try {
  const screen=render(<HomeScreen/>);expect(mockPreview).toHaveBeenLastCalledWith(['4','5']);fireEvent.press(screen.getByText('확인된 참여'));act(()=>jest.advanceTimersByTime(20));expect(scroll).not.toHaveBeenCalled();
  mockLocked=false;screen.rerender(<HomeScreen/>);act(()=>jest.advanceTimersByTime(20));
  const list=screen.UNSAFE_getByType(FlatList),index=list.props.data.findIndex((row:any)=>row.type==='event'&&row.event.id==='4');expect(scroll).toHaveBeenCalledWith({index,viewPosition:0,animated:true});
  fireEvent(list,'scrollToIndexFailed',{index,averageItemLength:100});expect(offset).toHaveBeenCalledWith({offset:index*100,animated:true});
  fireEvent(list,'viewableItemsChanged',{viewableItems:[{isViewable:true,item:{type:'event',event:{id:'4'}}}]});scroll.mockClear();fireEvent(list,'contentSizeChange',390,2000);act(()=>jest.advanceTimersByTime(20));expect(scroll).not.toHaveBeenCalled();
 }finally{scroll.mockRestore();offset.mockRestore();jest.useRealTimers()}
})
