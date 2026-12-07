import React from 'react'
import { render, fireEvent } from '@testing-library/react-native'
import ThreadBody from '../components/ThreadBody'
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ textTertiary: '#777' }) }))
jest.mock('../components/PostHtmlView', () => {
  const { Text } = require('react-native')
  return ({ content }: { content: string }) => <Text>{content}</Text>
})
it('expands and collapses long content without rewriting the body or opening detail', () => {
  const content = '첫 문단\n\n둘째 문단', open = jest.fn()
  const screen = render(<ThreadBody content={content} textStyle={{}} onPress={open} />)
  const clip = screen.getByTestId('thread-body-clip')
  fireEvent(clip.children[0], 'layout', { nativeEvent: { layout: { height: 300 } } })
  fireEvent.press(screen.getByText('더보기'))
  expect(screen.getByText('접기')).toBeTruthy()
  expect(screen.getByTestId('thread-body-clip').props.style).toBeUndefined()
  expect(screen.getByText(content)).toBeTruthy()
  expect(open).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText('접기'))
  expect(screen.getByTestId('thread-body-clip').props.style.maxHeight).toBe(113)
})
it('does not show a toggle for a short post', () => {
  const screen = render(<ThreadBody content="짧은 글" textStyle={{}} onPress={jest.fn()} />)
  fireEvent(screen.getByTestId('thread-body-clip').children[0], 'layout', { nativeEvent: { layout: { height: 44 } } })
  expect(screen.queryByText('더보기')).toBeNull()
})
