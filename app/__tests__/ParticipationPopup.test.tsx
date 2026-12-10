import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { render, fireEvent, act, waitFor } from '@testing-library/react-native'
import ParticipationPopup from '../components/ParticipationPopup'
import { useFortuneStore } from '../stores/fortuneStore'
import { captureFortuneCard, shareFortuneImage } from '../lib/fortuneShare'
import { fortuneDay } from '../lib/loveFortune'
import type { FortuneProfile } from '../lib/loveFortune'
const mockPush=jest.fn(),mockClose=jest.fn(),mockRefresh=jest.fn()
jest.mock('expo-router',()=>({useRouter:()=>({push:mockPush}),useFocusEffect:(effect:any)=>require('react').useEffect(effect,[effect])}))
jest.mock('@expo/vector-icons',()=>({Ionicons:'Icon'}))
jest.mock('@/hooks/useColors',()=>({useColors:()=>require('../constants/colors').LightColors}))
jest.mock('@/lib/appUpdates',()=>({setUpdateHold:jest.fn()}))
jest.mock('@/lib/fortuneShare',()=>({imageDataUri:async()=> 'data:image/png;base64,preview',captureFortuneCard:jest.fn(async()=> 'png-base64'),shareFortuneImage:jest.fn(async()=>{})}))
jest.mock('@/components/LoveFortuneCard',()=>({LoveFortuneCard:require('react').forwardRef(({card}:any,ref:any)=>{
 require('react').useImperativeHandle(ref,()=>({toDataURL(){}}));const{Text}=require('react-native');return <Text>{`연애운 ${card.score}`}</Text>
})}))
jest.mock('@/components/AppSpinner',()=>()=>null)
jest.mock('@/components/AppPopup',()=>({visible,children,onClose,onDismiss,title,headerActions,footer}:any)=>{
 const{View,Text}=require('react-native');require('react').useEffect(()=>{if(!visible)onDismiss?.()},[visible]);return visible?<View testID="popup"><Text>{title}</Text>{headerActions}<Text onPress={onClose}>팝업 닫기</Text>{children}{footer}</View>:null
})
const profile:FortuneProfile={birthday:'1996-05-21',gender:'female',calendar:'solar',leapMonth:false,birthTime:null,region:null}
function Host(){const[visible,setVisible]=React.useState(true);const p:any={status:{unlocked:false,requiresFirstPost:true},loading:false,error:'',refresh:mockRefresh};return <ParticipationPopup visible={visible} onClose={()=>{mockClose();setVisible(false)}}/>}
beforeEach(async()=>{jest.clearAllMocks();await AsyncStorage.clear();useFortuneStore.setState({profile:null,viewedDay:null,loaded:true,error:''})})
afterEach(()=>jest.restoreAllMocks())
it('requires birth date and gender and saves only on the explicit view action',async()=>{
 const screen=render(<Host/>);expect(screen.getByText('오늘의 연애운')).toBeTruthy();expect(screen.queryByLabelText('오늘 한마디 작성')).toBeNull()
 fireEvent.press(screen.getByText('오늘의 연애운 보기'));expect(screen.getByText('생년월일 8자리를 입력해주세요.')).toBeTruthy()
 fireEvent.changeText(screen.getByLabelText('생년월일'),'19960521');fireEvent.press(screen.getByText('오늘의 연애운 보기'));expect(screen.getByText('성별을 선택해주세요.')).toBeTruthy()
 fireEvent.press(screen.getByText('여성'));expect(useFortuneStore.getState().profile).toBeNull()
 await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')))
 expect(useFortuneStore.getState().profile).toEqual(profile);expect(screen.getByLabelText('오늘 한마디 작성')).toBeTruthy();expect(mockPush).not.toHaveBeenCalled()
})
it('does not silently accept invalid dates or lose input on failure',async()=>{
 const screen=render(<Host/>);fireEvent.changeText(screen.getByLabelText('생년월일'),'19960231');fireEvent.press(screen.getByText('여성'))
 await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')))
 expect(screen.getByText('존재하지 않는 날짜입니다.')).toBeTruthy();expect(useFortuneStore.getState().profile).toBeNull();expect(screen.getByLabelText('생년월일').props.value).toBe('19960231')
})
it('restores the card without requesting birth details again and opens the real composer once after dismiss',async()=>{
 useFortuneStore.setState({profile,viewedDay:fortuneDay()});const screen=render(<Host/>);expect(screen.queryByLabelText('생년월일')).toBeNull();await act(async()=>{})
 await act(async()=>fireEvent.press(screen.getByLabelText('오늘 한마디 작성')))
 expect(screen.queryByTestId('popup')).toBeNull();expect(mockPush).toHaveBeenCalledTimes(1);expect(mockPush).toHaveBeenCalledWith({pathname:'/board',params:{compose:'participation'}})
})
it('editing is a draft and returning without save preserves the existing profile',async()=>{
 useFortuneStore.setState({profile,viewedDay:fortuneDay()});const screen=render(<Host/>);await act(async()=>{});fireEvent.press(screen.getByText('정보 수정'))
 fireEvent.changeText(screen.getByLabelText('생년월일'),'19970521');fireEvent.press(screen.getByText('돌아가기'));await act(async()=>{})
 expect(useFortuneStore.getState().profile).toEqual(profile);expect(screen.queryByLabelText('생년월일')).toBeNull()
})
it('shares the public card image and does not route, post or pass private birth data',async()=>{
 useFortuneStore.setState({profile,viewedDay:fortuneDay()});const screen=render(<Host/>);await waitFor(()=>expect(screen.getByText('카드 공유')).toBeTruthy())
 await act(async()=>fireEvent.press(screen.getByLabelText('연애운 카드 공유')))
 expect(captureFortuneCard).toHaveBeenCalledTimes(1);expect(shareFortuneImage).toHaveBeenCalledWith('png-base64',expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));expect(mockPush).not.toHaveBeenCalled()
})
it('closing does not navigate or invent participation',async()=>{
 const screen=render(<Host/>);await act(async()=>fireEvent.press(screen.getByText('팝업 닫기')));expect(mockPush).not.toHaveBeenCalled();expect(useFortuneStore.getState().profile).toBeNull()
})

it('keeps all optional inputs open before lookup and shows method details only inside results',async()=>{
 const screen=render(<Host/>);expect(screen.getByLabelText('태어난 시간')).toBeTruthy();expect(screen.getByText('제주')).toBeTruthy();expect(screen.queryByText('풀이 안내')).toBeNull();expect(screen.queryByText('더 보기')).toBeNull();fireEvent.changeText(screen.getByLabelText('생년월일'),'19960521');fireEvent.press(screen.getByText('여성'));await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')));expect(useFortuneStore.getState().viewedDay).toBe(fortuneDay());expect(screen.getByText('더 보기')).toBeTruthy();expect(screen.queryByText(/일간/)).toBeNull();fireEvent.press(screen.getByLabelText('풀이 안내 펼치기'));expect(screen.getByText(/전통 명리학의 사주 계산/)).toBeTruthy();expect(screen.queryByText(/일간/)).toBeNull();expect(screen.queryByText(/공인|공식적인/)).toBeNull();fireEvent.press(screen.getByLabelText('풀이 안내 접기'));expect(screen.queryByText(/전통 명리학의 사주 계산/)).toBeNull();expect(mockClose).not.toHaveBeenCalled()
})
it('a saved legacy profile is prefilled but does not bypass today lookup',async()=>{
 useFortuneStore.setState({profile,viewedDay:null});const screen=render(<Host/>);expect(screen.getByLabelText('생년월일').props.value).toBe('19960521');expect(screen.queryByLabelText('오늘 한마디 작성')).toBeNull();await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')));expect(screen.getByText('더 보기')).toBeTruthy();await act(async()=>fireEvent.press(screen.getByText('더 보기')));expect(mockPush).not.toHaveBeenCalled();expect(mockClose).toHaveBeenCalledTimes(1)
})
