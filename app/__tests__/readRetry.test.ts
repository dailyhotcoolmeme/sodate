import { fetchWithRetry } from '@/lib/readRetry'
beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())
it('recovers a transient read without returning an empty feed', async () => {
  const read = jest.fn().mockResolvedValueOnce({ error: { message: 'Failed to fetch' }, data: null })
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce({ error: null, data: ['event'] })
  const result = fetchWithRetry(read)
  await jest.runAllTimersAsync()
  expect(await result).toEqual({ error: null, data: ['event'] })
  expect(read).toHaveBeenCalledTimes(3)
})
it('does not retry database permission errors', async () => {
  const response = { error: { code: '42501', message: 'permission denied' }, data: null }
  const read = jest.fn().mockResolvedValue(response)
  expect(await fetchWithRetry(read)).toBe(response)
  expect(read).toHaveBeenCalledTimes(1)
})
it('stops after bounded retries and preserves the original failure', async () => {
  const failure = new TypeError('offline')
  const read = jest.fn().mockRejectedValue(failure)
  const result = expect(fetchWithRetry(read)).rejects.toBe(failure)
  await jest.runAllTimersAsync(); await result
  expect(read).toHaveBeenCalledTimes(3)
})
