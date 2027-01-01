import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as checksum from '@/lib/sha256'
import { openSurvey, releaseSurvey, verifiedBytes } from './surveyFile'

// Use tiny synthetic members with distinct checksums. Keep the real directory,
// stream decompression, digest and object URL lifecycle under test.
const sample = vi.hoisted(() => (index: number) => Uint8Array.from({ length: 256 }, (_, i) => i + index))
vi.mock('./reviewHashes', async () => {
  const { createHash } = await import('node:crypto')
  return {
    ARCHIVE_HASH: '',
    REVIEW_HASHES: Array.from({ length: 29 }, (_, i) => createHash('sha256').update(sample(i)).digest('hex')),
  }
})

function archive(count: 27 | 29, corrupt?: number) {
  const parts = Array.from({ length: count }, (_, i) => Uint8Array.from(gzipSync(sample(i === corrupt ? 99 : i))))
  const magic = count === 27 ? 'PGMAPS-NAZKO-1' : 'PGMAPS-LIDAR-1'
  const header = (magic + '\n' + parts.map((part) => part.length).join(',')).padEnd(512)
  return new Blob([header, ...parts])
}

beforeEach(() => {
  let next = 0
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:test-' + next++)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

it.each([27, 29] as const)('checks only the overview, terrain and available roots in a %i-part file', async (count) => {
  const progress = vi.fn()
  const survey = await openSurvey(archive(count), undefined, progress)
  const total = count === 29 ? 4 : 2
  expect(progress.mock.calls).toEqual(Array.from({ length: total }, (_, i) => [i + 1, total]))
  expect(survey.tiles).toHaveLength(25)
  expect(!!survey.pair).toBe(count === 29)
  expect(URL.createObjectURL).toHaveBeenCalledTimes(total)
  releaseSurvey(survey)
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(total)
  for (let i = 0; i < total; i++) expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-' + i)
})

it('rejects a bad final root before allocating any URLs', async () => {
  await expect(openSurvey(archive(29, 28))).rejects.toThrow(/reviewed source/)
  expect(URL.createObjectURL).not.toHaveBeenCalled()
})

it('suppresses progress and decoding when cancelled during the directory read', async () => {
  const controller = new AbortController()
  const progress = vi.fn()
  const pending = openSurvey(archive(29), controller.signal, progress)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(progress).not.toHaveBeenCalled()
  expect(URL.createObjectURL).not.toHaveBeenCalled()
})

it('cancels the compressed stream while the next chunk is pending', async () => {
  const controller = new AbortController()
  const part = new Blob()
  const cancel = vi.fn()
  vi.spyOn(part, 'stream').mockReturnValue(
    new ReadableStream({
      pull() {
        controller.abort()
      },
      cancel,
    }),
  )
  await expect(verifiedBytes(part, 0, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(cancel).toHaveBeenCalledOnce()
})

it('drops verification results if the final digest finishes after cancellation', async () => {
  const controller = new AbortController()
  const original = checksum.sha256Hex
  vi.spyOn(checksum, 'sha256Hex')
    .mockImplementationOnce(original)
    .mockImplementationOnce(async (bytes) => {
      const result = await original(bytes)
      controller.abort()
      return result
    })
  await expect(openSurvey(archive(27), controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(URL.createObjectURL).not.toHaveBeenCalled()
})
