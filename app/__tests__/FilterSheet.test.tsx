import React from 'react'
import { fireEvent, render } from '@testing-library/react-native'
import FilterSheet from '../components/FilterSheet'
import SocialingFilterSheet from '../components/SocialingFilterSheet'
import { useFilterStore } from '../stores/filterStore'
import { useSocialingFilterStore } from '../stores/socialingFilterStore'
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 24 }) }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ primary: '#EA6491', surface: '#fff', error: '#f44' }) }))
jest.mock('@/hooks/useRegions', () => ({ useRegions: () => [] }))
jest.mock('@/hooks/useCompanies', () => ({ useCompanies: () => [] }))
jest.mock('@/hooks/useHashtags', () => ({ useHashtags: () => [] }))
jest.mock('../components/AppSpinner', () => () => null)
beforeEach(() => {
  useFilterStore.setState({ regions: ['서울'], maxPrice: 50000, recentFilters: [] })
  useSocialingFilterStore.setState({ regions: ['서울'], maxPrice: 50000 })
})
it.each([
  ['소개팅', FilterSheet, useFilterStore],
  ['소셜링', SocialingFilterSheet, useSocialingFilterStore],
] as const)('%s keeps reset changes local when dismissed and applies them only on confirmation', (_, Sheet, store) => {
  const close = jest.fn()
  const screen = render(<Sheet visible onClose={close} />)
  expect(screen.getByTestId('sheet-title-drag')).toBeTruthy()
  fireEvent.press(screen.getByLabelText('필터 초기화'))
  expect(store.getState().regions).toEqual(['서울'])
  expect(store.getState().maxPrice).toBe(50000)
  fireEvent.press(screen.getByText('닫기'))
  expect(close).toHaveBeenCalledTimes(1)
  screen.rerender(<Sheet visible={false} onClose={close} />)
  expect(screen.queryByTestId('bottom-sheet')).toBeNull()
  screen.rerender(<Sheet visible onClose={close} />)
  fireEvent.press(screen.getByLabelText('필터 초기화'))
  fireEvent.press(screen.getByText('적용하기'))
  expect(store.getState().regions).toEqual([])
  expect(store.getState().maxPrice).toBeNull()
  expect(close).toHaveBeenCalledTimes(2)
})
