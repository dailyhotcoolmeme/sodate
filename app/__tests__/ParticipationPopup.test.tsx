import React from 'react'
import { render, fireEvent, act } from '@testing-library/react-native'
import ParticipationPopup from '../components/ParticipationPopup'
const mockPush=jest.fn(),mockClose=jest.fn(),mockRefresh=jest.fn()
jest.mock('expo-router',()=>({useRouter:()=>({push:mockPush}),useFocusEffect:(effect:any)=>require('react').useEffect(effect,[effect])}))
jest.mock('@expo/vector-icons',()=>({Ionicons:'Icon'}))
jest.mock('@/hooks/useColors',()=>({useColors:()=>require('../constants/colors').LightColors}))
jest.mock('@/components/AppSpinner',()=>()=>null)
jest.mock('@/components/AppPopup',()=>({visible,children,onClose,onDismiss,title}:any)=>{
 const{View,Text}=require('react-native');require('react').useEffect(()=>{if(!visible)onDismiss?.()},[visible]);return visible?<View testID="popup"><Text>{title}</Text><Text onPress={onClose}>닫기</Text>{children}</View>:null
})
let mockLoading=false,mockError=''
function Host(){const[visible,setVisible]=React.useState(true);const p:any={status:mockLoading?null:{unlocked:false,requiresFirstPost:true},loading:mockLoading,error:mockError,refresh:mockRefresh};return <ParticipationPopup visible={visible} participation={p} onClose={()=>{mockClose();setVisible(false)}}/>}
beforeEach(()=>{jest.clearAllMocks();mockLoading=false;mockError=''})
it('offers only a message entry and opens the existing community composer after the popup is dismissed',async()=>{
 const screen=render(<Host/>);expect(screen.getByText('잠시만요')).toBeTruthy();expect(screen.queryByText('투표')).toBeNull();expect(screen.queryByLabelText('한마디 전송')).toBeNull();expect(mockPush).not.toHaveBeenCalled();await act(async()=>fireEvent.press(screen.getByLabelText('오늘 한마디 작성')));expect(screen.queryByTestId('popup')).toBeNull();expect(mockPush).toHaveBeenCalledTimes(1);expect(mockPush).toHaveBeenCalledWith({pathname:'/board',params:{compose:'participation'}})
})
it('does not navigate when the user closes and permits retrying a failed status read',async()=>{
 mockError='확인 실패';const screen=render(<Host/>);expect(screen.getByText('확인 실패')).toBeTruthy();fireEvent.press(screen.getByText('다시 확인'));expect(mockRefresh).toHaveBeenCalledTimes(1);fireEvent.press(screen.getByText('닫기'));expect(mockPush).not.toHaveBeenCalled();expect(screen.queryByTestId('popup')).toBeNull()
})
it('waits for the initial status read without presenting a misleading editable popup input',()=>{
 mockLoading=true;const screen=render(<Host/>);expect(screen.queryByLabelText('오늘 한마디 작성')).toBeNull();expect(mockPush).not.toHaveBeenCalled()
})
