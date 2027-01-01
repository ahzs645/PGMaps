import { useEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as files from './surveyFile'
import { useSurveyAttachment } from './useSurveyAttachment'

const example = { overview: 'embedded-overview', terrain: 'embedded-terrain' }
const file = new File([], 'test.pgmaps')
const navigate = vi.fn()
const click = vi.fn()
const revoked: string[] = []
const open = vi.fn<typeof files.openSurvey>()
function survey(id: string) {
  return {
    overview: 'blob:' + id,
    terrain: 'blob:' + id + '-terrain',
    pair: { '3792': 'blob:' + id + '-pre', '3793': 'blob:' + id + '-post' },
    tiles: [new Blob([id])],
  }
}
const urls = (value: ReturnType<typeof survey>) => [value.overview, value.terrain, ...Object.values(value.pair)]

let current: ReturnType<typeof useSurveyAttachment>
let view: ReactTestRenderer
function Host() {
  const { input, ...attachment } = useSurveyAttachment(example)
  useEffect(() => {
    current = { input, ...attachment }
  })
  return <input ref={input} type="file" />
}

beforeEach(() => {
  navigate.mockClear()
  click.mockClear()
  open.mockReset()
  revoked.length = 0
  vi.spyOn(files, 'openSurvey').mockImplementation(open)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revoked.push(url)
  })
  act(() => {
    view = create(<Host />, { createNodeMock: () => ({ click }) })
  })
})
afterEach(() => {
  act(() => view.unmount())
  vi.restoreAllMocks()
})

it('keeps the last verified file on failure and releases its URLs only after a successful replacement', async () => {
  const first = survey('first')
  const second = survey('second')
  open.mockResolvedValueOnce(first).mockRejectedValueOnce(Error('Incomplete file')).mockResolvedValueOnce(second)
  await act(() => current.load(file, navigate))
  await act(() => current.load(file, navigate))
  expect(current.message).toBe('Incomplete file')
  expect(current.checking).toBe('')
  expect(current.survey).toBe(first)
  expect(navigate).toHaveBeenCalledExactlyOnceWith(first)
  expect(revoked).toEqual([])
  await act(() => current.load(file, navigate))
  expect(current.message).toBe('')
  expect(current.survey).toBe(second)
  expect(navigate).toHaveBeenLastCalledWith(second)
  expect(revoked).toEqual(urls(first))
  act(() => current.close())
  expect(current.attached).toBe(false)
  expect(current.survey).toBe(example)
  expect(revoked).toEqual([...urls(first), ...urls(second)])
})

it('adds only the requested detail tiles to the embedded overview and never navigates to the date pair', async () => {
  const local = survey('detail')
  const ready = vi.fn()
  open.mockResolvedValueOnce(local)
  act(() => current.attachDetail(ready))
  expect(click).toHaveBeenCalledOnce()
  await act(() => current.load(file, navigate))
  expect(ready).toHaveBeenCalledOnce()
  expect(navigate).not.toHaveBeenCalled()
  expect(current.survey).toEqual({ ...example, tiles: local.tiles })
  expect(current.survey?.tiles).toBe(local.tiles)
  act(() => current.close())
  expect(current.survey).toBe(example)
  expect(revoked).toEqual(urls(local))
})

it('discards a result that finished opening in the same turn as cancellation, including its detail callback', async () => {
  const local = survey('late')
  const ready = vi.fn()
  open.mockResolvedValueOnce(local)
  act(() => current.attachDetail(ready))
  await act(async () => {
    const pending = current.load(file, navigate)
    current.cancel()
    await pending
  })
  expect(open.mock.calls[0][1]?.aborted).toBe(true)
  expect(ready).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
  expect(current.survey).toBe(example)
  expect(current.checking).toBe('')
  expect(revoked).toEqual(urls(local))
})

it('ignores stale progress and errors while checking another file', async () => {
  let rejectFirst!: (error: Error) => void
  let completeSecond!: (survey: files.LocalSurvey) => void
  open.mockReturnValueOnce(
    new Promise((_, reject) => {
      rejectFirst = reject
    }),
  )
  open.mockReturnValueOnce(
    new Promise((resolve) => {
      completeSecond = resolve
    }),
  )
  let first!: Promise<void>
  let second!: Promise<void>
  act(() => {
    first = current.load(file, navigate)
  })
  expect(current.checking).toMatch(/directory/)
  act(() => {
    second = current.load(file, navigate)
  })
  expect(open.mock.calls[0][1]?.aborted).toBe(true)
  act(() => open.mock.calls[1][2]?.(2, 4))
  await act(async () => {
    open.mock.calls[0][2]?.(1, 2)
    rejectFirst(Error('Obsolete check'))
    await first
  })
  expect(current.message).toBe('')
  expect(current.checking).toMatch(/2 of 4/)
  const value = survey('replacement')
  await act(async () => {
    completeSecond(value)
    await second
  })
  expect(navigate).toHaveBeenCalledExactlyOnceWith(value)
  expect(current.checking).toBe('')
})

it('aborts on unmount and revokes both the active survey and a late result', async () => {
  const active = survey('active')
  const late = survey('late')
  open.mockResolvedValueOnce(active).mockResolvedValueOnce(late)
  await act(() => current.load(file, navigate))
  let pending!: Promise<void>
  act(() => {
    pending = current.load(file, navigate)
  })
  act(() => view.unmount())
  expect(open.mock.calls[1][1]?.aborted).toBe(true)
  await pending
  expect(navigate).toHaveBeenCalledExactlyOnceWith(active)
  expect(revoked).toEqual([...urls(active), ...urls(late)])
})
