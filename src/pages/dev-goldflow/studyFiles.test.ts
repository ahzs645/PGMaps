import { strToU8, zipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import { pickedFiles, wingdamFiles } from './studyFiles'

const file = (path: string, text: string) => ({ path, file: new File([text], path.split('/').at(-1)!) })

it('finds files by the end of their path, the shallowest first', async () => {
  const read = await pickedFiles([
    file('study/old/derived/network.csv', 'old'),
    file('study/derived/network.csv', 'new'),
    file('study/daily.csv', 'days'),
    file('study/notes.txt', 'no'),
  ])
  expect(await read('derived/network.csv')).toBe('new')
  expect(await read('derived/daily.csv')).toBe('days')
  expect(await read('derived/logs.csv')).toBeNull()
})

it('opens a zip', async () => {
  const bytes = zipSync({ 'mine/derived/network.csv': strToU8('zipped'), 'mine/big.tif': strToU8('x') })
  const read = await pickedFiles([{ path: 'mine.zip', file: new File([bytes as Uint8Array<ArrayBuffer>], 'mine.zip') }])
  expect(await read('derived/network.csv')).toBe('zipped')
})

it('keeps what it fetched, and asks again after a failure', async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response('rows'))
    .mockResolvedValueOnce(new Response('', { status: 404 }))
  const read = wingdamFiles(fetcher)
  await expect(read('a.csv')).rejects.toThrow('could not be reached')
  expect(await read('a.csv')).toBe('rows')
  expect(await read('a.csv')).toBe('rows')
  expect(await read('b.csv')).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(3)
})
