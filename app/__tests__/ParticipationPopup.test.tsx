import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { render, fireEvent, act, waitFor } from '@testing-library/react-native'
import ParticipationPopup from '../components/ParticipationPopup'
import { useFortuneStore } from '../stores/fortuneStore'
import { captureFortuneCard, shareFortuneImage } from '../lib/fortuneShare'
import { fortuneDay } from '../lib/loveFortune'
import { createPost } from '../lib/board'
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
jest.mock('@/lib/board',()=>({createPost:jest.fn()}))
jest.mock('@/lib/boardIdentity',()=>({getTermsAgreed:jest.fn(),setTermsAgreed:jest.fn()}))
jest.mock('@/lib/reviewIdentity',()=>({ensureNickname:async()=> '기존 닉네임'}))
const profile:FortuneProfile={birthday:'1996-05-21',gender:'female',calendar:'solar',leapMonth:false,birthTime:null,region:null}
function Host({continueToHome=false}:{continueToHome?:boolean}){const[visible,setVisible]=React.useState(true);return <ParticipationPopup visible={visible} continueToHome={continueToHome} onClose={()=>{mockClose();setVisible(false)}}/>}
beforeEach(async()=>{jest.clearAllMocks();(createPost as jest.Mock).mockResolvedValue({id:"fortune-post"});await AsyncStorage.clear();useFortuneStore.setState({profile:null,viewedDay:null,loaded:true,error:'',profileRecording:false,profileConsentAt:null})})
afterEach(()=>jest.restoreAllMocks())
it('requires birth date and gender and saves only on the explicit view action',async()=>{
 const screen=render(<Host/>);expect(screen.getByText('오늘의 연애운')).toBeTruthy();expect(screen.queryByLabelText('오늘 한마디')).toBeNull()
 fireEvent.press(screen.getByText('오늘의 연애운 보기'));expect(screen.getByText('생년월일 8자리를 입력해주세요.')).toBeTruthy()
 fireEvent.changeText(screen.getByLabelText('생년월일'),'19960521');fireEvent.press(screen.getByText('오늘의 연애운 보기'));expect(screen.getByText('성별을 선택해주세요.')).toBeTruthy()
 fireEvent.press(screen.getByText('여성'));expect(useFortuneStore.getState().profile).toBeNull()
 await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')))
 expect(useFortuneStore.getState().profile).toEqual(profile);expect(screen.queryByLabelText('오늘 한마디')).toBeNull();expect(mockPush).not.toHaveBeenCalled()
})
it('does not silently accept invalid dates or lose input on failure',async()=>{
 const screen=render(<Host/>);fireEvent.changeText(screen.getByLabelText('생년월일'),'19960231');fireEvent.press(screen.getByText('여성'))
 await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')))
 expect(screen.getByText('존재하지 않는 날짜입니다.')).toBeTruthy();expect(useFortuneStore.getState().profile).toBeNull();expect(screen.getByLabelText('생년월일').props.value).toBe('19960231')
})
it('restores the result without a composer, posting action or community navigation',async()=>{
 useFortuneStore.setState({profile,viewedDay:fortuneDay()});const screen=render(<Host/>);await act(async()=>{})
 expect(screen.queryByLabelText('생년월일')).toBeNull();expect(screen.queryByLabelText('오늘 한마디')).toBeNull();expect(screen.queryByLabelText('한마디 전송')).toBeNull();expect(screen.queryByText('커뮤니티 보기')).toBeNull()
 expect(createPost).not.toHaveBeenCalled();expect(mockPush).not.toHaveBeenCalled()
 expect(screen.getByText('카드 공유')).toBeTruthy();expect(screen.getByText('소개팅 계속 보기')).toBeTruthy()
})
it('editing is a draft and returning without save preserves the existing profile',async()=>{
 useFortuneStore.setState({profile,viewedDay:fortuneDay()});const screen=render(<Host/>);await act(async()=>{});fireEvent.press(screen.getByText('다시보기'))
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
it('returns to dating only on the explicit continue action when opened from My',async()=>{
 useFortuneStore.setState({profile,viewedDay:fortuneDay()});const screen=render(<Host continueToHome/>);await act(async()=>{})
 expect(mockPush).not.toHaveBeenCalled();await act(async()=>fireEvent.press(screen.getByText('소개팅 계속 보기')))
 expect(mockPush).toHaveBeenCalledTimes(1);expect(mockPush).toHaveBeenCalledWith('/');expect(screen.queryByTestId('popup')).toBeNull()
})

it('keeps all optional inputs open before lookup and shows method details only inside results',async()=>{
 const screen=render(<Host/>);expect(screen.getByLabelText('태어난 시간')).toBeTruthy();expect(screen.getByText('제주')).toBeTruthy();expect(screen.queryByText('풀이 안내')).toBeNull();expect(screen.queryByText('소개팅 계속 보기')).toBeNull();fireEvent.changeText(screen.getByLabelText('생년월일'),'19960521');fireEvent.press(screen.getByText('여성'));await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')));expect(useFortuneStore.getState().viewedDay).toBe(fortuneDay());expect(screen.getByText('소개팅 계속 보기')).toBeTruthy();expect(screen.queryByText(/일간/)).toBeNull();fireEvent.press(screen.getByLabelText('풀이 안내 펼치기'));expect(screen.getByText(/전통 명리학의 사주 계산/)).toBeTruthy();expect(screen.queryByText(/일간/)).toBeNull();expect(screen.queryByText(/공인|공식적인/)).toBeNull();fireEvent.press(screen.getByLabelText('풀이 안내 접기'));expect(screen.queryByText(/전통 명리학의 사주 계산/)).toBeNull();expect(mockClose).not.toHaveBeenCalled()
})
it('a saved legacy profile is prefilled but does not bypass today lookup',async()=>{
 useFortuneStore.setState({profile,viewedDay:null});const screen=render(<Host/>);expect(screen.getByLabelText('생년월일').props.value).toBe('19960521');expect(screen.queryByLabelText('오늘 한마디')).toBeNull();await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')));expect(screen.getByText('소개팅 계속 보기')).toBeTruthy();await act(async()=>fireEvent.press(screen.getByText('소개팅 계속 보기')));expect(mockPush).not.toHaveBeenCalled();expect(mockClose).toHaveBeenCalledTimes(1)
})

it('asks separately for profile recording and permits fortune lookup without agreement', async () => {
 const screen=render(<Host/>);expect(screen.getByLabelText('이용자 정보 기록 동의').props.accessibilityState.checked).toBe(false)
 fireEvent.changeText(screen.getByLabelText('생년월일'),'19960521');fireEvent.press(screen.getByText('여성'));fireEvent.press(screen.getByText('서울'))
 await act(async()=>fireEvent.press(screen.getByText('오늘의 연애운 보기')))
 expect(useFortuneStore.getState().profileRecording).toBe(false);expect(useFortuneStore.getState().viewedDay).toBe(fortuneDay())
 fireEvent.press(screen.getByText('다시보기'));fireEvent.press(screen.getByLabelText('이용자 정보 기록 동의'))
 expect(screen.getByLabelText('이용자 정보 기록 동의').props.accessibilityState.checked).toBe(true)
 await act(async()=>fireEvent.press(screen.getByText('저장하고 연애운 보기')))
 expect(useFortuneStore.getState().profileRecording).toBe(true);expect(useFortuneStore.getState().profileConsentAt).toBeTruthy()
})
