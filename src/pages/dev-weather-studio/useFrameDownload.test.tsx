import { useLayoutEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { useFrameDownload } from './useFrameDownload'

function harness() {
  const tasks: Array<{ signal: AbortSignal; resolve: (value: number) => void; reject: (error: Error) => void }> = []
  const read = vi.fn(
    (signal: AbortSignal) => new Promise<number>((resolve, reject) => tasks.push({ signal, resolve, reject })),
  )
  let active!: ReturnType<typeof useFrameDownload<string, number>>
  function Probe({ id }: { id: string | null }) {
    const download = useFrameDownload(id, read)
    useLayoutEffect(() => {
      active = download
    }, [download])
    return null
  }
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(<Probe id="a" />)
  })
  return {
    get current() {
      return active
    },
    tasks,
    open(id: string | null) {
      act(() => tree.update(<Probe id={id} />))
    },
    close() {
      act(() => tree.unmount())
    },
    start() {
      act(() => {
        void active.load()
      })
    },
  }
}

describe('single-frame downloads', () => {
  it('starts only on request, coalesces a repeated click and exposes a result on its own time only', async () => {
    const frame = harness()
    frame.open('b')
    frame.open('a')
    expect(frame.tasks).toHaveLength(0)
    frame.start()
    frame.start()
    expect(frame.current.loading).toBe(true)
    expect(frame.tasks).toHaveLength(1)
    await act(async () => frame.tasks[0].resolve(5))
    expect(frame.current).toMatchObject({ loading: false, data: 5 })
    frame.open('b')
    expect(frame.current.data).toBeNull()
    frame.open(null)
    frame.start()
    expect(frame.tasks).toHaveLength(1)
    frame.open('a')
    expect(frame.current.data).toBe(5)
    frame.close()
  })
  it('aborts a stale worker and ignores its late completion even if the same time is requested again', async () => {
    const frame = harness()
    frame.start()
    frame.open('b')
    expect(frame.tasks[0].signal.aborted).toBe(true)
    frame.open('a')
    expect(frame.current.loading).toBe(false)
    frame.start()
    await act(async () => frame.tasks[0].resolve(20))
    expect(frame.current).toMatchObject({ loading: true, data: null })
    await act(async () => frame.tasks[1].resolve(21))
    expect(frame.current).toMatchObject({ loading: false, data: 21 })
    frame.close()
  })
  it('isolates failures, honours manual cancellation and releases a request on unmount', async () => {
    const frame = harness()
    frame.start()
    await act(async () => frame.tasks[0].reject(new Error('Incomplete scan')))
    expect(frame.current.error).toBe('Incomplete scan')
    frame.open('b')
    expect(frame.current.error).toBeUndefined()
    frame.start()
    act(() => frame.current.cancel())
    await act(async () => frame.tasks[1].reject(new Error('Cancelled')))
    expect(frame.tasks[1].signal.aborted).toBe(true)
    expect(frame.current).toMatchObject({ loading: false, data: null, error: undefined })
    frame.start()
    frame.close()
    expect(frame.tasks[2].signal.aborted).toBe(true)
  })
})
