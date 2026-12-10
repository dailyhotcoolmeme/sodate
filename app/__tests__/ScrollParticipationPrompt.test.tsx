import { renderHook, act } from '@testing-library/react-native'
import { useScrollParticipationPrompt } from '../hooks/useScrollParticipationPrompt'
const scroll = (offset: number, velocity?: number) => ({ nativeEvent: { contentOffset: { y: offset }, layoutMeasurement: { height: 600 }, contentSize: { height: 1000 }, velocity: { y: velocity } } })
const touch = (pageY: number) => ({ nativeEvent: { pageY } })
it('does not interrupt initial rendering, pagination callbacks, or programmatic scrolling', () => {
 const screen=renderHook(()=>useScrollParticipationPrompt(true,'a'))
 act(()=>{screen.result.current.onScroll(scroll(400));screen.result.current.onEndReached()});expect(screen.result.current.visible).toBe(false)
})
it('opens once for a forward scroll at the boundary and requires a new gesture after closing',()=>{
 const screen=renderHook(()=>useScrollParticipationPrompt(true,'a'))
 act(()=>{screen.result.current.onScroll(scroll(0));screen.result.current.onTouchStart(touch(500));screen.result.current.onScrollBeginDrag(scroll(0));screen.result.current.onScroll(scroll(200))});expect(screen.result.current.visible).toBe(false)
 act(()=>screen.result.current.onScroll(scroll(400)));expect(screen.result.current.visible).toBe(true)
 act(()=>{screen.result.current.dismiss();screen.result.current.onEndReached();screen.result.current.onScroll(scroll(400))});expect(screen.result.current.visible).toBe(false)
 act(()=>{screen.result.current.onTouchStart(touch(500));screen.result.current.onTouchMove(touch(450))});expect(screen.result.current.visible).toBe(true)
})
it('handles clamped Android movement and short lists without falsely reacting to taps or backward drags',()=>{
 const screen=renderHook(()=>useScrollParticipationPrompt(true,'a'))
 act(()=>{screen.result.current.onLayout(600);screen.result.current.onContentSizeChange(450);screen.result.current.onTouchStart(touch(400));screen.result.current.onTouchMove(touch(410));screen.result.current.onEndReached()});expect(screen.result.current.visible).toBe(false)
 act(()=>{screen.result.current.onTouchStart(touch(400));screen.result.current.onTouchMove(touch(390))});expect(screen.result.current.visible).toBe(false)
 act(()=>screen.result.current.onTouchMove(touch(370)));expect(screen.result.current.visible).toBe(true)
})
it('resets for a new filter context and prevents prompting completed or ungated users',()=>{
 let enabled=true,key='a';const screen=renderHook(()=>useScrollParticipationPrompt(enabled,key))
 act(()=>screen.result.current.open());expect(screen.result.current.visible).toBe(true)
 key='b';screen.rerender({});expect(screen.result.current.visible).toBe(false)
 enabled=false;screen.rerender({});act(()=>screen.result.current.open());expect(screen.result.current.visible).toBe(false)
})
it('recognizes forward end-drag velocity even when the native content offset cannot advance',()=>{
 const screen=renderHook(()=>useScrollParticipationPrompt(true,'a'))
 act(()=>{screen.result.current.onScroll(scroll(400));screen.result.current.onScrollBeginDrag(scroll(400));screen.result.current.onScrollEndDrag(scroll(400,0.5))});expect(screen.result.current.visible).toBe(true)
})
