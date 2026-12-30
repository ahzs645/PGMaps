import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { loadMiltonWind, type MiltonWindRun, type MiltonWindFrame } from './forecast/milton'
import { useMiltonWind } from './useData'

vi.mock('./forecast/milton', () => ({ loadMiltonWind: vi.fn() }))

it('loads marine winds only on request, ignores superseded reads and seeks only exact frames', async () => {
  const load = vi.mocked(loadMiltonWind)
  const sample = { time: 12 } as MiltonWindFrame
  const run: MiltonWindRun = { times: [12], frame: (time) => (time === sample.time ? sample : null) }
  let complete!: (run: MiltonWindRun) => void
  load
    .mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      }),
    )
    .mockRejectedValueOnce(Error('Archive unavailable'))
    .mockResolvedValueOnce(run)
  function Probe({ enabled, time = 12 }: { enabled: boolean; time?: number }) {
    const { frame, loading, error } = useMiltonWind(enabled, time)
    return <output>{loading ? 'loading' : error ? 'error' : (frame?.time.toString() ?? 'off')}</output>
  }
  let tree!: ReactTestRenderer
  const status = () => tree.root.findByType('output').children[0]
  const toggle = (enabled: boolean, time?: number) =>
    act(async () => tree.update(<Probe enabled={enabled} time={time} />))
  try {
    act(() => {
      tree = create(<Probe enabled={false} />)
    })
    expect(load).not.toHaveBeenCalled()
    await toggle(true)
    expect(status()).toBe('loading')
    await toggle(false)
    expect(load.mock.calls[0][0]?.aborted).toBe(true)
    await act(async () => complete(run))
    expect(status()).toBe('off')
    await toggle(true)
    expect(status()).toBe('error')
    await toggle(false)
    await toggle(true)
    expect(status()).toBe('12')
    await toggle(true, 13)
    expect(status()).toBe('error')
    await toggle(true)
    expect(status()).toBe('12')
    expect(load).toHaveBeenCalledTimes(3)
  } finally {
    act(() => tree?.unmount())
    load.mockReset()
  }
})
