import React from 'react'
import { render, fireEvent, act } from '@testing-library/react-native'
import ParticipationPopup from '../components/ParticipationPopup'
import { AppAlert } from '../lib/appAlert'
const mockConfirmed=jest.fn(),mockClose=jest.fn(),mockDiscard=jest.fn()
jest.mock('expo-router',()=>({useFocusEffect:(effect:any)=>require('react').useEffect(effect,[effect])}))
jest.mock('@/lib/participation',()=>({isParticipationUnlocked:(s:any)=>!!s?.unlocked}))
jest.mock('@/lib/appAlert',()=>({AppAlert:{alert:jest.fn()}}))
jest.mock('@/components/AppPopup',()=>({visible,children,onClose,onDismiss,busy,title}:any)=>{
 const {View,Text}=require('react-native');require('react').useEffect(()=>{if(!visible)onDismiss?.()},[visible]);return visible?<View testID="popup"><Text>{title}</Text><Text disabled={busy} onPress={onClose}>닫기</Text>{children}{busy&&<View testID="saving"/>}</View>:null
})
jest.mock('@/components/LoadingOverlay',()=>({visible}:any)=>{const{View}=require('react-native');return visible?<View testID="saving"/>:null})
jest.mock('@/components/ParticipationGate',()=>({onPosted,onVote,onRefresh,onComposerActivity}:any)=>{
 const{Text,View}=require('react-native');return <View><Text onPress={onPosted}>등록</Text><Text onPress={()=>onVote('a')}>투표</Text><Text onPress={onRefresh}>재확인</Text>
 <Text onPress={()=>onComposerActivity({hasDraft:true,sending:false,discard:mockDiscard})}>입력중</Text>
 <Text onPress={()=>onComposerActivity({hasDraft:true,sending:true,discard:mockDiscard})}>전송중</Text></View>
})
const p:any={status:null,loading:false,error:'',postPending:false,posted:jest.fn(),vote:jest.fn(),refresh:jest.fn()}
function Host(){const[visible,setVisible]=React.useState(true);return <ParticipationPopup visible={visible} participation={p} onClose={()=>{mockClose();setVisible(false)}} onConfirmed={mockConfirmed}/>}
beforeEach(()=>{jest.clearAllMocks();p.posted.mockResolvedValue(false);p.vote.mockResolvedValue(false)})
it('closes only after a confirmed save and continues the dating feed once without navigating away',async()=>{
 p.posted.mockResolvedValue(true);const screen=render(<Host/>);expect(screen.getByText('잠시만요')).toBeTruthy();expect(screen.queryByText('소개팅 더 보기')).toBeNull();await act(async()=>fireEvent.press(screen.getByText('등록')));expect(screen.queryByTestId('popup')).toBeNull();expect(mockConfirmed).toHaveBeenCalledTimes(1)
})
it('keeps failures open and does not leave a stale composer spinner after switching to post confirmation',async()=>{
 const screen=render(<Host/>);fireEvent.press(screen.getByText('전송중'));expect(screen.getByTestId('saving')).toBeTruthy();await act(async()=>fireEvent.press(screen.getByText('등록')))
 expect(screen.getByTestId('popup')).toBeTruthy();expect(screen.queryByTestId('saving')).toBeNull();expect(mockConfirmed).not.toHaveBeenCalled();fireEvent.press(screen.getByText('닫기'));expect(screen.queryByTestId('popup')).toBeNull()
})
it('confirms cancellation of a draft and discards only when the user explicitly leaves',()=>{
 const screen=render(<Host/>);fireEvent.press(screen.getByText('입력중'));fireEvent.press(screen.getByText('닫기'));expect(mockClose).not.toHaveBeenCalled();expect(mockDiscard).not.toHaveBeenCalled()
 const actions=(AppAlert.alert as jest.Mock).mock.calls[0][2];act(()=>actions.find((a:any)=>a.text==='나가기').onPress());expect(mockDiscard).toHaveBeenCalledTimes(1);expect(mockConfirmed).not.toHaveBeenCalled()
})
it('guards repeated votes and closes only after the vote response confirms completion',async()=>{
 let finish:any;p.vote.mockImplementation(()=>new Promise(r=>{finish=r}));const screen=render(<Host/>);fireEvent.press(screen.getByText('투표'));fireEvent.press(screen.getByText('투표'));expect(p.vote).toHaveBeenCalledTimes(1);expect(screen.getByTestId('popup')).toBeTruthy()
 await act(async()=>finish(true));expect(mockConfirmed).toHaveBeenCalledTimes(1);expect(screen.queryByTestId('popup')).toBeNull()
})
